const { parseUnitPrice } = require('../../data/estimator.js')

const WIDTH_LIMITS = Object.freeze({ min: 0.5, max: 12.0, defaultVal: 3.0 })
const HEIGHT_LIMITS = Object.freeze({ min: 0.8, max: 5.0, defaultVal: 2.7, standardMax: 2.8 })
const WINDOW_COUNT_LIMITS = Object.freeze({ min: 1, max: 50, defaultVal: 1 })

const PLEAT_RATIOS = Object.freeze([
  { value: 1.8, label: '1.8x 简约', desc: '省料利落' },
  { value: 2.0, label: '2.0x 标准', desc: '经典垂感' },
  { value: 2.5, label: '2.5x 丰满', desc: '高定褶皱' }
])

const CRAFT_OPTIONS = Object.freeze([
  { id: 'korean_pleat', label: '韩褶', desc: '高温定型S褶', unitPrice: 18 },
  { id: 'grommet', label: '打孔', desc: '纳米静音环', unitPrice: 15 },
  { id: 'snake_wave', label: '蛇形帘', desc: '极简大波浪', unitPrice: 26 }
])

const TRACK_OPTIONS = Object.freeze([
  { id: 'none', label: '自备轨道', unitPrice: 0, baseFee: 0 },
  { id: 'silent_track', label: '静音滑轨', unitPrice: 45, baseFee: 0 },
  { id: 'roman_rod', label: '罗马杆', unitPrice: 68, baseFee: 0 },
  { id: 'snake_track', label: '蛇形专用轨', unitPrice: 88, baseFee: 0 },
  { id: 'electric_track', label: '电动静音轨', unitPrice: 260, baseFee: 580 }
])

const ACCESSORY_OPTIONS = Object.freeze([
  { id: 'sheer', label: '配同宽窗纱', mode: 'fabric_meter', unitPrice: 38 },
  { id: 'tieback', label: '高定绑带挂钩', mode: 'per_window', unitPrice: 35 },
  { id: 'lead_weight', label: '底边铅坠配重', mode: 'fabric_meter', unitPrice: 12 },
  { id: 'valance', label: '简约窗幔包边', mode: 'width_meter', unitPrice: 65 },
  { id: 'install', label: '上门测量安装', mode: 'per_window', unitPrice: 80 }
])

const VALID_PLEATS = PLEAT_RATIOS.map(item => item.value)

function round2(n) {
  return Math.round(Number(n) * 100) / 100
}

function round1(n) {
  return Math.round(Number(n) * 10) / 10
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n))
}

function resolveUnitPrice(input = {}) {
  if (input.unitPrice !== undefined && input.unitPrice !== null && input.unitPrice !== '') {
    const num = Number(input.unitPrice)
    if (Number.isFinite(num) && num >= 10 && num <= 5000) {
      return { unitPrice: round2(num), unitType: 'meter', parsed: true }
    }
  }
  const product = input.product || {}
  const priceLabel = input.priceLabel !== undefined ? input.priceLabel : (product.priceLabel || '')
  const category = input.category || product.category || ''
  return parseUnitPrice(priceLabel, category)
}

