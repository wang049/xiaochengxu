const SHOP_PROFILE_KEY = 'curtain-showroom-shop-profile-v1'
const OWNER_MODE_KEY = 'curtain-showroom-owner-mode-v1'
const OWNER_PIN_HASH_KEY = 'curtain-showroom-owner-pin-hash-v1'
const CLOUD_ENV_KEY = 'curtain-showroom-cloud-env-v1'

// 按 CLOUD_SETUP.md 开通微信云开发后，把环境 ID 填到这里即可开启全店跨设备同步；留空则自动降级为本机展厅模式。
const DEFAULT_CLOUD_ENV_ID = ''
const DEFAULT_OWNER_PIN = '8888'

const DEFAULT_SHOP_PROFILE = Object.freeze({
  shopName: '暖居窗帘软装馆',
  slogan: '严选垂感面料 · 实景先试搭再定制',
  address: '家居建材城 B区 2楼 208 室',
  businessHours: '09:30 - 19:30',
  servicePromise: '免费上门量尺 · 48小时快装',
  phone: '13800138000',
  wechat: 'nuanju_curtain'
})

function safeGetStorage(key) {
  try {
    if (typeof wx !== 'undefined' && wx && typeof wx.getStorageSync === 'function') {
      return wx.getStorageSync(key)
    }
  } catch (_) {}
  return undefined
}

function safeSetStorage(key, value) {
  if (typeof wx !== 'undefined' && wx && typeof wx.setStorageSync === 'function') {
    wx.setStorageSync(key, value)
  }
}

function hashPin(pin) {
  const raw = `krow-curtain-pin::${String(pin || '').trim()}`
  let h = 2166136261
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return `fnv1a_${(h >>> 0).toString(16).padStart(8, '0')}`
}

const DEFAULT_OWNER_PIN_HASH = hashPin(DEFAULT_OWNER_PIN)

function normalizeShopProfile(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const pick = (field, maxLen) => {
    const val = typeof src[field] === 'string' ? src[field].trim() : ''
    return (val || DEFAULT_SHOP_PROFILE[field]).slice(0, maxLen)
  }
  return {
    shopName: pick('shopName', 28),
    slogan: pick('slogan', 40),
    address: pick('address', 60),
    businessHours: pick('businessHours', 30),
    servicePromise: pick('servicePromise', 40),
    phone: pick('phone', 24),
    wechat: pick('wechat', 32),
    updatedAt: typeof src.updatedAt === 'number' ? src.updatedAt : 0
  }
}

function getShopProfile() {
  const saved = safeGetStorage(SHOP_PROFILE_KEY)
  return normalizeShopProfile(saved)
}

function saveShopProfile(profile) {
  const normalized = {
    ...normalizeShopProfile(profile),
    updatedAt: Date.now()
  }
  safeSetStorage(SHOP_PROFILE_KEY, normalized)
  return normalized
}

function getCloudEnvId() {
  const saved = safeGetStorage(CLOUD_ENV_KEY)
  if (typeof saved === 'string' && saved.trim()) return saved.trim()
  return String(DEFAULT_CLOUD_ENV_ID || '').trim()
}

function setCloudEnvId(envId) {
  const next = String(envId || '').trim()
  safeSetStorage(CLOUD_ENV_KEY, next)
  return next
}

function getStoredPinHash() {
  const saved = safeGetStorage(OWNER_PIN_HASH_KEY)
  return typeof saved === 'string' && saved.startsWith('fnv1a_') ? saved : DEFAULT_OWNER_PIN_HASH
}

function verifyOwnerPin(pin) {
  const trimmed = String(pin || '').trim()
  if (!trimmed) return false
  return hashPin(trimmed) === getStoredPinHash()
}

function isOwnerMode() {
  return safeGetStorage(OWNER_MODE_KEY) === true
}

function setOwnerMode(enabled) {
  const flag = !!enabled
  safeSetStorage(OWNER_MODE_KEY, flag)
  return flag
}

function unlockOwnerMode(pin) {
  if (!verifyOwnerPin(pin)) return { ok: false, message: '店主口令不正确（默认 8888）' }
  setOwnerMode(true)
  return { ok: true, message: '已进入老板管理模式' }
}

function lockOwnerMode() {
  setOwnerMode(false)
  return { ok: true, message: '已切换回顾客浏览模式' }
}

function updateOwnerPin(oldPin, newPin) {
  if (!verifyOwnerPin(oldPin)) return { ok: false, message: '原口令不正确' }
  const clean = String(newPin || '').trim()
  if (clean.length < 4 || clean.length > 16) {
    return { ok: false, message: '新口令需为 4-16 位字符' }
  }
  safeSetStorage(OWNER_PIN_HASH_KEY, hashPin(clean))
  return { ok: true, message: '店主口令已更新' }
}

module.exports = {
  SHOP_PROFILE_KEY,
  OWNER_MODE_KEY,
  OWNER_PIN_HASH_KEY,
  CLOUD_ENV_KEY,
  DEFAULT_CLOUD_ENV_ID,
  DEFAULT_OWNER_PIN,
  DEFAULT_OWNER_PIN_HASH,
  DEFAULT_SHOP_PROFILE,
  hashPin,
  normalizeShopProfile,
  getShopProfile,
  saveShopProfile,
  getCloudEnvId,
  setCloudEnvId,
  verifyOwnerPin,
  isOwnerMode,
  setOwnerMode,
  unlockOwnerMode,
  lockOwnerMode,
  updateOwnerPin
}
