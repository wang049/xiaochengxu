const SHOP_PROFILE_KEY = 'curtain-showroom-shop-profile-v1'
const OWNER_MODE_KEY = 'curtain-showroom-owner-mode-v1'
const OWNER_PIN_HASH_KEY = 'curtain-showroom-owner-pin-hash-v1'
const CLOUD_ENV_KEY = 'curtain-showroom-cloud-env-v1'

// 按 CLOUD_SETUP.md 开通微信云开发后，把环境 ID 填到这里即可开启跨设备同步；留空则自动降级为本机模式。
const DEFAULT_CLOUD_ENV_ID = ''
const DEFAULT_OWNER_PIN = '761121'
// 个人备案 / 纯记录观赏模式：true 时前台隐藏价格、套餐报价、预算估算、客服咨询与门店联系方式，100% 适配个人记录与观赏定位。
const PERSONAL_RECORD_MODE = true

const DEFAULT_SHOP_PROFILE = Object.freeze({
  shopName: '窗边光影志',
  slogan: '记录窗边光影与布艺纹理 · 个人日常观赏笔记',
  address: '个人居家光影与软装笔记',
  businessHours: '日常持续记录',
  servicePromise: '居家布艺纹理与窗边光影记录',
  phone: '',
  wechat: ''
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
  if (appAuth()) return appAuth().role === "merchant"
  return safeGetStorage(OWNER_MODE_KEY) === true
}

function setOwnerMode(enabled) {
  const flag = !!enabled
  safeSetStorage(OWNER_MODE_KEY, flag)
  return flag
}

function appAuth() {
  const app = typeof getApp === "function" && getApp()
  return app && app.services && app.services.AuthService
}
function unlockOwnerMode(pin) {
  if (appAuth() && getCloudEnvId() && !verifyOwnerPin(pin)) return {ok:false,message:"口令错误"}
  if (appAuth() && getCloudEnvId() && appAuth().role !== "merchant") {
    appAuth().login().catch(() => setOwnerMode(false))
    return {ok:false,message:"正在核验云端店员权限，稍后请重试"}
  }
  if (!verifyOwnerPin(pin)) return { ok: false, message: '管理口令不正确，请重试' }
  setOwnerMode(true)
  if (appAuth() && !getCloudEnvId()) appAuth().login(pin).catch(() => setOwnerMode(false))
  return { ok: true, message: '已进入个人管理模式' }
}

function lockOwnerMode() {
  if (appAuth()) appAuth().logout()
  setOwnerMode(false)
  return { ok: true, message: '已切换回日常观赏模式' }
}

function updateOwnerPin(oldPin, newPin) {
  if (!verifyOwnerPin(oldPin)) return { ok: false, message: '原口令不正确' }
  const clean = String(newPin || '').trim()
  if (clean.length < 4 || clean.length > 16) {
    return { ok: false, message: '新口令需为 4-16 位字符' }
  }
  safeSetStorage(OWNER_PIN_HASH_KEY, hashPin(clean))
  return { ok: true, message: '管理口令已更新' }
}

/**
 * 构造「一键复制搭配与预算清单」的客服咨询文本
 */
function buildServiceConsultText({
  product = null,
  scheme = null,
  scene = null,
  budget = null,
  shopProfile = null,
  palette = [],
  windowScenes = [],
  lightingModes = [],
  mountStyles = [],
  spliceModes = [],
  spliceColors = [],
  sheerTones = []
} = {}) {
  const shop = normalizeShopProfile(shopProfile || getShopProfile())
  const lines = [`【${shop.shopName} · 窗帘选款咨询清单】`]

  if (product && product.name) {
    const meta = [product.category, product.shadingRate, product.priceLabel].filter(Boolean).join(' · ')
    lines.push(`意向款式：${product.name}${meta ? `（${meta}）` : ''}`)
  } else {
    lines.push('咨询意向：门店窗帘搭配与定制方案咨询')
  }

  if (scheme && typeof scheme === 'object') {
    const toneObj = Array.isArray(palette) && palette[scheme.tone] ? palette[scheme.tone] : null
    const winObj = Array.isArray(windowScenes) && windowScenes[scheme.windowScene] ? windowScenes[scheme.windowScene] : null
    const lightObj = Array.isArray(lightingModes) && lightingModes[scheme.lighting] ? lightingModes[scheme.lighting] : null
    const mountObj = Array.isArray(mountStyles) && mountStyles[scheme.mountStyle || 0] ? mountStyles[scheme.mountStyle || 0] : null
    const spliceObj = Array.isArray(spliceModes) && spliceModes[scheme.spliceMode || 0] ? spliceModes[scheme.spliceMode || 0] : null
    const spliceColObj = Array.isArray(spliceColors) && spliceColors[scheme.spliceColor !== undefined ? scheme.spliceColor : 1]
      ? spliceColors[scheme.spliceColor !== undefined ? scheme.spliceColor : 1]
      : null
    const sheerToneObj = Array.isArray(sheerTones) && sheerTones[scheme.sheerTone] ? sheerTones[scheme.sheerTone] : null

    const parts = []
    if (toneObj) parts.push(`颜色：${toneObj.label}`)
    if (mountObj) parts.push(`挂法：${mountObj.label}`)
    if (spliceObj && (scheme.spliceMode || 0) > 0) {
      parts.push(`拼色：${spliceObj.label}${spliceColObj ? `(${spliceColObj.label})` : ''}`)
    }
    if (scene && scene.sheerProductName) {
      parts.push(`窗纱：${scene.sheerProductName}`)
    } else if (sheerToneObj && (!scene || scene.sheer !== false)) {
      parts.push(`窗纱：${sheerToneObj.label}柔纱`)
    }
    if (winObj) parts.push(`场景：${winObj.label}${lightObj ? `·${lightObj.label}` : ''}`)
    if (parts.length) lines.push(`试搭参数：${parts.join(' / ')}`)
  }

  if (budget && typeof budget === 'object' && budget.rangeLabel) {
    const dimText = budget.summaryText || (budget.width ? `窗宽约 ${budget.width}m` : '')
    lines.push(`预算估算：${budget.rangeLabel}${dimText ? `（${dimText}）` : ''}`)
  }

  lines.push(`客服在线：${shop.businessHours} · 微信 ${shop.wechat}`)
  return lines.join('\n')
}

/**
 * 构造微信原生 <button open-type="contact"> 携带商品卡片参数
 */
function buildContactCardProps({ product = null, shopProfile = null, roomCoverUrl = '' } = {}) {
  const shop = normalizeShopProfile(shopProfile || getShopProfile())
  if (product && product.id) {
    return {
      title: `${product.name}${product.priceLabel ? ` · ${product.priceLabel}` : ''}`,
      path: `/pages/detail/index?id=${encodeURIComponent(product.id)}`,
      img: roomCoverUrl || product.roomCover || product.image || '',
      sessionFrom: `curtain_product_${product.id}`
    }
  }
  return {
    title: `${shop.shopName} · 窗帘展厅咨询`,
    path: '/pages/catalog/index',
    img: '',
    sessionFrom: 'curtain_catalog_home'
  }
}

module.exports = {
  SHOP_PROFILE_KEY,
  OWNER_MODE_KEY,
  OWNER_PIN_HASH_KEY,
  CLOUD_ENV_KEY,
  DEFAULT_CLOUD_ENV_ID,
  DEFAULT_OWNER_PIN,
  DEFAULT_OWNER_PIN_HASH,
  PERSONAL_RECORD_MODE,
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
  updateOwnerPin,
  buildServiceConsultText,
  buildContactCardProps
}
