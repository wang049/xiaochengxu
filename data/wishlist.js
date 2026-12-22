const WISHLIST_KEY = 'curtain-showroom-wishlist-v1'
const MAX_COMPARE_ITEMS = 4
const MIN_COMPARE_ITEMS = 2

function safeGetStorage(key) {
  try {
    if (typeof wx !== 'undefined' && wx && typeof wx.getStorageSync === 'function') {
      return wx.getStorageSync(key)
    }
  } catch (_) {}
  return undefined
}

function safeSetStorage(key, value) {
  try {
    if (typeof wx !== 'undefined' && wx && typeof wx.setStorageSync === 'function') {
      wx.setStorageSync(key, value)
      return true
    }
  } catch (_) {}
  return false
}

function normalizeIds(raw) {
  if (!Array.isArray(raw)) return []
  const seen = new Set()
  const out = []
  for (const item of raw) {
    const id = typeof item === 'string' ? item.trim() : ''
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

function readWishlistIds() {
  return normalizeIds(safeGetStorage(WISHLIST_KEY))
}

function saveWishlistIds(ids) {
  const normalized = normalizeIds(ids)
  safeSetStorage(WISHLIST_KEY, normalized)
  return normalized
}

function isWishlisted(productId, idsOverride) {
  const id = typeof productId === 'string' ? productId.trim() : ''
  if (!id) return false
  const list = Array.isArray(idsOverride) ? idsOverride : readWishlistIds()
  return list.includes(id)
}

function toggleWishlist(productId) {
  const id = typeof productId === 'string' ? productId.trim() : ''
  const current = readWishlistIds()
  if (!id) return { saved: false, ids: current, count: current.length }
  const idx = current.indexOf(id)
  let saved = false
  if (idx >= 0) {
    current.splice(idx, 1)
    saved = false
  } else {
    current.unshift(id)
    saved = true
  }
  const next = saveWishlistIds(current)
  return { saved, ids: next, count: next.length }
}

function removeFromWishlist(productId) {
  const id = typeof productId === 'string' ? productId.trim() : ''
  const next = saveWishlistIds(readWishlistIds().filter(item => item !== id))
  return { ids: next, count: next.length }
}

function clearWishlist() {
  return saveWishlistIds([])
}

function buildCompareItems(wishlistIds, allProducts = [], maxCount = MAX_COMPARE_ITEMS) {
  const ids = normalizeIds(wishlistIds)
  const byId = new Map()
  for (const p of (Array.isArray(allProducts) ? allProducts : [])) {
    if (p && typeof p.id === 'string') byId.set(p.id, p)
  }
  const limit = Math.max(1, Math.min(MAX_COMPARE_ITEMS, Number(maxCount) || MAX_COMPARE_ITEMS))
  const items = []
  for (const id of ids) {
    const p = byId.get(id)
    if (!p) continue
    items.push({
      id: p.id,
      name: p.name || '未命名款式',
      cover: p.roomCover || p.image || p.posterPath || '',
      color: p.color || '#e2d6ca',
      category: p.category || '',
      room: p.room || '',
      priceLabel: p.priceLabel || '到店享定制价',
      shadingRate: p.shadingRate || '以实物为准',
      materialTag: p.materialTag || '垂感优选面料',
      styleText: Array.isArray(p.styleTags) ? p.styleTags.slice(0, 3).join(' / ') : '',
      styleTags: Array.isArray(p.styleTags) ? p.styleTags.slice(0, 3) : []
    })
    if (items.length >= limit) break
  }
  return items
}

module.exports = {
  WISHLIST_KEY,
  MAX_COMPARE_ITEMS,
  MIN_COMPARE_ITEMS,
  normalizeIds,
  readWishlistIds,
  saveWishlistIds,
  isWishlisted,
  toggleWishlist,
  removeFromWishlist,
  clearWishlist,
  buildCompareItems
}
