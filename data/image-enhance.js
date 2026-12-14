// data/image-enhance.js
// 纯本地 Canvas 2D 实景主图一键画册级优化（零联网、零费用、秒级生效）

const ENHANCE_PRESETS = Object.freeze([
  {
    id: 'original',
    label: '原图',
    desc: '保留原始实拍色彩与光影',
    brightness: 0,
    contrast: 1.0,
    warmth: 0,
    saturation: 1.0,
    sharpen: 0,
    vignette: 0
  },
  {
    id: 'bright',
    label: '自然提亮',
    desc: '提亮暗部 · 通透自然日光感',
    brightness: 15,
    contrast: 1.06,
    warmth: 4,
    saturation: 1.06,
    sharpen: 0.12,
    vignette: 0.04
  },
  {
    id: 'warm',
    label: '暖光展厅',
    desc: '暖米光晕 · 柔和展厅氛围',
    brightness: 8,
    contrast: 1.08,
    warmth: 20,
    saturation: 1.09,
    sharpen: 0.10,
    vignette: 0.12
  },
  {
    id: 'crisp',
    label: '质感清晰',
    desc: '增强布纹清晰度与立体层次',
    brightness: 4,
    contrast: 1.17,
    warmth: 3,
    saturation: 1.12,
    sharpen: 0.30,
    vignette: 0.06
  }
])

function clampByte(v) {
  return v < 0 ? 0 : (v > 255 ? 255 : Math.round(v))
}

function getEnhancePreset(presetId) {
  return ENHANCE_PRESETS.find(item => item.id === presetId) || ENHANCE_PRESETS[0]
}

/**
 * 纯像素级图片美化处理（无 wx 依赖，支持单元测试直接验证 4 档输出差异）
 * @param {Uint8ClampedArray} rgbaData
 * @param {number} width
 * @param {number} height
 * @param {string} presetId 'original' | 'bright' | 'warm' | 'crisp'
 */
function enhanceImagePixels(rgbaData, width, height, presetId = 'original') {
  const preset = getEnhancePreset(presetId)
  if (!rgbaData || !rgbaData.length || preset.id === 'original') return rgbaData

  const w = Math.max(1, Math.round(Number(width) || 1))
  const h = Math.max(1, Math.round(Number(height) || 1))
  const cx = (w - 1) * 0.5
  const cy = (h - 1) * 0.5
  const maxDistSq = Math.max(1, cx * cx + cy * cy)

  const { brightness, contrast, warmth, saturation, sharpen, vignette } = preset

  // 1) 亮度、对比度、暖色温、饱和度与柔边暗角
  for (let y = 0; y < h; y++) {
    const dy = y - cy
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4
      if (idx + 3 >= rgbaData.length) break
      if (rgbaData[idx + 3] < 4) continue

      let r = rgbaData[idx]
      let g = rgbaData[idx + 1]
      let b = rgbaData[idx + 2]

      // 对比度 + 亮度
      r = (r - 128) * contrast + 128 + brightness
      g = (g - 128) * contrast + 128 + brightness
      b = (b - 128) * contrast + 128 + brightness

      // 暖色温（红微增、绿微润、蓝微收）
      if (warmth !== 0) {
        r += warmth * 0.95
        g += warmth * 0.25
        b -= warmth * 0.65
      }

      // 饱和度
      if (saturation !== 1) {
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
        r = lum + (r - lum) * saturation
        g = lum + (g - lum) * saturation
        b = lum + (b - lum) * saturation
      }

      // 轻度柔边暗角（突出画册中心主体）
      if (vignette > 0 && w > 2 && h > 2) {
        const dx = x - cx
        const distRatio = (dx * dx + dy * dy) / maxDistSq
        const falloff = Math.max(0, distRatio - 0.35) / 0.65
        const factor = 1 - vignette * falloff * falloff
        r *= factor
        g *= factor
        b *= factor
      }

      rgbaData[idx] = clampByte(r)
      rgbaData[idx + 1] = clampByte(g)
      rgbaData[idx + 2] = clampByte(b)
    }
  }

  // 2) 轻度 3x3 Unsharp Mask 锐化（提升面料经纬清晰度）
  if (sharpen > 0 && w >= 3 && h >= 3) {
    const src = new Uint8ClampedArray(rgbaData)
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = (y * w + x) * 4
        if (idx + 3 >= src.length || src[idx + 3] < 4) continue
        const up = idx - w * 4
        const dn = idx + w * 4
        const lt = idx - 4
        const rt = idx + 4
        for (let c = 0; c < 3; c++) {
          const center = src[idx + c]
          const blur = (src[up + c] + src[dn + c] + src[lt + c] + src[rt + c] + center * 2) / 6
          rgbaData[idx + c] = clampByte(center + (center - blur) * sharpen * 2.4)
        }
      }
    }
  }

  return rgbaData
}