function validateQuoteInput(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const errors = []
  const warnings = []

  // Width
  let width = src.width === undefined || src.width === null || src.width === ''
    ? WIDTH_LIMITS.defaultVal
    : Number(src.width)
  if (!Number.isFinite(width)) {
    errors.push({ field: 'width', message: '窗宽请输入有效数字（0.5m ~ 12.0m）' })
    width = WIDTH_LIMITS.defaultVal
  } else if (width < WIDTH_LIMITS.min || width > WIDTH_LIMITS.max) {
    errors.push({ field: 'width', message: `窗宽需在 ${WIDTH_LIMITS.min}m ~ ${WIDTH_LIMITS.max}m 之间` })
    width = clamp(width, WIDTH_LIMITS.min, WIDTH_LIMITS.max)
  }
  width = round2(width)

  // Height
  let height = src.height === undefined || src.height === null || src.height === ''
    ? HEIGHT_LIMITS.defaultVal
    : Number(src.height)
  if (!Number.isFinite(height)) {
    errors.push({ field: 'height', message: '窗高请输入有效数字（0.8m ~ 5.0m）' })
    height = HEIGHT_LIMITS.defaultVal
  } else if (height < HEIGHT_LIMITS.min || height > HEIGHT_LIMITS.max) {
    errors.push({ field: 'height', message: `窗高需在 ${HEIGHT_LIMITS.min}m ~ ${HEIGHT_LIMITS.max}m 之间` })
    height = clamp(height, HEIGHT_LIMITS.min, HEIGHT_LIMITS.max)
  }
  height = round2(height)
  if (height > HEIGHT_LIMITS.standardMax) {
    warnings.push(`窗高超过定高 ${HEIGHT_LIMITS.standardMax}m，按定宽/拼接损耗加计 25% 用料`)
  }

  // Window count
  let windowCount = src.windowCount === undefined || src.windowCount === null || src.windowCount === ''
    ? WINDOW_COUNT_LIMITS.defaultVal
    : Number(src.windowCount)
  if (!Number.isFinite(windowCount) || !Number.isInteger(windowCount) || windowCount < WINDOW_COUNT_LIMITS.min || windowCount > WINDOW_COUNT_LIMITS.max) {
    errors.push({ field: 'windowCount', message: `窗户套数需为 ${WINDOW_COUNT_LIMITS.min} ~ ${WINDOW_COUNT_LIMITS.max} 的整数` })
    windowCount = Math.round(clamp(Number.isFinite(windowCount) ? windowCount : 1, WINDOW_COUNT_LIMITS.min, WINDOW_COUNT_LIMITS.max))
  }

  // Pleat ratio
  let pleatRatio = src.pleatRatio === undefined || src.pleatRatio === null || src.pleatRatio === ''
    ? 2.0
    : Number(src.pleatRatio)
  if (!VALID_PLEATS.includes(pleatRatio)) {
    errors.push({ field: 'pleatRatio', message: '褶皱倍数仅支持 1.8x / 2.0x / 2.5x' })
    pleatRatio = 2.0
  }

  // Craft
  const craftId = String(src.craftId || 'korean_pleat').trim()
  const craft = CRAFT_OPTIONS.find(item => item.id === craftId)
  if (!craft) {
    errors.push({ field: 'craftId', message: '制作工艺不支持，已回退为韩褶' })
  }
  const resolvedCraft = craft || CRAFT_OPTIONS[0]

  // Track
  const trackId = String(src.trackId || 'silent_track').trim()
  const track = TRACK_OPTIONS.find(item => item.id === trackId)
  if (!track) {
    errors.push({ field: 'trackId', message: '轨道类型不支持，已回退为静音滑轨' })
  }
  const resolvedTrack = track || TRACK_OPTIONS[1]

  if (resolvedCraft.id === 'snake_wave' && resolvedTrack.id === 'roman_rod') {
    warnings.push('蛇形帘建议搭配蛇形专用轨或静音滑轨，罗马杆需定制蛇形配件')
  }

  // Accessories
  const rawAcc = Array.isArray(src.accessories) ? src.accessories : []
  const validAccIds = new Set(ACCESSORY_OPTIONS.map(item => item.id))
  const accessories = Array.from(new Set(rawAcc.filter(id => validAccIds.has(id))))

  // Unit price
  const priceInfo = resolveUnitPrice(src)

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    normalized: {
      width,
      height,
      windowCount,
      pleatRatio,
      craft: resolvedCraft,
      track: resolvedTrack,
      accessories,
      unitPrice: priceInfo.unitPrice,
      unitType: priceInfo.unitType,
      priceParsed: priceInfo.parsed
    }
  }
}

