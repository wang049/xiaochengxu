const { kinds, rooms, normalizeScheme } = require('./curtains.js')
const productKey = 'curtain-showroom-products-v1'
const schemeKey = 'curtain-showroom-schemes-v1'
function readProducts() {
  const saved = wx.getStorageSync(productKey)
  return Array.isArray(saved) ? saved : []
}
function persistMedia(tempFilePath) {
  const ext = (tempFilePath.match(/\.[a-z0-9]{1,8}$/i) || ['.bin'])[0]
  const path = `${wx.env.USER_DATA_PATH}/curtain-${Date.now()}-${Math.random().toString(36).slice(2, 9)}${ext}`
  return new Promise((resolve, reject) => wx.getFileSystemManager().copyFile({
    srcPath: tempFilePath, destPath: path, success: () => resolve(path), fail: reject
  }))
}
function discardMedia(filePath) {
  if (filePath) wx.getFileSystemManager().unlink({ filePath, fail: () => {} })
}
function upsert(form, existing, mediaPath, fabricTexture = '') {
  const items = readProducts()
  const product = {
    id: existing ? existing.id : `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`,
    name: form.name.trim(), category: kinds[form.kind], room: rooms[form.room].label,
    kind: form.kind, roomIndex: form.room, position: form.position, summary: '本机新增 · ' + rooms[form.room].label,
    description: String(form.description || '').trim(),
    color: '#e2d6ca', mediaType: form.mediaType, mediaPath,
    image: form.mediaType === 'image' ? mediaPath : '', fabricTexture
  }
  const others = items.filter(p => p.id !== product.id)
  const ordered = existing && existing.position === product.position
    ? items.map(item => item.id === product.id ? product : item)
    : product.position === 1 ? [...others, product] : [product, ...others]
  wx.setStorageSync(productKey, ordered)
  return product
}
function removeProduct(product) {
  wx.setStorageSync(productKey, readProducts().filter(p => p.id !== product.id))
  discardMedia(product.mediaPath)
  if (product.fabricTexture !== product.mediaPath) discardMedia(product.fabricTexture)
  try {
    const schemes = wx.getStorageSync(schemeKey) || {}
    if (schemes[product.id]) {
      delete schemes[product.id]
      wx.setStorageSync(schemeKey, schemes)
    }
  } catch (_) { /* Product deletion succeeded; scheme cleanup is best effort. */ }
}
function getScheme(id) {
  return (wx.getStorageSync(schemeKey) || {})[id] || null
}
function saveScheme(id, scheme) {
  wx.setStorageSync(schemeKey, { ...(wx.getStorageSync(schemeKey) || {}), [id]: normalizeScheme(scheme) })
}
module.exports = { readProducts, persistMedia, discardMedia, upsert, removeProduct, getScheme, saveScheme }
