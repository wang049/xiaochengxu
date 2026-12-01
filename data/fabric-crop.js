// data/fabric-crop.js
// 自动/框选裁出纯布料区（过滤背景墙面、地板与货架等杂物）

const MIN_CROP_SIZE = 0.15

const DEFAULT_AUTO_CROP = Object.freeze({
  x: 0.22,
  y: 0.16,
  w: 0.56,
  h: 0.66
})

const FULL_CROP = Object.freeze({
  x: 0,
  y: 0,
  w: 1,
  h: 1
})

const CROP_PRESETS = [
  { key: 'auto', label: '智能纯布料', rect: DEFAULT_AUTO_CROP },
  { key: 'center', label: '中央主帘', rect: { x: 0.20, y: 0.14, w: 0.60, h: 0.70 } },
  { key: 'left', label: '左侧布帘', rect: { x: 0.08, y: 0.16, w: 0.44, h: 0.66 } },
  { key: 'right', label: '右侧布帘', rect: { x: 0.48, y: 0.16, w: 0.44, h: 0.66 } },
  { key: 'full', label: '整图不裁', rect: FULL_CROP }
]

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v))
}

function round4(n) {
  return Number(Number(n).toFixed(4))
}

function normalizeCropRect(rect) {
  if (!rect || typeof rect !== 'object') {
    return { ...FULL_CROP }
  }
  const rawW = Number(rect.w)
  const rawH = Number(rect.h)
  const rawX = Number(rect.x)
  const rawY = Number(rect.y)
  if (!Number.isFinite(rawW) || !Number.isFinite(rawH) || !Number.isFinite(rawX) || !Number.isFinite(rawY)) {
    return { ...FULL_CROP }
  }
  const w = clamp(rawW, MIN_CROP_SIZE, 1)
  const h = clamp(rawH, MIN_CROP_SIZE, 1)
  const x = clamp(rawX, 0, 1 - w)
  const y = clamp(rawY, 0, 1 - h)
  return { x: round4(x), y: round4(y), w: round4(w), h: round4(h) }
}

function isFullCrop(rect) {
  const c = normalizeCropRect(rect)
  return c.x <= 0.005 && c.y <= 0.005 && c.w >= 0.99 && c.h >= 0.99
}

function cropRectToPixels(rect, imgWidth, imgHeight) {
  const c = normalizeCropRect(rect)
  const w = Math.max(1, Math.round(imgWidth || 0))
  const h = Math.max(1, Math.round(imgHeight || 0))
  const sx = clamp(Math.floor(c.x * w), 0, Math.max(0, w - 1))
  const sy = clamp(Math.floor(c.y * h), 0, Math.max(0, h - 1))
  const sw = clamp(Math.round(c.w * w), 1, w - sx)
  const sh = clamp(Math.round(c.h * h), 1, h - sy)
  return { sx, sy, sw, sh }
}

/**
 * 基于像素采样自动识别画面中的纯窗帘布料区域，尽量剔除四周白墙、地板与货架。
 * 纯函数实现，可在小程序离屏 Canvas 或 Node 单测中直接运行。
 * @param {Uint8ClampedArray|Uint8Array|Array<number>} rgba RGBA 像素数组
 * @param {number} width 采样宽
 * @param {number} height 采样高
 * @returns {{ x: number, y: number, w: number, h: number, method: string }}
 */
