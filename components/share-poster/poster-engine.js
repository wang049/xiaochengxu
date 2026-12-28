const { normalizeSellingTags } = require('../../data/catalog.js')
const { normalizeShopProfile } = require('../../data/store.js')

function formatDateYMD(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function isAlbumPermissionDenied(err) {
  const msg = String((err && (err.errMsg || err.message)) || '').toLowerCase()
  return /auth deny|authorize|permission|denied/.test(msg)
}

function buildCommercialPosterModel({
  product = null,
  quote = null,
  shopProfile = null,
  previewImage = '',
  sceneSummary = '',
  qrImageUrl = '',
  now
} = {}) {
  const prod = product && typeof product === 'object' ? product : {}
  const tags = normalizeSellingTags(prod)
  const shop = normalizeShopProfile(shopProfile)

  const fabricTags = [
    tags.shadingRate,
    tags.materialTag,
    ...tags.styleTags
  ].filter(Boolean).slice(0, 4)

  const resolvedCover = previewImage || prod.roomCover || prod.image || prod.posterPath || ''
  const priceLabel = tags.priceLabel || '到店享专属定制价'
  const quoteBadge = quote && quote.rangeLabel
    ? `测算参考 ${quote.rangeLabel}${quote.totalFabricMeters ? `（约 ${quote.totalFabricMeters}m）` : ''}`
    : ''

  const contactParts = []
  if (shop.phone) contactParts.push(`电话 ${shop.phone}`)
  if (shop.wechat) contactParts.push(`微信 ${shop.wechat}`)
  const contactLine = contactParts.length
    ? contactParts.join(' · ')
    : '扫码进入小程序 · 联系专属窗帘导购'

  return {
    productId: prod.id || '',
    title: prod.name || '精选高定窗帘',
    categoryRoom: [prod.category || '窗帘定制', prod.room || ''].filter(Boolean).join(' · '),
    priceLabel,
    fabricTags,
    description: typeof prod.description === 'string' ? prod.description.trim().slice(0, 52) : '',
    previewImage: resolvedCover,
    sceneSummary: String(sceneSummary || '').trim(),
    quoteBadge,
    shopName: shop.shopName || '窗帘定制展厅',
    shopAddress: shop.address || '',
    businessHours: shop.businessHours || '',
    contactLine,
    qrImageUrl: String(qrImageUrl || '').trim(),
    qrTitle: '长按识别小程序码',
    qrSubtitle: '在线试搭 · 智能报价 · 预约量尺',
    generatedDate: formatDateYMD(now)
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

function strokeRoundRect(ctx, x, y, w, h, r, strokeStyle, lineWidth = 2) {
  roundRectPath(ctx, x, y, w, h, r)
  ctx.strokeStyle = strokeStyle
  ctx.lineWidth = lineWidth
  ctx.stroke()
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

function drawQrPlaceholder(ctx, x, y, size) {
  // 浅暖白底 + 虚线质感边框 + 三角定位块，预留小程序码占位区
  fillRoundRect(ctx, x, y, size, size, 16, '#fffdf9')
  strokeRoundRect(ctx, x + 2, y + 2, size - 4, size - 4, 14, '#d8ccc0', 2)

  const pad = 16
  const box = 26
  const corners = [
    [x + pad, y + pad],
    [x + size - pad - box, y + pad],
    [x + pad, y + size - pad - box]
  ]
  for (const [cx, cy] of corners) {
    strokeRoundRect(ctx, cx, cy, box, box, 5, '#594438', 3)
    fillRoundRect(ctx, cx + 7, cy + 7, box - 14, box - 14, 2, '#594438')
  }

  // 中心品牌印记
  ctx.fillStyle = '#9e6342'
  ctx.font = 'bold 18px sans-serif'
  ctx.fillText('小程序码', x + size / 2 - 36, y + size / 2 + 6)
  ctx.fillStyle = '#8b7b70'
  ctx.font = '15px sans-serif'
  ctx.fillText('待绑定上线', x + size / 2 - 38, y + size - 18)
}

async function renderCommercialPoster(canvas, ctx, model, options = {}) {
  const width = options.width || 750
  const height = options.height || 1220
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

  // 1. 画布暖米底色
  ctx.fillStyle = '#f4efe9'
  ctx.fillRect(0, 0, width, height)

  // 2. 顶部品牌栏
  fillRoundRect(ctx, 32, 30, width - 64, 108, 22, '#2c221e')
  ctx.fillStyle = '#fffdf8'
  ctx.font = 'bold 32px sans-serif'
  drawClippedText(ctx, model.shopName, 58, 78, 460)
  ctx.fillStyle = '#dfd1c4'
  ctx.font = '21px sans-serif'
  drawClippedText(ctx, '高定窗帘实景选款 · 专属导购海报', 58, 114, 460)
  ctx.fillStyle = '#dfd1c4'
  ctx.font = '20px sans-serif'
  ctx.fillText(model.generatedDate, width - 172, 78)

  // 3. 商品实景主卡
  const cardX = 32
  const cardY = 158
  const cardW = width - 64
  const cardH = 748
  fillRoundRect(ctx, cardX, cardY, cardW, cardH, 24, '#ffffff')

  const imgX = cardX + 20
  const imgY = cardY + 20
  const imgW = cardW - 40
  const imgH = 470
  const coverImg = model.previewImage ? await loadImage(model.previewImage) : null

  ctx.save()
  roundRectPath(ctx, imgX, imgY, imgW, imgH, 16)
  ctx.clip()
  if (coverImg && coverImg.width && coverImg.height) {
    const scale = Math.max(imgW / coverImg.width, imgH / coverImg.height)
    const drawW = coverImg.width * scale
    const drawH = coverImg.height * scale
    const dx = imgX + (imgW - drawW) / 2
    const dy = imgY + (imgH - drawH) / 2
    ctx.drawImage(coverImg, dx, dy, drawW, drawH)
  } else {
    ctx.fillStyle = '#ebe3da'
    ctx.fillRect(imgX, imgY, imgW, imgH)
    ctx.fillStyle = '#d4c5b5'
    ctx.fillRect(imgX + 120, imgY + 64, imgW - 240, imgH - 128)
    ctx.fillStyle = '#8b6f5c'
    ctx.fillRect(imgX + 76, imgY + 50, 126, imgH - 96)
    ctx.fillRect(imgX + imgW - 202, imgY + 50, 126, imgH - 96)
    ctx.fillStyle = '#594438'
    ctx.font = '24px sans-serif'
    drawClippedText(ctx, `${model.shopName} · 实景封面`, imgX + imgW / 2 - 120, imgY + imgH / 2, 260)
  }
  ctx.restore()

  // 场景角标
  if (model.sceneSummary) {
    fillRoundRect(ctx, imgX + 16, imgY + 16, 260, 42, 21, 'rgba(44, 34, 30, 0.78)')
    ctx.fillStyle = '#fffdf8'
    ctx.font = '20px sans-serif'
    drawClippedText(ctx, model.sceneSummary, imgX + 34, imgY + 44, 224)
  }

  // 4. 商品标题 + 参考价 + 面料标签
  const infoY = imgY + imgH + 46
  ctx.fillStyle = '#1c1715'
  ctx.font = 'bold 36px sans-serif'
  drawClippedText(ctx, model.title, imgX, infoY, 410)

  ctx.fillStyle = '#9e6342'
  ctx.font = 'bold 32px sans-serif'
  drawClippedText(ctx, model.priceLabel, width - 256, infoY, 200)

  ctx.fillStyle = '#78706a'
  ctx.font = '22px sans-serif'
  drawClippedText(ctx, model.categoryRoom, imgX, infoY + 38, imgW)

  // 面料标签胶囊
  let tagX = imgX
  const tagY = infoY + 56
  for (const tag of model.fabricTags || []) {
    const estW = Math.max(96, Math.min(210, tag.length * 22 + 32))
    if (tagX + estW > imgX + imgW) break
    fillRoundRect(ctx, tagX, tagY, estW, 42, 10, '#f3ece4')
    ctx.fillStyle = '#594438'
    ctx.font = 'bold 21px sans-serif'
    drawClippedText(ctx, tag, tagX + 14, tagY + 28, estW - 24)
    tagX += estW + 12
  }

  // 实时报价条（若有）或卖点描述
  const noteY = tagY + 62
  if (model.quoteBadge) {
    fillRoundRect(ctx, imgX, noteY, imgW, 56, 12, '#faf5ef')
    ctx.fillStyle = '#9e6342'
    ctx.font = 'bold 22px sans-serif'
    drawClippedText(ctx, model.quoteBadge, imgX + 18, noteY + 36, imgW - 36)
  } else if (model.description) {
    ctx.fillStyle = '#685a50'
    ctx.font = '22px sans-serif'
    drawClippedText(ctx, model.description, imgX, noteY + 32, imgW)
  }

  // 5. 底部店铺名片 + 联系方式 + 小程序码占位区
  const footY = cardY + cardH + 20
  const footH = height - footY - 30
  fillRoundRect(ctx, 32, footY, width - 64, footH, 24, '#2c221e')

  const qrSize = 156
  const qrX = width - 32 - 26 - qrSize
  const qrY = footY + Math.round((footH - qrSize) / 2)

  const qrImg = model.qrImageUrl ? await loadImage(model.qrImageUrl) : null
  if (qrImg && qrImg.width && qrImg.height) {
    ctx.save()
    roundRectPath(ctx, qrX, qrY, qrSize, qrSize, 16)
    ctx.clip()
    ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize)
    ctx.restore()
  } else {
    drawQrPlaceholder(ctx, qrX, qrY, qrSize)
  }

  const textMaxW = qrX - 60 - 24
  ctx.fillStyle = '#fffdf8'
  ctx.font = 'bold 28px sans-serif'
  drawClippedText(ctx, model.shopName, 60, footY + 56, textMaxW)

  ctx.fillStyle = '#eadfd4'
  ctx.font = '22px sans-serif'
  drawClippedText(ctx, model.contactLine, 60, footY + 100, textMaxW)

  if (model.shopAddress) {
    ctx.fillStyle = '#cbbba9'
    ctx.font = '20px sans-serif'
    drawClippedText(ctx, `门店：${model.shopAddress}`, 60, footY + 136, textMaxW)
  }

  ctx.fillStyle = '#e5b896'
  ctx.font = 'bold 21px sans-serif'
  drawClippedText(ctx, `${model.qrTitle} · ${model.qrSubtitle}`, 60, footY + footH - 36, textMaxW)

  return {
    width,
    height,
    dpr,
    hasCoverImage: !!(coverImg && coverImg.width && coverImg.height),
    hasQrImage: !!(qrImg && qrImg.width && qrImg.height)
  }
}

module.exports = {
  formatDateYMD,
  isAlbumPermissionDenied,
  buildCommercialPosterModel,
  renderCommercialPoster
}
