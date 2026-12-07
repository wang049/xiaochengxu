const APPOINTMENTS_KEY = 'curtain-showroom-appointments-v1'

const WIDTH_PRESETS = Object.freeze([2.0, 2.5, 3.0, 3.5, 4.0])
const HEIGHT_PRESETS = Object.freeze([2.4, 2.8, 3.2, 3.6])
const WINDOW_COUNT_PRESETS = Object.freeze([1, 2, 4, 6, 10])
const ESTIMATE_MODES = Object.freeze([
  { id: 'practical', label: '家庭按窗宽' },
  { id: 'business', label: '商务按面积(㎡)' }
])
const PLEAT_OPTIONS = Object.freeze([
  { label: '1.8倍简约', shortLabel: '1.8倍', value: 1.8 },
  { label: '2.0倍标准', shortLabel: '2.0倍', value: 2.0 },
  { label: '2.5倍丰满', shortLabel: '2.5倍', value: 2.5 }
])
const HARDWARE_OPTIONS = Object.freeze([
  { id: 'none', label: '自备轨道', unitPrice: 0 },
  { id: 'track', label: '静音滑轨', unitPrice: 38 },
  { id: 'rod', label: '暖棕罗马杆', unitPrice: 52 },
  { id: 'electric', label: '静音电动轨', unitPrice: 188 }
])

const DEFAULT_UNIT_PRICES = Object.freeze({
  '遮光帘': 68,
  '纱帘': 38,
  '卷帘 / 百叶': 85,
  '布艺帘': 78,
  '待分类': 68
})
const DEFAULT_SHEER_UNIT_PRICE = 38
const DEFAULT_WINDOW_HEIGHT = 2.6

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

function clamp(v, min, max) {
  const n = Number(v)
  if (!Number.isFinite(n)) return min
  return Math.min(max, Math.max(min, n))
}

function parseUnitPrice(priceLabel, category = '') {
  const raw = String(priceLabel || '').trim()
  const isSqm = /㎡|m2|平方|平米/i.test(raw) || category === '卷帘 / 百叶'
  const match = raw.match(/(\d+(?:\.\d{1,2})?)/)
  if (match) {
    const num = Number(match[1])
    if (Number.isFinite(num) && num > 0 && num <= 5000) {
      return {
        unitPrice: num,
        unitType: isSqm ? 'sqm' : 'meter',
        parsed: true
      }
    }
  }
  const fallback = DEFAULT_UNIT_PRICES[category] || 68
  return {
    unitPrice: fallback,
    unitType: isSqm ? 'sqm' : 'meter',
    parsed: false
  }
}

