const {
  rooms,
  windowScenes,
  lightingModes,
  palette,
  patterns,
  layouts,
  layerModes,
  sheerTones,
  sheerStyles,
  normalizeScheme
} = require('./curtains.js')
const { normalizeSellingTags } = require('./catalog.js')
const { normalizeShopProfile, PERSONAL_RECORD_MODE } = require('./store.js')

function formatPosterDate(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function buildPairingSummary(rawScheme) {
  const s = normalizeScheme(rawScheme)
  const layer = (layerModes[s.layerMode] || layerModes[0]).label
  const win = (windowScenes[s.windowScene] || windowScenes[0]).label
  const light = (lightingModes[s.lighting] || lightingModes[0]).label
  const room = (rooms[s.room] || rooms[0]).label
  const tone = (palette[s.tone] || palette[0]).label
  const pattern = patterns[s.pattern] || patterns[0]
  const layout = layouts[s.layout] || layouts[0]
  const sheerTone = (sheerTones[s.sheerTone] || sheerTones[0]).label
  const sheerStyle = (sheerStyles[s.sheerStyle] || sheerStyles[0]).label

  const lines = [
    { label: '窗型与光线', value: `${win} · ${light}（${room}）` },
    { label: '搭配方式', value: layer }
  ]
  if (s.layerMode !== 2) {
    const openText = s.layout === 3 ? '卷帘升降' : `开合 ${s.opening}%`
    lines.push({ label: '外层布帘', value: `${tone} · ${pattern} · ${layout} · ${openText}` })
  }
  if (s.layerMode !== 1) {
    lines.push({ label: '内层窗纱', value: `${sheerTone} · ${sheerStyle}` })
  }
  return {
    shortText: `${win} · ${light} · ${layer}`,
    lines
  }
}

function buildPosterModel({ product, scheme, shopProfile, previewImage = '', previewView = 'tryon', now, personalMode = PERSONAL_RECORD_MODE } = {}) {
  const prod = product && typeof product === 'object' ? product : {}
  const tags = normalizeSellingTags(prod)
  const shop = normalizeShopProfile(shopProfile)
  const pairing = buildPairingSummary(scheme)
  const badgeList = [
    tags.shadingRate,
    tags.materialTag,
    ...tags.styleTags
  ].filter(Boolean).slice(0, 4)

  const resolvedImage = previewImage || prod.roomCover || prod.image || prod.posterPath || ''
  return {
    productId: prod.id || '',
    title: prod.name || '窗边光影记录',
    categoryRoom: [prod.category || '布艺光影', prod.room || ''].filter(Boolean).join(' · '),
    priceLabel: personalMode ? '' : (tags.priceLabel || '到店享专属定制价'),
    tags: badgeList,
    shadingRate: tags.shadingRate,
    materialTag: tags.materialTag,
    styleTags: tags.styleTags,
    description: typeof prod.description === 'string' ? prod.description.trim().slice(0, 60) : '',
    previewImage: resolvedImage,
    previewBadge: previewView === 'room' ? '实景光影记录' : '光影开合预览',
    pairingLines: pairing.lines,
    pairingShort: pairing.shortText,
    shop,
    personalMode: Boolean(personalMode),
    generatedDate: formatPosterDate(now)
  }
}

function buildShareAppMessage({ product, shopProfile, sceneSummary, personalMode = PERSONAL_RECORD_MODE } = {}) {
  const shop = normalizeShopProfile(shopProfile)
  if (!product || !product.id) {
    return buildCatalogShareMessage({ shopProfile: shop })
  }
  const tags = normalizeSellingTags(product)
  const pricePart = (!personalMode && tags.priceLabel) ? ` ${tags.priceLabel}` : ''
  const shadingPart = tags.shadingRate ? `｜${tags.shadingRate}` : ''
  const title = `${product.name}${pricePart}${shadingPart} - ${shop.shopName}`
  const imageUrl = product.roomCover || product.image || product.posterPath || undefined
  const query = sceneSummary ? `&note=${encodeURIComponent(sceneSummary)}` : ''
  return {
    title: title.slice(0, 48),
    path: `/pages/detail/index?id=${encodeURIComponent(product.id)}${query}`,
    ...(imageUrl ? { imageUrl } : {})
  }
}

function buildCatalogShareMessage({ shopProfile, totalCount } = {}) {
  const shop = normalizeShopProfile(shopProfile)
  const countText = Number.isFinite(totalCount) && totalCount > 0 ? `（${totalCount}款光影图鉴）` : ''
  return {
    title: `${shop.shopName}${countText}｜${shop.servicePromise}`.slice(0, 48),
    path: '/pages/catalog/index'
  }
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function fillRoundRect(ctx, x, y, w, h, r, fillStyle) {
  roundRectPath(ctx, x, y, w, h, r)
  ctx.fillStyle = fillStyle
  ctx.fill()
}

function drawClippedText(ctx, text, x, y, maxWidth) {
  const str = String(text || '')
  if (!str) return
  if (typeof ctx.measureText !== 'function' || !maxWidth) {
    ctx.fillText(str, x, y)
    return
  }
  if (ctx.measureText(str).width <= maxWidth) {
    ctx.fillText(str, x, y)
    return
  }
  let out = str
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1)
  }
  ctx.fillText(`${out}…`, x, y)
}