function detectFabricCrop(rgba, width, height) {
  if (!rgba || !width || !height || width < 8 || height < 8 || rgba.length < width * height * 4) {
    return { ...DEFAULT_AUTO_CROP, method: 'default_safe' }
  }

  // 1. 统计外围边框（四周 8%）的背景颜色均值，常见为白墙/浅灰墙/木地板
  const bx = Math.max(1, Math.floor(width * 0.08))
  const by = Math.max(1, Math.floor(height * 0.08))
  let bgR = 0
  let bgG = 0
  let bgB = 0
  let bgCount = 0

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x >= bx && x < width - bx && y >= by && y < height - by) continue
      const idx = (y * width + x) * 4
      bgR += rgba[idx]
      bgG += rgba[idx + 1]
      bgB += rgba[idx + 2]
      bgCount++
    }
  }
  if (!bgCount) return { ...DEFAULT_AUTO_CROP, method: 'default_safe' }
  bgR /= bgCount
  bgG /= bgCount
  bgB /= bgCount

  // 2. 粗网格（16x16）计算每个网格与背景色差 + 中心先验
  const cols = Math.min(16, width)
  const rows = Math.min(16, height)
  const cellScores = new Float32Array(cols * rows)
  let maxScore = 0

  for (let gy = 0; gy < rows; gy++) {
    const y0 = Math.floor((gy * height) / rows)
    const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * height) / rows))
    for (let gx = 0; gx < cols; gx++) {
      const x0 = Math.floor((gx * width) / cols)
      const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * width) / cols))
      let rSum = 0
      let gSum = 0
      let bSum = 0
      let n = 0
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const idx = (y * width + x) * 4
          rSum += rgba[idx]
          gSum += rgba[idx + 1]
          bSum += rgba[idx + 2]
          n++
        }
      }
      const r = rSum / n
      const g = gSum / n
      const b = bSum / n
      const dist = Math.hypot(r - bgR, g - bgG, b - bgB)
      // 柔和中心先验，避免角落货架干扰
      const cx = (gx + 0.5) / cols - 0.5
      const cy = (gy + 0.5) / rows - 0.5
      const centerWeight = 1 - 0.35 * Math.hypot(cx, cy)
      const score = dist * centerWeight
      cellScores[gy * cols + gx] = score
      if (score > maxScore) maxScore = score
    }
  }

  // 若整张图色彩几乎均匀（例如本来就是纯布料近照），不做激进裁切
  if (maxScore < 18) {
    return { x: 0.06, y: 0.06, w: 0.88, h: 0.88, method: 'uniform_swatch' }
  }

  // 3. 寻找显著高于背景的前景布料包围盒
  const threshold = Math.max(18, maxScore * 0.42)
  let minGx = cols
  let maxGx = -1
  let minGy = rows
  let maxGy = -1
  let hitCount = 0

  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      if (cellScores[gy * cols + gx] >= threshold) {
        if (gx < minGx) minGx = gx
        if (gx > maxGx) maxGx = gx
        if (gy < minGy) minGy = gy
        if (gy > maxGy) maxGy = gy
        hitCount++
      }
    }
  }

  if (hitCount < 4 || maxGx < minGx || maxGy < minGy) {
    return { ...DEFAULT_AUTO_CROP, method: 'default_safe' }
  }

  // 4. 向内微收 4% 边距，确保切掉窗帘边缘可能残留的墙线/边缝
  const rawX = minGx / cols
  const rawY = minGy / rows
  const rawW = (maxGx + 1 - minGx) / cols
  const rawH = (maxGy + 1 - minGy) / rows
  const insetX = rawW > 0.32 ? rawW * 0.06 : 0
  const insetY = rawH > 0.32 ? rawH * 0.06 : 0

  const normalized = normalizeCropRect({
    x: rawX + insetX,
    y: rawY + insetY,
    w: rawW - insetX * 2,
    h: rawH - insetY * 2
  })

  return { ...normalized, method: 'auto_pixel' }
}

/**
 * 尝试在小程序运行时通过离屏 Canvas 采样像素并自动检测纯布料区；
 * 不可用时平滑回退到默认安全居中布料框。
 */
function autoDetectCropFromImage(imagePath) {
  return new Promise(resolve => {
    if (!imagePath || typeof wx === 'undefined' || typeof wx.createOffscreenCanvas !== 'function') {
      resolve({ ...DEFAULT_AUTO_CROP, method: 'default_safe' })
      return
    }
    try {
      const sampleW = 64
      const sampleH = 64
      const canvas = wx.createOffscreenCanvas({ type: '2d', width: sampleW, height: sampleH })
      const ctx = canvas && canvas.getContext && canvas.getContext('2d')
      const img = canvas && canvas.createImage && canvas.createImage()
      if (!ctx || !img) {
        resolve({ ...DEFAULT_AUTO_CROP, method: 'default_safe' })
        return
      }
      img.onload = () => {
        try {
          ctx.clearRect(0, 0, sampleW, sampleH)
          ctx.drawImage(img, 0, 0, sampleW, sampleH)
          const imageData = ctx.getImageData(0, 0, sampleW, sampleH)
          resolve(detectFabricCrop(imageData && imageData.data, sampleW, sampleH))
        } catch (_) {
          resolve({ ...DEFAULT_AUTO_CROP, method: 'default_safe' })
        }
      }
      img.onerror = () => resolve({ ...DEFAULT_AUTO_CROP, method: 'default_safe' })
      img.src = imagePath
    } catch (_) {
      resolve({ ...DEFAULT_AUTO_CROP, method: 'default_safe' })
    }
  })
}

module.exports = {
  MIN_CROP_SIZE,
  DEFAULT_AUTO_CROP,
  FULL_CROP,
  CROP_PRESETS,
  normalizeCropRect,
  isFullCrop,
  cropRectToPixels,
  detectFabricCrop,
  autoDetectCropFromImage
}
