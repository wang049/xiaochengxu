const { getCloudEnvId, getShopProfile, saveShopProfile, normalizeShopProfile } = require('./store.js')
const { readProducts, replaceProductsCache } = require('./local.js')
const { readAppointments, replaceAppointmentsCache, markAppointmentCloudSynced } = require('./estimator.js')

const COLLECTIONS = Object.freeze({
  products: 'products',
  shopProfile: 'shop_profile',
  appointments: 'appointments'
})

const SHOP_PROFILE_DOC_ID = 'default'

let cloudState = {
  ready: false,
  mode: 'local',
  envId: '',
  reason: '未配置云开发环境 ID，已自动使用本机展厅模式',
  syncedAt: 0
}

function hasWxCloud() {
  return typeof wx !== 'undefined' && wx && wx.cloud && typeof wx.cloud.init === 'function'
}

function initCloud(envIdOverride) {
  const envId = String(envIdOverride !== undefined ? envIdOverride : getCloudEnvId() || '').trim()
  if (!envId) {
    cloudState = {
      ready: false,
      mode: 'local',
      envId: '',
      reason: '未配置 cloudEnvId，已自动降级为本机展厅模式',
      syncedAt: cloudState.syncedAt
    }
    return { ...cloudState }
  }
  if (!hasWxCloud()) {
    cloudState = {
      ready: false,
      mode: 'local',
      envId,
      reason: '当前运行环境不支持 wx.cloud，已自动降级为本机展厅模式',
      syncedAt: cloudState.syncedAt
    }
    return { ...cloudState }
  }
  try {
    wx.cloud.init({ env: envId, traceUser: true })
    cloudState = {
      ready: true,
      mode: 'cloud',
      envId,
      reason: '',
      syncedAt: cloudState.syncedAt
    }
  } catch (err) {
    cloudState = {
      ready: false,
      mode: 'local',
      envId,
      reason: `云开发初始化失败，已降级本机模式：${err && err.message ? err.message : '未知错误'}`,
      syncedAt: cloudState.syncedAt
    }
  }
  return { ...cloudState }
}

function getCloudStatus() {
  return { ...cloudState }
}

function resetCloudState() {
  cloudState = {
    ready: false,
    mode: 'local',
    envId: '',
    reason: '未配置云开发环境 ID，已自动使用本机展厅模式',
    syncedAt: 0
  }
}

function getDatabase() {
  if (!cloudState.ready || !hasWxCloud() || typeof wx.cloud.database !== 'function') return null
  try {
    return wx.cloud.database({ env: cloudState.envId })
  } catch (_) {
    try { return wx.cloud.database() } catch (__) { return null }
  }
}

function isCloudFileId(filePath) {
  return typeof filePath === 'string' && filePath.startsWith('cloud://')
}