function defaultLoadImage(canvas, src) {
  if (!src || !canvas || typeof canvas.createImage !== 'function') return Promise.resolve(null)
  return new Promise(resolve => {
    try {
      const img = canvas.createImage()
      img.onload = () => resolve(img)
      img.onerror = () => resolve(null)
      img.src = src
    } catch (_) {
      resolve(null)
    }
  })
}

async function drawSelectionPoster(canvas, ctx, model, options = {}) {
  const width = options.width || 750
  const height = options.height || 1180
  const dpr = Math.max(1, Math.min(3, Number(options.dpr) || 2))
  const loadImage = options.loadImage || (src => defaultLoadImage(canvas, src))

  if (canvas) {
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
  }
  if (typeof ctx.setTransform === 'function') {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  } else if (typeof ctx.scale === 'function') {
    ctx.scale(dpr, dpr)
  }

  // 1. 暖米棕底色
  ctx.fillStyle = '#f3eee8'
  ctx.fillRect(0, 0, width, height)

  // 2. 顶部品牌头带
  fillRoundRect(ctx, 36, 32, width - 72, 118, 24, '#594438')
  ctx.fillStyle = '#fffdf8'
  ctx.font = 'bold 34px sans-serif'
  drawClippedText(ctx, model.shop.shopName, 64, 84, 460)
  ctx.fillStyle = '#e7d9cc'
  ctx.font = '22px sans-serif'
  const headSub = model.personalMode
    ? `个人窗景光影手记 · ${model.shop.servicePromise}`
    : `专属窗帘选款方案 · ${model.shop.servicePromise}`
  drawClippedText(ctx, headSub, 64, 122, 500)
  ctx.fillStyle = '#e7d9cc'
  ctx.font = '20px sans-serif'
  ctx.fillText(model.generatedDate, width - 178, 82)

  // 3. 主视觉卡片
  const cardX = 36
  const cardY = 172
  const cardW = width - 72
  const imgH = 420
  fillRoundRect(ctx, cardX, cardY, cardW, 650, 26, '#fffcf8')

  const imgX = cardX + 20
  const imgY = cardY + 20
  const imgW = cardW - 40
  const img = model.previewImage ? await loadImage(model.previewImage) : null
  ctx.save()
  roundRectPath(ctx, imgX, imgY, imgW, imgH, 18)
  ctx.clip()
  if (img && img.width && img.height) {
    const scale = Math.max(imgW / img.width, imgH / img.height)
    const drawW = img.width * scale
    const drawH = img.height * scale
    const dx = imgX + (imgW - drawW) / 2
    const dy = imgY + (imgH - drawH) / 2
    ctx.drawImage(img, dx, dy, drawW, drawH)
  } else {
    // 兜底暖色调窗帘示意
    ctx.fillStyle = '#e8dfd4'
    ctx.fillRect(imgX, imgY, imgW, imgH)
    ctx.fillStyle = '#d3c4b4'
    ctx.fillRect(imgX + 120, imgY + 60, imgW - 240, imgH - 120)
    ctx.fillStyle = '#8b6f5c'
    ctx.fillRect(imgX + 70, imgY + 46, 130, imgH - 80)
    ctx.fillRect(imgX + imgW - 200, imgY + 46, 130, imgH - 80)
    ctx.fillStyle = '#594438'
    ctx.font = '24px sans-serif'
    ctx.fillText(model.personalMode ? '窗边光影志预览' : `${model.shop.shopName}选款预览`, imgX + imgW / 2 - 96, imgY + imgH / 2)
  }
  ctx.restore()

  // 主图角标
  fillRoundRect(ctx, imgX + 16, imgY + 16, 178, 42, 21, 'rgba(50, 40, 32, 0.78)')
  ctx.fillStyle = '#fffdf8'
  ctx.font = '21px sans-serif'
  ctx.fillText(model.previewBadge || '光影图鉴卡', imgX + 34, imgY + 44)

  // 4. 名称与属性标签
  const infoY = imgY + imgH + 46
  ctx.fillStyle = '#322820'
  ctx.font = 'bold 36px sans-serif'
  drawClippedText(ctx, model.title, imgX, infoY, model.personalMode ? imgW : 410)

  if (!model.personalMode && model.priceLabel) {
    ctx.fillStyle = '#9a4f2b'
    ctx.font = 'bold 30px sans-serif'
    drawClippedText(ctx, model.priceLabel, width - 260, infoY, 200)
  }

  ctx.fillStyle = '#7c6b5f'
  ctx.font = '23px sans-serif'
  drawClippedText(ctx, model.categoryRoom, imgX, infoY + 36, imgW)

  // 标签胶囊
  let tagX = imgX
  const tagY = infoY + 54
  for (const tag of model.tags || []) {
    const estWidth = Math.max(104, Math.min(220, tag.length * 22 + 34))
    if (tagX + estWidth > imgX + imgW) break
    fillRoundRect(ctx, tagX, tagY, estWidth, 42, 12, '#f1e7dc')
    ctx.fillStyle = '#594438'
    ctx.font = 'bold 21px sans-serif'
    drawClippedText(ctx, tag, tagX + 16, tagY + 28, estWidth - 28)
    tagX += estWidth + 12
  }

  // 5. 当前搭配参数卡片
  const pairY = tagY + 62
  const pairH = 216
  fillRoundRect(ctx, 36, pairY, width - 72, pairH, 24, '#fffcf8')
  ctx.fillStyle = '#594438'
  ctx.font = 'bold 26px sans-serif'
  ctx.fillText('当前搭配参数', 64, pairY + 44)

  let lineY = pairY + 86
  for (const row of (model.pairingLines || []).slice(0, 4)) {
    ctx.fillStyle = '#857366'
    ctx.font = '22px sans-serif'
    ctx.fillText(row.label, 64, lineY)
    ctx.fillStyle = '#322820'
    ctx.font = 'bold 22px sans-serif'
    drawClippedText(ctx, row.value, 204, lineY, width - 268)
    lineY += 34
  }

  // 6. 底部说明区
  const footerY = pairY + pairH + 20
  const footerH = height - footerY - 32
  fillRoundRect(ctx, 36, footerY, width - 72, footerH, 24, '#3c2e26')
  ctx.fillStyle = '#fffdf8'
  ctx.font = 'bold 26px sans-serif'
  if (model.personalMode) {
    drawClippedText(ctx, `${model.shop.shopName} · 窗边光影与布艺纹理手记`, 64, footerY + 44, width - 128)
    ctx.fillStyle = '#e7d9cc'
    ctx.font = '22px sans-serif'
    drawClippedText(ctx, '日常记录居家窗帘垂感、透光层次与配色灵感', 64, footerY + 84, width - 128)
    drawClippedText(ctx, '仅作个人记录与观赏使用', 64, footerY + 118, width - 128)
  } else {
    drawClippedText(ctx, `${model.shop.shopName} · 在线客服与实样咨询`, 64, footerY + 44, width - 128)
    ctx.fillStyle = '#e7d9cc'
    ctx.font = '22px sans-serif'
    drawClippedText(ctx, `电话：${model.shop.phone}    微信：${model.shop.wechat}`, 64, footerY + 84, width - 128)
    drawClippedText(ctx, `地址：${model.shop.address}（${model.shop.businessHours}）`, 64, footerY + 118, width - 128)
  }

  return { width, height, dpr, hasImage: !!(img && img.width && img.height) }
}

module.exports = {
  formatPosterDate,
  buildPairingSummary,
  buildPosterModel,
  buildShareAppMessage,
  buildCatalogShareMessage,
  drawSelectionPoster
}
