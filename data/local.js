const { kinds, rooms, normalizeScheme } = require('./curtains.js')
const { normalizeCropRect } = require('./fabric-crop.js')
const productKey = 'curtain-showroom-products-v1'
const schemeKey = 'curtain-showroom-schemes-v1'
function readProducts(strict = false) {
  try {
    const saved = wx.getStorageSync(productKey)
    if (!Array.isArray(saved)) return []
    return saved.filter(item => item && typeof item.id === 'string')
  } catch (err) { if (strict) throw err; return [] }
}
function persistMedia(tempFilePath) {
  const ext = (tempFilePath.match(/\.[a-z0-9]{1,8}$/i) || ['.bin'])[0]
  const path = `${wx.env.USER_DATA_PATH}/curtain-${Date.now()}-${Math.random().toString(36).slice(2, 9)}${ext}`
  return new Promise((resolve, reject) => wx.getFileSystemManager().copyFile({
    srcPath: tempFilePath, destPath: path, success: () => resolve(path), fail: reject
  }))
}
function discardMedia(filePath) {
  if (!filePath) return
  try { wx.getFileSystemManager().unlink({ filePath, fail: () => {} }) } catch (_) {}
}
function upsert(form, existing, mediaPath, fabricTexture = '', posterPath = '', fabricCrop = null) {
  const items = readProducts(true)
  const cropRect = fabricCrop ? normalizeCropRect(fabricCrop) : (form && form.fabricCrop ? normalizeCropRect(form.fabricCrop) : null)
  const product = {
    id: existing ? existing.id : `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`,
    name: form.name.trim(), category: kinds[form.kind], room: rooms[form.room].label,
    kind: form.kind, roomIndex: form.room, position: form.position, summary: '本机新增 · ' + rooms[form.room].label,
    description: String(form.description || '').trim(),
    color: '#e2d6ca', mediaType: form.mediaType, mediaPath,
    image: form.mediaType === 'image' ? mediaPath : '', fabricTexture, posterPath,
    fabricCrop: cropRect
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
  for (const path of new Set([product.mediaPath, product.fabricTexture, product.posterPath])) discardMedia(path)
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
module.exports = { readProducts, persistMedia, discardMedia, upsert, removeProduct, getScheme, saveScheme }