async function uploadMediaIfCloud(localPath, folder = 'curtains') {
  if (!localPath) return { path: '', uploaded: false }
  if (isCloudFileId(localPath)) return { path: localPath, uploaded: false }
  if (!cloudState.ready || !hasWxCloud() || typeof wx.cloud.uploadFile !== 'function') {
    return { path: localPath, uploaded: false }
  }
  const ext = (String(localPath).match(/\.[a-z0-9]{1,8}$/i) || ['.jpg'])[0]
  const cloudPath = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 9)}${ext}`
  try {
    const res = await new Promise((resolve, reject) => {
      const ret = wx.cloud.uploadFile({
        cloudPath,
        filePath: localPath,
        success: resolve,
        fail: reject
      })
      if (ret && typeof ret.then === 'function') ret.then(resolve, reject)
    })
    if (res && res.fileID) {
      return { path: res.fileID, uploaded: true }
    }
    return { path: localPath, uploaded: false }
  } catch (err) {
    return {
      path: localPath,
      uploaded: false,
      error: err && err.message ? err.message : '云存储上传失败，已保留本机路径'
    }
  }
}

function stripCloudMeta(doc) {
  if (!doc || typeof doc !== 'object') return null
  const { _openid, _id, ...rest } = doc
  const id = rest.id || _id
  if (!id || typeof id !== 'string') return null
  return { ...rest, id, cloudSynced: true }
}

async function syncProductsFromCloud() {
  const localItems = readProducts()
  const db = getDatabase()
  if (!db) {
    return { ok: false, mode: 'local', items: localItems, reason: cloudState.reason }
  }
  try {
    const res = await db.collection(COLLECTIONS.products).limit(100).get()
    const cloudDocs = Array.isArray(res && res.data) ? res.data.map(stripCloudMeta).filter(Boolean) : []
    const byId = new Map()
    for (const item of localItems) byId.set(item.id, item)
    for (const item of cloudDocs) byId.set(item.id, item)
    const merged = Array.from(byId.values())
    replaceProductsCache(merged)
    cloudState.syncedAt = Date.now()
    return { ok: true, mode: 'cloud', items: merged, cloudCount: cloudDocs.length }
  } catch (err) {
    return {
      ok: false,
      mode: 'local',
      items: localItems,
      reason: `云端拉取失败，已使用本机缓存：${err && err.message ? err.message : '网络异常'}`
    }
  }
}

async function saveProductToCloud(product) {
  if (!product || !product.id) return { ok: false, mode: 'local', reason: '无效商品数据' }
  const db = getDatabase()
  if (!db) return { ok: false, mode: 'local', reason: cloudState.reason }
  const payload = {
    ...product,
    cloudSynced: true,
    updatedAt: Date.now()
  }
  delete payload._id
  delete payload._openid
  try {
    const col = db.collection(COLLECTIONS.products)
    if (typeof col.doc === 'function') {
      const docRef = col.doc(product.id)
      if (typeof docRef.set === 'function') {
        await docRef.set({ data: payload })
      } else {
        await col.add({ data: { _id: product.id, ...payload } })
      }
    } else {
      await col.add({ data: { _id: product.id, ...payload } })
    }
    cloudState.syncedAt = Date.now()
    return { ok: true, mode: 'cloud', id: product.id }
  } catch (err) {
    return {
      ok: false,
      mode: 'local',
      reason: `云端写入失败，已保存到本机：${err && err.message ? err.message : '网络异常'}`
    }
  }
}

async function deleteProductFromCloud(productId) {
  if (!productId) return { ok: false, mode: 'local' }
  const db = getDatabase()
  if (!db) return { ok: false, mode: 'local', reason: cloudState.reason }
  try {
    const col = db.collection(COLLECTIONS.products)
    if (typeof col.doc === 'function') {
      await col.doc(productId).remove()
    }
    cloudState.syncedAt = Date.now()
    return { ok: true, mode: 'cloud' }
  } catch (err) {
    return {
      ok: false,
      mode: 'local',
      reason: `云端删除失败，本机已移除：${err && err.message ? err.message : '网络异常'}`
    }
  }
}

async function syncShopProfileFromCloud() {
  const localProfile = getShopProfile()
  const db = getDatabase()
  if (!db) {
    return { ok: false, mode: 'local', profile: localProfile, reason: cloudState.reason }
  }
  try {
    const col = db.collection(COLLECTIONS.shopProfile)
    let doc = null
    if (typeof col.doc === 'function') {
      try {
        const res = await col.doc(SHOP_PROFILE_DOC_ID).get()
        doc = res && res.data ? res.data : null
      } catch (_) {
        const listRes = await col.limit(1).get()
        doc = Array.isArray(listRes && listRes.data) && listRes.data[0] ? listRes.data[0] : null
      }
    }
    if (doc) {
      const normalized = saveShopProfile(normalizeShopProfile(doc))
      cloudState.syncedAt = Date.now()
      return { ok: true, mode: 'cloud', profile: normalized }
    }
    return { ok: true, mode: 'cloud', profile: localProfile }
  } catch (err) {
    return {
      ok: false,
      mode: 'local',
      profile: localProfile,
      reason: `门店名片云端同步失败，已使用本机名片：${err && err.message ? err.message : '网络异常'}`
    }
  }
}

async function saveShopProfileToCloud(profile) {
  const saved = saveShopProfile(profile)
  const db = getDatabase()
  if (!db) {
    return { ok: false, mode: 'local', profile: saved, reason: cloudState.reason }
  }
  const payload = { ...saved }
  delete payload._id
  delete payload._openid
  try {
    const col = db.collection(COLLECTIONS.shopProfile)
    if (typeof col.doc === 'function' && typeof col.doc(SHOP_PROFILE_DOC_ID).set === 'function') {
      await col.doc(SHOP_PROFILE_DOC_ID).set({ data: payload })
    } else {
      await col.add({ data: { _id: SHOP_PROFILE_DOC_ID, ...payload } })
    }
    cloudState.syncedAt = Date.now()
    return { ok: true, mode: 'cloud', profile: saved }
  } catch (err) {
    return {
      ok: false,
      mode: 'local',
      profile: saved,
      reason: `门店名片云端写入失败，已保存到本机：${err && err.message ? err.message : '网络异常'}`
    }
  }
}

async function saveAppointmentToCloud(appointment) {
  if (!appointment || !appointment.id) return { ok: false, mode: 'local', reason: '无效预约信息' }
  const db = getDatabase()
  if (!db) return { ok: false, mode: 'local', reason: cloudState.reason }
  const payload = {
    ...appointment,
    cloudSynced: true,
    updatedAt: Date.now()
  }
  delete payload._id
  delete payload._openid
  try {
    const col = db.collection(COLLECTIONS.appointments)
    if (typeof col.doc === 'function' && typeof col.doc(appointment.id).set === 'function') {
      await col.doc(appointment.id).set({ data: payload })
    } else {
      await col.add({ data: { _id: appointment.id, ...payload } })
    }
    markAppointmentCloudSynced(appointment.id)
    cloudState.syncedAt = Date.now()
    return { ok: true, mode: 'cloud', id: appointment.id }
  } catch (err) {
    return {
      ok: false,
      mode: 'local',
      reason: `预约线索云端写入失败，已保存到本机：${err && err.message ? err.message : '网络异常'}`
    }
  }
}

async function syncAppointmentsFromCloud() {
  const localItems = readAppointments()
  const db = getDatabase()
  if (!db) {
    return { ok: false, mode: 'local', items: localItems, reason: cloudState.reason }
  }
  try {
    const res = await db.collection(COLLECTIONS.appointments).limit(100).get()
    const cloudDocs = Array.isArray(res && res.data) ? res.data.map(stripCloudMeta).filter(Boolean) : []
    const byId = new Map()
    for (const item of localItems) byId.set(item.id, item)
    for (const item of cloudDocs) byId.set(item.id, item)
    const merged = replaceAppointmentsCache(Array.from(byId.values()))
    cloudState.syncedAt = Date.now()
    return { ok: true, mode: 'cloud', items: merged, cloudCount: cloudDocs.length }
  } catch (err) {
    return {
      ok: false,
      mode: 'local',
      items: localItems,
      reason: `预约线索云端拉取失败，已使用本机记录：${err && err.message ? err.message : '网络异常'}`
    }
  }
}

async function updateAppointmentStatusInCloud(id, status) {
  if (!id) return { ok: false, mode: 'local' }
  const db = getDatabase()
  if (!db) return { ok: false, mode: 'local', reason: cloudState.reason }
  try {
    const col = db.collection(COLLECTIONS.appointments)
    if (typeof col.doc === 'function' && typeof col.doc(id).update === 'function') {
      await col.doc(id).update({ data: { status, updatedAt: Date.now() } })
    }
    cloudState.syncedAt = Date.now()
    return { ok: true, mode: 'cloud' }
  } catch (err) {
    return {
      ok: false,
      mode: 'local',
      reason: `云端状态更新失败，本机已更新：${err && err.message ? err.message : '网络异常'}`
    }
  }
}

async function deleteAppointmentFromCloud(id) {
  if (!id) return { ok: false, mode: 'local' }
  const db = getDatabase()
  if (!db) return { ok: false, mode: 'local', reason: cloudState.reason }
  try {
    const col = db.collection(COLLECTIONS.appointments)
    if (typeof col.doc === 'function') {
      await col.doc(id).remove()
    }
    cloudState.syncedAt = Date.now()
    return { ok: true, mode: 'cloud' }
  } catch (err) {
    return {
      ok: false,
      mode: 'local',
      reason: `云端删除失败，本机已移除：${err && err.message ? err.message : '网络异常'}`
    }
  }
}

module.exports = {
  COLLECTIONS,
  SHOP_PROFILE_DOC_ID,
  initCloud,
  getCloudStatus,
  resetCloudState,
  isCloudFileId,
  uploadMediaIfCloud,
  syncProductsFromCloud,
  saveProductToCloud,
  deleteProductFromCloud,
  syncShopProfileFromCloud,
  saveShopProfileToCloud,
  saveAppointmentToCloud,
  syncAppointmentsFromCloud,
  updateAppointmentStatusInCloud,
  deleteAppointmentFromCloud
}

// Existing pages import these functions before launch. Dispatch at call time.
let services
module.exports.bindServices = value => { services = value }
const routes = {
  syncProductsFromCloud: async s => ({items: replaceProductsCache(await s.ProductRepo.list())}),
  syncShopProfileFromCloud: async s => ({profile: saveShopProfile(await s.StoreRepo.get())}),
  saveProductToCloud: s => s.ProductRepo.save,
  deleteProductFromCloud: s => s.ProductRepo.remove,
  saveShopProfileToCloud: s => s.StoreRepo.save,
  saveAppointmentToCloud: s => s.LeadRepo.create,
  syncAppointmentsFromCloud: async s => ({items: await s.LeadRepo.list()}),
  updateAppointmentStatusInCloud: s => s.LeadRepo.updateStatus,
  deleteAppointmentFromCloud: s => s.LeadRepo.remove
}
Object.keys(routes).forEach(name => {
  const original = module.exports[name]
  module.exports[name] = async (...args) => {
    if (!services) return original(...args)
    try {
      const action = routes[name](services)
      const result = await (typeof action === 'function' ? action(...args) : action)
      return {ok:true, mode:'cloud', ...result}
    } catch (err) { return {ok:false, reason:err.message} }
  }
})
