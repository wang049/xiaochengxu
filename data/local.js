const { kinds, rooms, normalizeScheme } = require('./curtains.js')
const { normalizeCropRect } = require('./fabric-crop.js')
const { normalizeSellingTags, normalizeCasePhotos } = require('./catalog.js')

const productKey = 'curtain-showroom-products-v1'
const schemeKey = 'curtain-showroom-schemes-v1'
const roomCoverKey = 'curtain-showroom-room-covers-v1'

function normalizeLocalProduct(item) {
  if (!item || typeof item.id !== 'string' || !item.id.trim() || typeof item.name !== 'string' || !item.name.trim()) return null
  return {
    ...item,
    ...normalizeSellingTags(item),
    casePhotos: normalizeCasePhotos(item.casePhotos)
  }
}

function readProducts(strict = false) {
  try {
    const saved = wx.getStorageSync(productKey)
    if (!Array.isArray(saved)) return []
    return saved.map(normalizeLocalProduct).filter(Boolean)
  } catch (err) { if (strict) throw err; return [] }
}

function replaceProductsCache(items = []) {
  const valid = (Array.isArray(items) ? items : []).map(normalizeLocalProduct).filter(Boolean)
  wx.setStorageSync(productKey, valid)
  return valid
}

function persistMedia(tempFilePath) {
  const ext = (tempFilePath.match(/\.[a-z0-9]{1,8}$/i) || ['.bin'])[0]
  const path = `${wx.env.USER_DATA_PATH}/curtain-${Date.now()}-${Math.random().toString(36).slice(2, 9)}${ext}`
  return new Promise((resolve, reject) => wx.getFileSystemManager().copyFile({
    srcPath: tempFilePath, destPath: path, success: () => resolve(path), fail: reject
  }))
}

function discardMedia(filePath) {
  if (!filePath || typeof filePath !== 'string' || filePath.startsWith('cloud://')) return
  try { wx.getFileSystemManager().unlink({ filePath, fail: () => {} }) } catch (_) {}
}

function upsert(form, existing, mediaPath, fabricTexture = '', posterPath = '', fabricCrop = null) {
  const items = readProducts(true)
  const cropRect = fabricCrop ? normalizeCropRect(fabricCrop) : (form && form.fabricCrop ? normalizeCropRect(form.fabricCrop) : null)
  const sellingTags = normalizeSellingTags(form)
  const casePhotos = normalizeCasePhotos(form && form.casePhotos)
  const product = {
    id: existing ? existing.id : `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`,
    name: form.name.trim(), category: kinds[form.kind], room: rooms[form.room].label,
    kind: form.kind, roomIndex: form.room, position: form.position, summary: '门店上新 · ' + rooms[form.room].label,
    description: String(form.description || '').trim(),
    ...sellingTags,
    color: (form && form.dominantColor) || (existing && existing.color) || '#e2d6ca',
    isHot: !!(form && form.isHot),
    mediaType: form.mediaType, mediaPath,
    image: form.mediaType === 'image' ? mediaPath : '', fabricTexture, posterPath,
    fabricCrop: cropRect,
    casePhotos,
    hidden: !!(existing && existing.hidden),
    cloudSynced: !!(form && form.cloudSynced)
  }
  const others = items.filter(p => p.id !== product.id)
  const ordered = existing && existing.position === product.position
    ? items.map(item => item.id === product.id ? product : item)
    : product.position === 1 ? [...others, product] : [product, ...others]
  wx.setStorageSync(productKey, ordered)
  return product
}

function removeProduct(product) {
  wx.setStorageSync(productKey, readProducts(true).filter(p => p.id !== product.id))
  const caseList = Array.isArray(product.casePhotos) ? product.casePhotos : []
  for (const path of new Set([product.mediaPath, product.fabricTexture, product.posterPath, ...caseList])) discardMedia(path)
  try {
    const schemes = wx.getStorageSync(schemeKey) || {}
    if (schemes[product.id]) {
      delete schemes[product.id]
      wx.setStorageSync(schemeKey, schemes)
    }
  } catch (_) { /* Product deletion succeeded; scheme cleanup is best effort. */ }
}

function getScheme(id) {
  try {
    const saved = (wx.getStorageSync(schemeKey) || {})[id]
    return saved && typeof saved === 'object' ? normalizeScheme(saved) : null
  } catch (_) { return null }
}

function saveScheme(id, scheme) {
  wx.setStorageSync(schemeKey, { ...(wx.getStorageSync(schemeKey) || {}), [id]: normalizeScheme(scheme) })
}

function readRoomCoverOverrides() {
  try {
    const saved = wx.getStorageSync(roomCoverKey)
    return saved && typeof saved === 'object' ? saved : {}
  } catch (_) { return {} }
}

function getRoomCoverOverride(id) {
  if (!id) return null
  const map = readRoomCoverOverrides()
  const item = map[id]
  return item && typeof item.path === 'string' && item.path.trim() ? item : null
}

function saveRoomCoverOverride(id, filePath, presetId = 'original') {
  if (!id || !filePath) return null
  const map = readRoomCoverOverrides()
  const prev = map[id]
  const entry = {
    path: String(filePath).trim(),
    presetId: String(presetId || 'original'),
    updatedAt: Date.now()
  }
  wx.setStorageSync(roomCoverKey, { ...map, [id]: entry })
  if (prev && prev.path && prev.path !== entry.path && !prev.path.startsWith('/assets/')) {
    discardMedia(prev.path)
  }
  return entry
}

module.exports = {
  readProducts,
  replaceProductsCache,
  persistMedia,
  discardMedia,
  upsert,
  removeProduct,
  getScheme,
  saveScheme,
  readRoomCoverOverrides,
  getRoomCoverOverride,
  saveRoomCoverOverride
}