function estimateCurtainBudget(options = {}) {
  const product = options.product || {}
  const category = product.category || options.category || ''
  const priceLabel = product.priceLabel !== undefined ? product.priceLabel : (options.priceLabel || '')
  const estimateMode = String(options.estimateMode || 'practical').trim().toLowerCase() === 'business' ? 'business' : 'practical'
  const width = Number(clamp(options.width !== undefined ? options.width : 3.0, 1.5, 6.0).toFixed(1))
  const height = Number(clamp(options.height !== undefined ? options.height : DEFAULT_WINDOW_HEIGHT, 1.2, 4.5).toFixed(1))
  const windowCount = Math.round(clamp(options.windowCount !== undefined ? options.windowCount : 1, 1, 50))
  const pleatRatio = clamp(options.pleatRatio !== undefined ? options.pleatRatio : 2.0, 1.5, 3.0)
  const includeSheer = options.includeSheer !== undefined ? !!options.includeSheer : (category !== '纱帘')
  const hardware = HARDWARE_OPTIONS.find(h => h.id === options.hardwareId) || HARDWARE_OPTIONS[1]
  const sheerUnitPrice = clamp(options.sheerUnitPrice !== undefined ? options.sheerUnitPrice : DEFAULT_SHEER_UNIT_PRICE, 15, 500)

  const { unitPrice, unitType, parsed } = parseUnitPrice(priceLabel, category)
  const isBusinessMode = estimateMode === 'business'
  const isSqm = isBusinessMode || unitType === 'sqm'

  const singleArea = Number((width * height).toFixed(2))
  const totalArea = Number((singleArea * windowCount).toFixed(1))
  const fabricQuantity = isBusinessMode
    ? totalArea
    : (isSqm ? Number((width * height).toFixed(1)) : Number((width * pleatRatio).toFixed(1)))
  const fabricCost = Math.round(fabricQuantity * unitPrice)

  const sheerQuantity = includeSheer
    ? (isBusinessMode ? totalArea : Number((width * pleatRatio).toFixed(1)))
    : 0
  const sheerCost = includeSheer ? Math.round(sheerQuantity * sheerUnitPrice) : 0

  const trackMultiplier = hardware.unitPrice > 0 ? (includeSheer ? (isBusinessMode ? 1.5 : 1.6) : 1.0) : 0
  const totalTrackMeters = isBusinessMode ? Number((width * windowCount).toFixed(1)) : width
  const hardwareCost = hardware.unitPrice > 0
    ? Math.round(totalTrackMeters * hardware.unitPrice * trackMultiplier)
    : 0

  const baseTotal = fabricCost + sheerCost + hardwareCost
  const minTotal = Math.max(50, Math.round((baseTotal * 0.92) / 10) * 10)
  const maxTotal = Math.max(minTotal + 20, Math.round((baseTotal * 1.12) / 10) * 10)
  const rangeLabel = `¥${minTotal} ~ ¥${maxTotal}`

  const fabricDesc = isBusinessMode
    ? `工程按面积 ${width}m × ${height}m × ${windowCount}套 = ${fabricQuantity}㎡ × ¥${unitPrice}/㎡`
    : (isSqm
      ? `按 ${width}m × ${height}m = ${fabricQuantity}㎡ × ¥${unitPrice}/㎡`
      : `按 ${width}m × ${pleatRatio}倍 = ${fabricQuantity}米 × ¥${unitPrice}/米`)
  const sheerDesc = includeSheer
    ? (isBusinessMode
      ? `加配工程纱帘 ${sheerQuantity}㎡ × ¥${sheerUnitPrice}/㎡`
      : `加配窗纱 ${sheerQuantity}米 × ¥${sheerUnitPrice}/米`)
    : '不含窗纱'
  const hardwareDesc = hardware.unitPrice > 0
    ? `${hardware.label}（${includeSheer ? '双轨' : '单轨'} ${totalTrackMeters}m）`
    : '自备轨道，不计辅料费'

  return {
    estimateMode,
    width,
    height,
    windowCount,
    singleArea,
    totalArea,
    pleatRatio,
    includeSheer,
    hardwareId: hardware.id,
    hardwareLabel: hardware.label,
    unitPrice,
    unitType: isBusinessMode ? 'sqm' : unitType,
    priceParsed: parsed,
    fabricQuantity,
    fabricCost,
    sheerQuantity,
    sheerCost,
    hardwareCost,
    baseTotal,
    minTotal,
    maxTotal,
    rangeLabel,
    breakdown: [
      { label: isBusinessMode ? '工程面积主材' : '布帘用料', amount: fabricCost, detail: fabricDesc },
      { label: '窗纱配搭', amount: sheerCost, detail: sheerDesc },
      { label: '轨道辅料', amount: hardwareCost, detail: hardwareDesc }
    ],
    summaryText: isBusinessMode
      ? `商务工程 ${width}m×${height}m × ${windowCount}套（${totalArea}㎡）· ${includeSheer ? '含窗纱' : '单主帘'} · ${hardware.label}`
      : `窗宽 ${width}m · ${isSqm ? '按面积计价' : `${pleatRatio}倍褶`} · ${includeSheer ? '含窗纱' : '单布帘'} · ${hardware.label}`
  }
}

function normalizeAppointment(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : ''
  const customerName = String(raw.customerName || '').trim().slice(0, 20)
  const contact = String(raw.contact || '').trim().slice(0, 32)
  if (!id || !customerName || !contact) return null
  return {
    id,
    customerName,
    contact,
    community: String(raw.community || '').trim().slice(0, 48),
    windowCount: String(raw.windowCount || '').trim().slice(0, 16),
    productId: String(raw.productId || '').trim().slice(0, 48),
    productName: String(raw.productName || '').trim().slice(0, 40),
    budgetRange: String(raw.budgetRange || '').trim().slice(0, 32),
    estimateSummary: String(raw.estimateSummary || '').trim().slice(0, 80),
    status: raw.status === 'contacted' ? 'contacted' : 'pending',
    createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : Date.now(),
    cloudSynced: !!raw.cloudSynced
  }
}