function calculateCurtainQuote(raw = {}) {
  const validation = validateQuoteInput(raw)
  const n = validation.normalized
  const hasSheer = n.accessories.includes('sheer')
  const heightFactor = n.height > HEIGHT_LIMITS.standardMax ? 1.25 : 1.0

  // 用料米数计算
  const fabricMetersPerWindow = round2(n.width * n.pleatRatio * heightFactor)
  const totalFabricMeters = round2(fabricMetersPerWindow * n.windowCount)
  const sheerMeters = hasSheer ? round2(n.width * n.pleatRatio * n.windowCount) : 0
  const trackMeters = round2(n.width * n.windowCount)

  // 分项费用
  const fabricCost = Math.round(totalFabricMeters * n.unitPrice)
  const craftCost = Math.round(totalFabricMeters * n.craft.unitPrice)

  let trackCost = 0
  let trackDetail = '自备轨道，不计轨道费用'
  if (n.track.unitPrice > 0) {
    const dualFactor = hasSheer ? (n.track.id === 'electric_track' ? 1.25 : 1.6) : 1.0
    const railPart = Math.round(trackMeters * n.track.unitPrice * dualFactor)
    const motorPart = (n.track.baseFee || 0) * n.windowCount
    trackCost = railPart + motorPart
    const railModeText = hasSheer ? '双轨' : '单轨'
    trackDetail = `${n.track.label} ${railModeText} ${trackMeters}m × ¥${n.track.unitPrice}/m${motorPart > 0 ? ` + 电机 ¥${motorPart}` : ''}`
  }

  const accessoryItems = []
  let sheerCost = 0
  let otherAccessoriesCost = 0

  for (const accId of n.accessories) {
    const acc = ACCESSORY_OPTIONS.find(item => item.id === accId)
    if (!acc) continue
    let amount = 0
    let detail = ''
    if (acc.id === 'sheer') {
      amount = Math.round(sheerMeters * acc.unitPrice)
      detail = `${sheerMeters}m × ¥${acc.unitPrice}/m`
      sheerCost = amount
    } else if (acc.mode === 'fabric_meter') {
      amount = Math.round(totalFabricMeters * acc.unitPrice)
      detail = `${totalFabricMeters}m × ¥${acc.unitPrice}/m`
      otherAccessoriesCost += amount
    } else if (acc.mode === 'width_meter') {
      amount = Math.round(trackMeters * acc.unitPrice)
      detail = `${trackMeters}m × ¥${acc.unitPrice}/m`
      otherAccessoriesCost += amount
    } else {
      amount = Math.round(n.windowCount * acc.unitPrice)
      detail = `${n.windowCount}窗 × ¥${acc.unitPrice}/窗`
      otherAccessoriesCost += amount
    }
    accessoryItems.push({
      key: `acc_${acc.id}`,
      id: acc.id,
      label: acc.label,
      detail,
      amount
    })
  }

  const totalCost = fabricCost + craftCost + trackCost + sheerCost + otherAccessoriesCost
  const minTotal = Math.max(50, Math.round((totalCost * 0.92) / 10) * 10)
  const maxTotal = Math.max(minTotal + 20, Math.round((totalCost * 1.08) / 10) * 10)
  const rangeLabel = `¥${minTotal} ~ ¥${maxTotal}`

  const fabricDetail = `${n.width}m × ${n.pleatRatio}倍${heightFactor > 1 ? ' × 1.25(超高)' : ''}${n.windowCount > 1 ? ` × ${n.windowCount}窗` : ''} = ${totalFabricMeters}m × ¥${n.unitPrice}/m`
  const craftDetail = `${n.craft.label}工艺 ${totalFabricMeters}m × ¥${n.craft.unitPrice}/m`

  const breakdown = [
    { key: 'fabric', label: '主布用料', detail: fabricDetail, amount: fabricCost },
    { key: 'craft', label: '制作工艺', detail: craftDetail, amount: craftCost },
    { key: 'track', label: '轨道配置', detail: trackDetail, amount: trackCost },
    ...accessoryItems
  ]

  const accLabels = accessoryItems.map(item => item.label)
  const summaryText = `窗宽${n.width}m×窗高${n.height}m${n.windowCount > 1 ? `(${n.windowCount}窗)` : ''} · ${n.pleatRatio}倍${n.craft.label} · 用料${totalFabricMeters}m · ${n.track.label}${accLabels.length ? ` · ${accLabels.join('+')}` : ''}`

  return {
    valid: validation.valid,
    errors: validation.errors,
    warnings: validation.warnings,
    input: {
      width: n.width,
      height: n.height,
      windowCount: n.windowCount,
      pleatRatio: n.pleatRatio,
      craftId: n.craft.id,
      craftLabel: n.craft.label,
      trackId: n.track.id,
      trackLabel: n.track.label,
      accessories: n.accessories,
      unitPrice: n.unitPrice
    },
    heightFactor,
    fabricMetersPerWindow,
    totalFabricMeters,
    sheerMeters,
    trackMeters,
    fabricCost,
    craftCost,
    trackCost,
    sheerCost,
    otherAccessoriesCost,
    totalCost,
    minTotal,
    maxTotal,
    rangeLabel,
    breakdown,
    summaryText
  }
}

function formatQuoteClipboardText(quote, { product = null, shopProfile = null } = {}) {
  const q = quote && quote.breakdown ? quote : calculateCurtainQuote(quote)
  const shopName = (shopProfile && shopProfile.shopName) || '窗帘定制展厅'
  const lines = [`【${shopName} · 智能窗帘报价单】`]
  if (product && product.name) {
    const meta = [product.category, product.shadingRate, product.priceLabel].filter(Boolean).join(' · ')
    lines.push(`款式：${product.name}${meta ? `（${meta}）` : ''}`)
  }
  lines.push(`尺寸：窗宽 ${q.input.width}m × 窗高 ${q.input.height}m${q.input.windowCount > 1 ? `（共 ${q.input.windowCount} 窗）` : ''}`)
  lines.push(`工艺：${q.input.pleatRatio}倍褶 · ${q.input.craftLabel} · 用料 ${q.totalFabricMeters} 米`)
  lines.push('费用明细：')
  for (const row of q.breakdown) {
    lines.push(`- ${row.label}：¥${row.amount}（${row.detail}）`)
  }
  lines.push(`预估总价：¥${q.totalCost}（参考区间 ${q.rangeLabel}）`)
  if (q.warnings && q.warnings.length) {
    lines.push(`提示：${q.warnings.join('；')}`)
  }
  lines.push('注：以上为按输入尺寸实时估算，最终以师傅上门精准量尺为准。')
  return lines.join('\n')
}

module.exports = {
  WIDTH_LIMITS,
  HEIGHT_LIMITS,
  WINDOW_COUNT_LIMITS,
  PLEAT_RATIOS,
  CRAFT_OPTIONS,
  TRACK_OPTIONS,
  ACCESSORY_OPTIONS,
  round1,
  round2,
  validateQuoteInput,
  calculateCurtainQuote,
  formatQuoteClipboardText
}