function loadCanvasImage(canvas, src) {
  return new Promise((resolve, reject) => {
    if (!canvas || typeof canvas.createImage !== 'function' || !src) {
      reject(new Error('CANVAS_IMAGE_UNAVAILABLE'))
      return
    }
    const img = canvas.createImage()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('IMAGE_LOAD_FAILED'))
    img.src = src
  })
}

/**
 * 将图片按指定美化档位绘制到 Canvas 2D
 */
function renderEnhancedToCanvas(canvas, ctx, imgSource, imgW, imgH, presetId = 'original', maxSize = 960) {
  if (!canvas || !ctx || !imgSource) throw new Error('ENHANCE_CANVAS_INVALID')
  const preset = getEnhancePreset(presetId)
  const iw = Math.max(1, Number(imgW) || 720)
  const ih = Math.max(1, Number(imgH) || 540)
  const scale = Math.min(1, maxSize / Math.max(iw, ih))
  const cw = Math.max(1, Math.round(iw * scale))
  const ch = Math.max(1, Math.round(ih * scale))

  canvas.width = cw
  canvas.height = ch
  if (typeof ctx.setTransform === 'function') ctx.setTransform(1, 0, 0, 1, 0, 0)
  try {
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
  } catch (_) {}

  ctx.clearRect(0, 0, cw, ch)
  ctx.drawImage(imgSource, 0, 0, iw, ih, 0, 0, cw, ch)

  if (preset.id === 'original') {
    return { width: cw, height: ch, preset }
  }

  // 优先像素级精准处理；精简 mock 环境无 getImageData 时优雅走 Canvas 2D 渐变滤镜兜底
  if (typeof ctx.getImageData === 'function' && typeof ctx.putImageData === 'function') {
    try {
      const imgData = ctx.getImageData(0, 0, cw, ch)
      if (imgData && imgData.data) {
        enhanceImagePixels(imgData.data, cw, ch, preset.id)
        ctx.putImageData(imgData, 0, 0)
        return { width: cw, height: ch, preset }
      }
    } catch (_) { /* 降级走下方叠加层 */ }
  }

  ctx.save()
  if (preset.id === 'bright') {
    ctx.fillStyle = 'rgba(255, 253, 246, 0.14)'
    ctx.fillRect(0, 0, cw, ch)
  } else if (preset.id === 'warm') {
    ctx.fillStyle = 'rgba(255, 214, 156, 0.18)'
    ctx.fillRect(0, 0, cw, ch)
  } else if (preset.id === 'crisp') {
    ctx.fillStyle = 'rgba(255, 250, 242, 0.08)'
    ctx.fillRect(0, 0, cw, ch)
  }
  if (preset.vignette > 0 && typeof ctx.createRadialGradient === 'function') {
    const vig = ctx.createRadialGradient(cw * 0.5, ch * 0.5, Math.min(cw, ch) * 0.28, cw * 0.5, ch * 0.5, Math.max(cw, ch) * 0.72)
    vig.addColorStop(0, 'rgba(24, 18, 12, 0)')
    vig.addColorStop(1, `rgba(24, 18, 12, ${(preset.vignette * 1.4).toFixed(3)})`)
    ctx.fillStyle = vig
    ctx.fillRect(0, 0, cw, ch)
  }
  ctx.restore()
  return { width: cw, height: ch, preset }
}

/**
 * 本地 Canvas 2D 渲染并导出优化后的实景主图临时文件
 */
async function exportEnhancedImage({ canvas, ctx, imagePath, presetId = 'original', maxSize = 960, quality = 0.92 } = {}) {
  const preset = getEnhancePreset(presetId)
  if (!imagePath) throw new Error('IMAGE_PATH_REQUIRED')
  if (preset.id === 'original') {
    return { tempFilePath: imagePath, preset, width: 0, height: 0, unchanged: true }
  }
  const img = await loadCanvasImage(canvas, imagePath)
  const { width, height } = renderEnhancedToCanvas(canvas, ctx, img, img.width || 720, img.height || 540, preset.id, maxSize)
  if (typeof wx === 'undefined' || !wx || typeof wx.canvasToTempFilePath !== 'function') {
    throw new Error('CANVAS_EXPORT_UNAVAILABLE')
  }
  const tempFilePath = await new Promise((resolve, reject) => {
    wx.canvasToTempFilePath({
      canvas,
      width,
      height,
      destWidth: width,
      destHeight: height,
      fileType: 'jpg',
      quality,
      success: res => resolve(res && res.tempFilePath),
      fail: reject
    })
  })
  return { tempFilePath, preset, width, height, unchanged: false }
}

module.exports = {
  ENHANCE_PRESETS,
  getEnhancePreset,
  enhanceImagePixels,
  renderEnhancedToCanvas,
  exportEnhancedImage
}