function validateAppointmentForm(form = {}) {
  const customerName = String(form.customerName || '').trim()
  const contact = String(form.contact || '').trim()
  const community = String(form.community || '').trim()
  const windowCount = String(form.windowCount || '').trim()

  if (!customerName) {
    return { ok: false, message: '请填写您的称呼（如：王女士）' }
  }
  if (customerName.length > 20) {
    return { ok: false, message: '称呼请控制在 20 字以内' }
  }
  if (!contact || contact.length < 5) {
    return { ok: false, message: '请填写有效的联系电话或微信号' }
  }
  if (contact.length > 32) {
    return { ok: false, message: '联系方式长度过长，请检查' }
  }
  return {
    ok: true,
    value: {
      customerName: customerName.slice(0, 20),
      contact: contact.slice(0, 32),
      community: community.slice(0, 48),
      windowCount: windowCount.slice(0, 16),
      productId: String(form.productId || '').trim().slice(0, 48),
      productName: String(form.productName || '').trim().slice(0, 40),
      budgetRange: String(form.budgetRange || '').trim().slice(0, 32),
      estimateSummary: String(form.estimateSummary || '').trim().slice(0, 80)
    }
  }
}

function readAppointments() {
  const saved = safeGetStorage(APPOINTMENTS_KEY)
  if (!Array.isArray(saved)) return []
  return saved
    .map(normalizeAppointment)
    .filter(Boolean)
    .sort((a, b) => b.createdAt - a.createdAt)
}

function replaceAppointmentsCache(items = []) {
  const valid = (Array.isArray(items) ? items : [])
    .map(normalizeAppointment)
    .filter(Boolean)
    .sort((a, b) => b.createdAt - a.createdAt)
  safeSetStorage(APPOINTMENTS_KEY, valid)
  return valid
}

function saveAppointment(form) {
  const check = validateAppointmentForm(form)
  if (!check.ok) return { ok: false, message: check.message }
  const item = normalizeAppointment({
    id: `apt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    ...check.value,
    status: 'pending',
    createdAt: Date.now(),
    cloudSynced: !!form.cloudSynced
  })
  const list = replaceAppointmentsCache([item, ...readAppointments()])
  return { ok: true, item, list }
}

function updateAppointmentStatus(id, status) {
  const targetId = String(id || '').trim()
  if (!targetId) return { ok: false, list: readAppointments() }
  const nextStatus = status === 'contacted' ? 'contacted' : 'pending'
  let found = false
  const updated = readAppointments().map(item => {
    if (item.id !== targetId) return item
    found = true
    return { ...item, status: nextStatus }
  })
  const list = replaceAppointmentsCache(updated)
  return { ok: found, list }
}

function markAppointmentCloudSynced(id) {
  const targetId = String(id || '').trim()
  if (!targetId) return readAppointments()
  const updated = readAppointments().map(item => item.id === targetId ? { ...item, cloudSynced: true } : item)
  return replaceAppointmentsCache(updated)
}

function deleteAppointment(id) {
  const targetId = String(id || '').trim()
  const before = readAppointments()
  const next = before.filter(item => item.id !== targetId)
  const list = replaceAppointmentsCache(next)
  return { ok: next.length < before.length, list }
}

module.exports = {
  APPOINTMENTS_KEY,
  WIDTH_PRESETS,
  HEIGHT_PRESETS,
  WINDOW_COUNT_PRESETS,
  ESTIMATE_MODES,
  PLEAT_OPTIONS,
  HARDWARE_OPTIONS,
  DEFAULT_UNIT_PRICES,
  DEFAULT_SHEER_UNIT_PRICE,
  parseUnitPrice,
  estimateCurtainBudget,
  normalizeAppointment,
  validateAppointmentForm,
  readAppointments,
  replaceAppointmentsCache,
  saveAppointment,
  updateAppointmentStatus,
  markAppointmentCloudSynced,
  deleteAppointment
}
