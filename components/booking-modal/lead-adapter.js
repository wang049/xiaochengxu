const { saveAppointment } = require('../../data/estimator.js')
const { getShopProfile } = require('../../data/store.js')

const PREFERRED_TIME_SLOTS = Object.freeze([
  '工作日白天',
  '工作日晚上',
  '周末上午',
  '周末下午',
  '随时可约'
])

const PHONE_REGEX = /^1[3-9]\d{9}$/

function normalizePhone(raw) {
  return String(raw || '').replace(/[\s-]/g, '').trim()
}

function maskPhone(phone) {
  const clean = normalizePhone(phone)
  if (clean.length === 11) {
    return `${clean.slice(0, 3)}****${clean.slice(7)}`
  }
  return clean
}

function formatTimeCN(ts) {
  const d = new Date(ts || Date.now())
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${day} ${hh}:${mm}`
}

function validateBookingForm(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const customerName = String(src.customerName || '').trim()
  const phone = normalizePhone(src.phone || src.contact)
  const address = String(src.address || src.community || '').trim()
  const preferredTime = String(src.preferredTime || PREFERRED_TIME_SLOTS[0]).trim()
  const windowCount = String(src.windowCount || '').trim()
  const remark = String(src.remark || '').trim()
  const consent = src.consent === true

  if (!customerName) {
    return { ok: false, field: 'customerName', message: '请填写您的称呼（如：陈女士）' }
  }
  if (customerName.length > 20) {
    return { ok: false, field: 'customerName', message: '称呼请控制在 20 字以内' }
  }
  if (!phone) {
    return { ok: false, field: 'phone', message: '请填写 11 位联系手机号' }
  }
  if (!PHONE_REGEX.test(phone)) {
    return { ok: false, field: 'phone', message: '手机号格式不正确，请输入 11 位中国大陆手机号' }
  }
  if (!address || address.length < 2) {
    return { ok: false, field: 'address', message: '请填写小区名称或安装地址（至少 2 字）' }
  }
  if (address.length > 60) {
    return { ok: false, field: 'address', message: '安装地址请控制在 60 字以内' }
  }
  if (!consent) {
    return { ok: false, field: 'consent', message: '请先勾选同意隐私授权，仅用于本次量尺联系' }
  }

  return {
    ok: true,
    value: {
      customerName: customerName.slice(0, 20),
      phone,
      contact: phone,
      address: address.slice(0, 60),
      community: address.slice(0, 48),
      preferredTime: preferredTime.slice(0, 24),
      windowCount: windowCount.slice(0, 16),
      remark: remark.slice(0, 120),
      productId: String(src.productId || '').trim().slice(0, 48),
      productName: String(src.productName || '').trim().slice(0, 40),
      budgetRange: String(src.budgetRange || '').trim().slice(0, 32),
      estimateSummary: String(src.quoteSummary || src.estimateSummary || '').trim().slice(0, 120),
      consent: true
    }
  }
}

function getAppServices(explicitServices) {
  if (explicitServices && typeof explicitServices === 'object') return explicitServices
  try {
    if (typeof getApp === 'function') {
      const app = getApp()
      if (app && app.services && typeof app.services === 'object') {
        return app.services
      }
    }
  } catch (_) {}
  return null
}

async function resolveStoreConfig(options = {}) {
  const services = getAppServices(options.services)
  if (services && services.StoreRepo && typeof services.StoreRepo.get === 'function') {
    try {
      const remote = await services.StoreRepo.get()
      if (remote && typeof remote === 'object') {
        return { source: 'services', profile: remote }
      }
    } catch (_) {}
  }
  return { source: 'local', profile: getShopProfile() }
}

function buildBookingReceipt(record, source) {
  const ts = Number(record.createdAt) || Date.now()
  return {
    leadId: record.id,
    customerName: record.customerName,
    phoneMasked: maskPhone(record.contact || record.phone),
    address: record.address || record.community || '',
    preferredTime: record.preferredTime || '',
    productName: record.productName || '',
    budgetRange: record.budgetRange || '',
    estimateSummary: record.estimateSummary || '',
    createdAtText: formatTimeCN(ts),
    source,
    sourceLabel: source === 'services' ? '已同步至门店云端台账' : '已保存至本机预约记录（待云端同步）'
  }
}

function buildReceiptCopyText(receipt) {
  if (!receipt) return ''
  const lines = [
    '【上门量尺预约回执】',
    `预约单号：${receipt.leadId}`,
    `客户称呼：${receipt.customerName}`,
    `联系电话：${receipt.phoneMasked}`,
    `量尺地址：${receipt.address}`
  ]
  if (receipt.preferredTime) lines.push(`预约时段：${receipt.preferredTime}`)
  if (receipt.productName) lines.push(`意向款式：${receipt.productName}`)
  if (receipt.budgetRange) lines.push(`参考预算：${receipt.budgetRange}`)
  if (receipt.estimateSummary) lines.push(`报价参数：${receipt.estimateSummary}`)
  lines.push(`提交时间：${receipt.createdAtText}`)
  return lines.join('\n')
}

async function submitBookingLead(form, options = {}) {
  const check = validateBookingForm(form)
  if (!check.ok) {
    return { ok: false, field: check.field, message: check.message }
  }

  const now = Date.now()
  const leadId = `lead-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`
  const payload = {
    id: leadId,
    ...check.value,
    consentAt: now,
    createdAt: now
  }

  const services = getAppServices(options.services)
  if (services && services.LeadRepo && typeof services.LeadRepo.create === 'function') {
    try {
      const created = await services.LeadRepo.create(payload)
      const finalRecord = (created && typeof created === 'object')
        ? { ...payload, ...created, id: created.id || payload.id }
        : payload
      return {
        ok: true,
        source: 'services',
        record: finalRecord,
        receipt: buildBookingReceipt(finalRecord, 'services')
      }
    } catch (err) {
      const msg = String((err && err.message) || '')
      if (/consent|隐私|未同意|拒绝|forbidden/i.test(msg)) {
        return { ok: false, field: 'consent', message: msg || '预约提交被拒绝，请检查隐私同意状态' }
      }
      // 若云服务未部署或网络异常，允许显式降级或透传错误；默认按 M1 契约写拒绝不伪报同步
      if (options.fallbackOnServiceError === false) {
        return { ok: false, field: 'service', message: msg || '云端提交失败，请稍后重试' }
      }
    }
  }

  // 本地兜底 adapter（在四号 M1 服务底座合入前保证前端独立可运行）
  const localSave = typeof options.localSave === 'function' ? options.localSave : saveAppointment
  const localRes = localSave({
    ...payload,
    cloudSynced: false
  })
  if (!localRes || !localRes.ok) {
    return {
      ok: false,
      field: 'local',
      message: (localRes && localRes.message) || '预约保存失败，请重试'
    }
  }
  const finalRecord = { ...payload, ...(localRes.item || {}) }
  return {
    ok: true,
    source: 'local',
    record: finalRecord,
    receipt: buildBookingReceipt(finalRecord, 'local')
  }
}

module.exports = {
  PREFERRED_TIME_SLOTS,
  PHONE_REGEX,
  normalizePhone,
  maskPhone,
  validateBookingForm,
  resolveStoreConfig,
  buildBookingReceipt,
  buildReceiptCopyText,
  submitBookingLead
}
