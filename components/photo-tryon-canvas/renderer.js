// components/photo-tryon-canvas/renderer.js
const { computeCurtainStrips, computeCustomWindowBounds, computeShadingAtmosphere } = require('./geometry.js')
const { cropRectToPixels } = require('../../data/fabric-crop.js')
const { windowScenes, lightingModes } = require('../../data/curtains.js')

const DIRTY_BG = 1 << 0
const DIRTY_SCENE = 1 << 1
const DIRTY_ALL = DIRTY_BG | DIRTY_SCENE

function rgba(rgb, alpha) {
  const a = Math.max(0, Math.min(1, Number(alpha) || 0))
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a.toFixed(3)})`
}

function parseHexColor(hex) {
  const clean = String(hex || '').trim().replace(/^#/, '')
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16)
    }
  }
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16)
    }
  }
  return { r: 107, g: 80, b: 64 }
}

function rgbToHsl(r, g, b) {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) * 0.5
  if (max === min) return { h: 0, s: 0, l }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6
  else if (max === gn) h = ((bn - rn) / d + 2) / 6
  else h = ((rn - gn) / d + 4) / 6
  return { h, s, l }
}

function hslToRgb(h, s, l) {
  if (s <= 0.0001) {
    const v = Math.round(Math.max(0, Math.min(1, l)) * 255)
    return { r: v, g: v, b: v }
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const hue2rgb = t => {
    let tt = t
    if (tt < 0) tt += 1
    if (tt > 1) tt -= 1
    if (tt < 1 / 6) return p + (q - p) * 6 * tt
    if (tt < 1 / 2) return q
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6
    return p
  }
  return {
    r: Math.round(Math.max(0, Math.min(1, hue2rgb(h + 1 / 3))) * 255),
    g: Math.round(Math.max(0, Math.min(1, hue2rgb(h))) * 255),
    b: Math.round(Math.max(0, Math.min(1, hue2rgb(h - 1 / 3))) * 255)
  }
}

/**
 * 像素级保纹真染色算法（Luminance-Preserving HSL + Multiply 复合通道）
 * 保留原布料经纬编织肌理与明暗起伏，避免发灰糊纹，换深浅色肉眼立竿见影。
 */
function tintTexturePixels(rgbaData, targetHex, strength = 1) {
  if (!rgbaData || !rgbaData.length) return rgbaData
  const blend = Math.max(0, Math.min(1, Number(strength)))
  if (blend <= 0) return rgbaData

  const target = parseHexColor(targetHex)
  const targetHsl = rgbToHsl(target.r, target.g, target.b)
  const len = rgbaData.length

  // 第一遍：统计有效像素的平均亮度，锚定原布明度基准
  let lumSum = 0
  let count = 0
  for (let i = 0; i < len; i += 4) {
    if (rgbaData[i + 3] < 8) continue
    lumSum += (0.2126 * rgbaData[i] + 0.7152 * rgbaData[i + 1] + 0.0722 * rgbaData[i + 2]) / 255
    count++
  }
  const avgLum = count > 0 ? Math.max(0.12, Math.min(0.88, lumSum / count)) : 0.5
  const lumSpan = 0.68 + 0.32 * (1 - Math.abs(2 * targetHsl.l - 1))

  // 第二遍：提取纯织物起伏 detail，映射到目标色 HSL 并叠加 Multiply 织纹增强
  for (let i = 0; i < len; i += 4) {
    if (rgbaData[i + 3] < 8) continue
    const r = rgbaData[i]
    const g = rgbaData[i + 1]
    const b = rgbaData[i + 2]
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
    const detail = (lum - avgLum) * 1.18
    const outL = Math.max(0.03, Math.min(0.97, targetHsl.l + detail * lumSpan))
    // 极亮/极暗微幅收饱和度，贴近真实织物受光观感
    const satGuard = 1 - Math.max(0, Math.abs(outL - 0.5) - 0.34) * 0.65
    const outS = Math.max(0, Math.min(1, targetHsl.s * satGuard))
    const dyed = hslToRgb(targetHsl.h, outS, outL)

    // 22% 归一化 Multiply 织纹复合，强化布纹立体质感
    const relMul = Math.max(0.45, Math.min(1.45, lum / avgLum))
    const mr = Math.min(255, target.r * relMul)
    const mg = Math.min(255, target.g * relMul)
    const mb = Math.min(255, target.b * relMul)

    const fr = dyed.r * 0.78 + mr * 0.22
    const fg = dyed.g * 0.78 + mg * 0.22
    const fb = dyed.b * 0.78 + mb * 0.22

    rgbaData[i] = Math.round(r + (fr - r) * blend)
    rgbaData[i + 1] = Math.round(g + (fg - g) * blend)
    rgbaData[i + 2] = Math.round(b + (fb - b) * blend)
  }
  return rgbaData
}

function hexToRgba(hex, alpha = 1) {
  const a = Math.max(0, Math.min(1, Number(alpha) || 0))
  const { r, g, b } = parseHexColor(hex)
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`
}

class TryonRenderer {
  constructor(canvas, ctx) {
    this.canvas = canvas
    this.ctx = ctx
    this.width = 0
    this.height = 0
    this.dpr = 2
    this.bgCanvas = null
    this.bgCtx = null
    this.patterns = new Map()
    this.tintedCache = new Map()
    this._applyHighQualitySmoothing(ctx)
  }

  _applyHighQualitySmoothing(ctx) {
    if (!ctx) return
    try {
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
    } catch (_) { /* 兼容精简环境 */ }
  }

  resize(width, height, dpr) {
    this.width = width
    this.height = height
    this.dpr = dpr
    this.canvas.width = Math.max(1, Math.round(width * dpr))
    this.canvas.height = Math.max(1, Math.round(height * dpr))
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this._applyHighQualitySmoothing(this.ctx)
    this._initBgCache()
  }

  _initBgCache() {
    if (typeof wx !== 'undefined' && typeof wx.createOffscreenCanvas === 'function') {
      try {
        const w = Math.max(1, Math.round(this.width * this.dpr))
        const h = Math.max(1, Math.round(this.height * this.dpr))
        this.bgCanvas = wx.createOffscreenCanvas({ type: '2d', width: w, height: h })
        this.bgCtx = this.bgCanvas.getContext('2d')
        if (this.bgCtx) {
          this.bgCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
          this._applyHighQualitySmoothing(this.bgCtx)
        }
        return
      } catch (_) { /* 不支持则回退主画布直绘 */ }
    }
    this.bgCanvas = null
    this.bgCtx = null
  }

  _getTintedFabricSource(tex, crop, targetHex, strength = 1) {
    if (!tex || !tex.source || !targetHex || strength <= 0) return null
    const safeStrength = Math.max(0, Math.min(1, Number(strength) || 0))
    if (safeStrength <= 0) return null
    const texKey = tex.src || tex.id || `${tex.width}x${tex.height}`
    const cropKey = `${Math.round(crop.sx)},${Math.round(crop.sy)},${Math.round(crop.sw)},${Math.round(crop.sh)}`
    const cacheKey = `${texKey}|${cropKey}|${String(targetHex).toLowerCase()}|${safeStrength.toFixed(2)}`
    if (this.tintedCache.has(cacheKey)) {
      const hit = this.tintedCache.get(cacheKey)
      this.tintedCache.delete(cacheKey)
      this.tintedCache.set(cacheKey, hit)
      return hit
    }
    if (typeof wx === 'undefined' || typeof wx.createOffscreenCanvas !== 'function') return null
    try {
      const maxDim = 320
      const aspect = Math.max(1, crop.sw) / Math.max(1, crop.sh)
      const cw = aspect >= 1 ? Math.min(maxDim, Math.max(48, Math.round(crop.sw))) : Math.max(48, Math.round(Math.min(maxDim, crop.sh) * aspect))
      const ch = aspect >= 1 ? Math.max(48, Math.round(cw / aspect)) : Math.min(maxDim, Math.max(48, Math.round(crop.sh)))
      const off = wx.createOffscreenCanvas({ type: '2d', width: cw, height: ch })
      const octx = off && typeof off.getContext === 'function' ? off.getContext('2d') : null
      if (!octx || typeof octx.getImageData !== 'function' || typeof octx.putImageData !== 'function') return null
      this._applyHighQualitySmoothing(octx)
      octx.clearRect(0, 0, cw, ch)
      octx.drawImage(tex.source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, cw, ch)
      const imgData = octx.getImageData(0, 0, cw, ch)
      if (!imgData || !imgData.data) return null
      tintTexturePixels(imgData.data, targetHex, safeStrength)
      octx.putImageData(imgData, 0, 0)
      const entry = { source: off, width: cw, height: ch, isCropped: true }
      this.tintedCache.set(cacheKey, entry)
      if (this.tintedCache.size > 10) {
        const oldestKey = this.tintedCache.keys().next().value
        const oldest = this.tintedCache.get(oldestKey)
        if (oldest && oldest.source) {
          oldest.source.width = 0
          oldest.source.height = 0
        }
        this.tintedCache.delete(oldestKey)
      }
      return entry
    } catch (_) {
      return null
    }
  }

  _resolveWindowScene(state) {
    const base = (state && state.windowScene && state.windowScene.windowRect)
      ? state.windowScene
      : windowScenes[0]
    if (state && state.windowScene && state.windowScene.windowRect) {
      return base
    }
    const room = state && state.room
    if (room && (room.wall || room.floor)) {
      return {
        ...base,
        wall: room.wall || base.wall,
        floor: room.floor || base.floor
      }
    }
    return base
  }

  _resolveLighting(state) {
    return (state && state.lighting && Array.isArray(state.lighting.skyStops))
      ? state.lighting
      : lightingModes[0]
  }

  _resolveCurtainBounds(state, ws) {
    if (ws && ws.isCustomPhoto && state && state.customWindowRect) {
      return computeCustomWindowBounds(state.customWindowRect)
    }
    const rect = (ws && ws.windowRect) || { x: 0.21, y: 0.13, w: 0.58, h: 0.67 }
    return {
      leftRatio: 0.16,
      rightRatio: 0.84,
      topRatio: (ws && ws.curtainTop) || 0.10,
      bottomRatio: (ws && ws.curtainBottom) || 0.85,
      sheerTop: (ws && ws.sheerTop) || 0.11,
      sheerBottom: (ws && ws.sheerBottom) || 0.82,
      trackY: (ws && ws.trackY) || 0.09,
      trackX: 0.14,
      trackW: 0.72,
      windowRect: rect
    }
  }

  _drawCoverPhoto(ctx, photoEntry, w, h) {
    const iw = Math.max(1, photoEntry.width || w)
    const ih = Math.max(1, photoEntry.height || h)
    const imgRatio = iw / ih
    const canvasRatio = w / h
    let sx = 0
    let sy = 0
    let sw = iw
    let sh = ih
    if (imgRatio > canvasRatio) {
      sw = ih * canvasRatio
      sx = (iw - sw) / 2
    } else {
      sh = iw / canvasRatio
      sy = (ih - sh) / 2
    }
    ctx.drawImage(photoEntry.source, sx, sy, sw, sh, 0, 0, w, h)
  }

  render(state, dirtyFlags = DIRTY_ALL) {
    const { ctx, width: w, height: h } = this
    if (!ctx || w <= 0 || h <= 0) return

    ctx.save()
    this._applyHighQualitySmoothing(ctx)
    ctx.clearRect(0, 0, w, h)

    // Layer 1~4: 静态房间 + 多窗型结构 + 光照氛围（命中离屏缓存直接贴图）
    if (this.bgCanvas && this.bgCtx) {
      if (dirtyFlags & DIRTY_BG) {
        this.bgCtx.clearRect(0, 0, w, h)
        this._drawRoomAndWindow(this.bgCtx, state)
      }
      ctx.drawImage(this.bgCanvas, 0, 0, w, h)
    } else {
      this._drawRoomAndWindow(ctx, state)
    }

    // Layer 4.5: 遮光率实时联动室内暗度与窗洞漏光层次
    this._drawShadingAtmosphere(ctx, state)

    // Layer 5: 内层窗纱（支持店内真实纱帘跨款纹理叠入 + 逆光柔光漫射）
    if (state.sheer && !state.isRoller) {
      this._drawSheer(ctx, state)
    }

    // Layer 5.5 & 6: 卷帘上下升降形态 OR 左右对开布帘垂坠形态
    if (state.isRoller) {
      if (state.fabric) {
        this._drawRollerBlind(ctx, state)
      }
    } else {
      if (state.fabric && (state.left > 0 || state.right > 0)) {
        this._drawCastShadows(ctx, state)
      }
      if (state.fabric) {
        if (state.left > 0) this._drawCurtainPanel(ctx, state, 'left', state.left)
        if (state.right > 0) this._drawCurtainPanel(ctx, state, 'right', state.right)
      }
    }

    // Layer 7: 挂法顶部结构可视化（暗轨韩褶窗帘盒 / 罗马杆与金属环 / 电动卷帘罩盒）
    this._drawTopHardware(ctx, state)

    ctx.restore()
  }

  _drawRoomAndWindow(ctx, state) {
    const { width: w, height: h } = this
    const ws = this._resolveWindowScene(state)
    const lighting = this._resolveLighting(state)
    const bounds = this._resolveCurtainBounds(state, ws)
    const angle = state.currentAngle || 0
    const shiftX = angle * -0.45

    // 真实摄影级室内实景底图（覆盖自家窗户照片与内置客厅/卧室/商务空窗摄影底图）
    if (state && state.bgPhotoEntry && state.bgPhotoEntry.source) {
      this._drawCoverPhoto(ctx, state.bgPhotoEntry, w, h)
      if (lighting.ambientWash) {
        ctx.fillStyle = lighting.ambientWash
        ctx.fillRect(0, 0, w, h)
      }
      if (lighting.id === 'night') {
        ctx.fillStyle = 'rgba(18, 20, 30, 0.24)'
        ctx.fillRect(0, 0, w, h)
        if (lighting.lampGlow > 0) {
          const lamp = ctx.createRadialGradient(w * 0.5, h * 0.04, 2, w * 0.5, h * 0.12, w * 0.62)
          lamp.addColorStop(0, `rgba(255, 224, 166, ${(lighting.lampGlow * 0.52).toFixed(3)})`)
          lamp.addColorStop(1, 'rgba(255, 198, 120, 0)')
          ctx.fillStyle = lamp
          ctx.fillRect(0, 0, w, h * 0.72)
        }
      }
      return
    }

    // 1. 墙面底色 + 侧墙微透视纵深 + 顶角线
    ctx.fillStyle = ws.wall || '#ebe0d0'
    ctx.fillRect(0, 0, w, h)

    const sideGradL = ctx.createLinearGradient(0, 0, w * 0.14, 0)
    sideGradL.addColorStop(0, 'rgba(72, 54, 40, 0.14)')
    sideGradL.addColorStop(1, 'rgba(72, 54, 40, 0)')
    ctx.fillStyle = sideGradL
    ctx.fillRect(0, 0, w * 0.14, h)

    const sideGradR = ctx.createLinearGradient(w, 0, w * 0.86, 0)
    sideGradR.addColorStop(0, 'rgba(72, 54, 40, 0.14)')
    sideGradR.addColorStop(1, 'rgba(72, 54, 40, 0)')
    ctx.fillStyle = sideGradR
    ctx.fillRect(w * 0.86, 0, w * 0.14, h)

    // 顶部天花微影与顶角线
    const ceilH = h * 0.055
    const ceilGrad = ctx.createLinearGradient(0, 0, 0, ceilH)
    ceilGrad.addColorStop(0, 'rgba(54, 40, 30, 0.14)')
    ceilGrad.addColorStop(1, 'rgba(54, 40, 30, 0)')
    ctx.fillStyle = ceilGrad
    ctx.fillRect(0, 0, w, ceilH)

    // 室内环境径向主光 + 斜向暗角 + 色温氛围
    const rad = ctx.createRadialGradient(w * 0.56, h * 0.42, 0, w * 0.56, h * 0.42, w * 0.72)
    rad.addColorStop(0, lighting.windowGlow)
    rad.addColorStop(1, 'rgba(255, 253, 243, 0)')
    ctx.fillStyle = rad
    ctx.fillRect(0, 0, w, h)

    const wallShade = ctx.createLinearGradient(0, 0, w * 0.68, h * 0.58)
    wallShade.addColorStop(0, lighting.wallShade)
    wallShade.addColorStop(1, 'rgba(40, 30, 24, 0)')
    ctx.fillStyle = wallShade
    ctx.fillRect(0, 0, w, h)

    // 夜间开灯：顶部吸顶灯暖黄光晕
    if (lighting.lampGlow > 0) {
      const lamp = ctx.createRadialGradient(w * 0.5, h * 0.04, 2, w * 0.5, h * 0.12, w * 0.62)
      lamp.addColorStop(0, `rgba(255, 224, 166, ${(lighting.lampGlow * 0.62).toFixed(3)})`)
      lamp.addColorStop(0.45, `rgba(255, 204, 132, ${(lighting.lampGlow * 0.24).toFixed(3)})`)
      lamp.addColorStop(1, 'rgba(255, 198, 120, 0)')
      ctx.fillStyle = lamp
      ctx.fillRect(0, 0, w, h * 0.78)
    }

    // 2. 地板与踢脚线（随窗型 floorY 自适应）
    const floorY = h * (ws.floorY || 0.80)
    const floorH = Math.max(1, h - floorY)
    const floorBase = ctx.createLinearGradient(0, floorY, 0, h)
    floorBase.addColorStop(0, ws.floor || '#c8ab8a')
    floorBase.addColorStop(1, ws.floorAccent || ws.floor || '#b2916e')
    ctx.fillStyle = floorBase
    ctx.fillRect(0, floorY, w, floorH)

    // 地板近墙接触阴影与柔和木板横纹
    const floorGrad = ctx.createLinearGradient(0, floorY, 0, floorY + floorH * 0.65)
    floorGrad.addColorStop(0, lighting.id === 'night' ? 'rgba(26, 20, 18, 0.46)' : 'rgba(57, 44, 35, 0.30)')
    floorGrad.addColorStop(1, 'rgba(57, 44, 35, 0)')
    ctx.fillStyle = floorGrad
    ctx.fillRect(0, floorY, w, floorH)

    ctx.fillStyle = 'rgba(72, 54, 40, 0.09)'
    ctx.fillRect(0, floorY + floorH * 0.36, w, 1)
    ctx.fillRect(0, floorY + floorH * 0.72, w, 1)

    // 踢脚线
    const baseboardH = Math.max(3, h * 0.024)
    ctx.fillStyle = lighting.id === 'night' ? '#b8aa9c' : '#f3ece2'
    ctx.fillRect(0, floorY - baseboardH, w, baseboardH)
    ctx.fillStyle = 'rgba(70, 52, 40, 0.16)'
    ctx.fillRect(0, floorY - baseboardH, w, 1)

    // 3. 窗洞、天空、窗框与中梃（随窗型自适应）
    const rect = ws.windowRect || { x: 0.21, y: 0.13, w: 0.58, h: 0.67 }
    const wx = w * rect.x + shiftX
    const wy = h * rect.y
    const ww = w * rect.w
    const wh = h * rect.h

    // 飘窗外扩窗套纵深
    if (ws.isBay) {
      const bayPadX = Math.max(8, w * 0.032)
      const bayTop = wy - Math.max(4, h * 0.015)
      const bayH = (h * (ws.sillBottomY || 0.71)) - bayTop
      ctx.fillStyle = ws.wallAccent || '#dacad0'
      ctx.fillRect(wx - bayPadX, bayTop, ww + bayPadX * 2, bayH)
      const recess = ctx.createLinearGradient(wx - bayPadX, bayTop, wx - bayPadX, bayTop + h * 0.08)
      recess.addColorStop(0, 'rgba(48, 36, 30, 0.22)')
      recess.addColorStop(1, 'rgba(48, 36, 30, 0)')
      ctx.fillStyle = recess
      ctx.fillRect(wx - bayPadX, bayTop, ww + bayPadX * 2, h * 0.08)
    }

    ctx.save()
    ctx.shadowColor = lighting.id === 'night' ? 'rgba(14, 18, 28, 0.45)' : 'rgba(75, 57, 46, 0.24)'
    ctx.shadowBlur = 8
    ctx.shadowOffsetY = 2
    const sky = ctx.createLinearGradient(wx, wy, wx + ww * 0.35, wy + wh)
    sky.addColorStop(0, lighting.skyStops[0])
    sky.addColorStop(0.58, lighting.skyStops[1])
    sky.addColorStop(1, lighting.skyStops[2])
    ctx.fillStyle = sky
    ctx.fillRect(wx, wy, ww, wh)
    ctx.restore()

    // 玻璃柔和斜向高光 / 夜间远景微光点缀
    if (lighting.id === 'night') {
      ctx.fillStyle = 'rgba(255, 232, 182, 0.38)'
      ctx.fillRect(wx + ww * 0.18, wy + wh * 0.68, 3, 2)
      ctx.fillRect(wx + ww * 0.23, wy + wh * 0.64, 2, 2)
      ctx.fillRect(wx + ww * 0.71, wy + wh * 0.72, 3, 2)
      ctx.fillRect(wx + ww * 0.78, wy + wh * 0.66, 2, 2)
      ctx.fillStyle = 'rgba(216, 232, 255, 0.42)'
      ctx.fillRect(wx + ww * 0.30, wy + wh * 0.20, 2, 2)
      ctx.fillRect(wx + ww * 0.64, wy + wh * 0.16, 2, 2)
    } else {
      const glassSheen = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh * 0.8)
      glassSheen.addColorStop(0, 'rgba(255, 255, 255, 0.20)')
      glassSheen.addColorStop(0.45, 'rgba(255, 255, 255, 0.03)')
      glassSheen.addColorStop(1, 'rgba(255, 255, 255, 0.12)')
      ctx.fillStyle = glassSheen
      ctx.fillRect(wx, wy, ww, wh)
    }

    // 窗棂中梃与外窗框
    const mullions = Array.isArray(ws.mullionRatios) && ws.mullionRatios.length ? ws.mullionRatios : [0.5]
    ctx.fillStyle = lighting.id === 'night' ? '#c8bfb5' : (ws.mullionColor || '#efe6d8')
    for (let i = 0; i < mullions.length; i++) {
      ctx.fillRect(wx + ww * mullions[i] - 1.75, wy, 3.5, wh)
    }
    ctx.strokeStyle = lighting.id === 'night' ? '#cfc6bc' : (ws.frameColor || '#f7f1e8')
    ctx.lineWidth = 4.5
    ctx.strokeRect(wx + 2.25, wy + 2.25, ww - 4.5, wh - 4.5)

    // 飘窗台面 / 书房平窗窗台
    if (ws.hasSill) {
      const sillTopY = h * (ws.sillTopY || (rect.y + rect.h))
      const sillBotY = h * (ws.sillBottomY || (rect.y + rect.h + 0.045))
      const sillPad = ws.isBay ? Math.max(10, w * 0.038) : Math.max(6, w * 0.022)
      const sillX = wx - sillPad
      const sillW = ww + sillPad * 2
      const sillH = Math.max(6, sillBotY - sillTopY)
      const lipH = Math.max(4, sillH * (ws.isBay ? 0.30 : 0.45))

      // 窗台顶面受光
      const sillTopGrad = ctx.createLinearGradient(0, sillTopY, 0, sillTopY + sillH - lipH)
      sillTopGrad.addColorStop(0, lighting.id === 'night' ? '#bdb2a6' : (ws.sillColor || '#efe7dd'))
      sillTopGrad.addColorStop(1, lighting.id === 'night' ? '#9e9286' : (ws.sillSideColor || '#d4c6b8'))
      ctx.fillStyle = sillTopGrad
      ctx.fillRect(sillX, sillTopY, sillW, Math.max(2, sillH - lipH))

      // 窗台前沿立面
      ctx.fillStyle = lighting.id === 'night' ? '#8c8075' : (ws.sillSideColor || '#d4c6b8')
      ctx.fillRect(sillX, sillBotY - lipH, sillW, lipH)

      // 窗台下方墙面阴影
      const underShadowH = ws.isBay ? Math.max(12, h * 0.08) : Math.max(8, h * 0.045)
      const underShadow = ctx.createLinearGradient(0, sillBotY, 0, sillBotY + underShadowH)
      underShadow.addColorStop(0, 'rgba(46, 34, 26, 0.24)')
      underShadow.addColorStop(1, 'rgba(46, 34, 26, 0)')
      ctx.fillStyle = underShadow
      ctx.fillRect(sillX + 2, sillBotY, sillW - 4, underShadowH)
    }

    // 商务场景专属空间特征（幕墙横梁与极简办公桌 / 会议室长桌 / 酒店挑高立柱）
    if (ws.sceneVariant === 'office') {
      // 玻璃幕墙横向分格与城市天际线剪影
      ctx.fillStyle = lighting.id === 'night' ? 'rgba(64, 76, 94, 0.78)' : 'rgba(72, 82, 94, 0.58)'
      ctx.fillRect(wx, wy + wh * 0.34, ww, 2.5)
      ctx.fillRect(wx, wy + wh * 0.68, ww, 2.5)
      ctx.fillStyle = lighting.id === 'night' ? 'rgba(18, 26, 40, 0.48)' : 'rgba(120, 136, 152, 0.24)'
      ctx.fillRect(wx + ww * 0.08, wy + wh * 0.46, ww * 0.14, wh * 0.54)
      ctx.fillRect(wx + ww * 0.28, wy + wh * 0.36, ww * 0.18, wh * 0.64)
      ctx.fillRect(wx + ww * 0.64, wy + wh * 0.42, ww * 0.16, wh * 0.58)
      // 极简办公桌轮廓
      const deskY = floorY - h * 0.08
      const deskW = w * 0.28
      const deskX = w * 0.66
      ctx.fillStyle = lighting.id === 'night' ? '#494e56' : '#d2d7dd'
      ctx.fillRect(deskX, deskY, deskW, Math.max(5, h * 0.025))
      ctx.fillStyle = lighting.id === 'night' ? '#363b42' : '#7b838e'
      ctx.fillRect(deskX + deskW * 0.12, deskY + Math.max(5, h * 0.025), 4, h * 0.12)
      ctx.fillRect(deskX + deskW * 0.84, deskY + Math.max(5, h * 0.025), 4, h * 0.12)
    } else if (ws.sceneVariant === 'meeting') {
      // 商务会议室长桌轮廓
      const tableW = w * 0.56
      const tableX = (w - tableW) * 0.5
      const tableY = floorY - h * 0.035
      const tableH = Math.max(12, h * 0.105)
      const tableGrad = ctx.createLinearGradient(0, tableY, 0, tableY + tableH)
      tableGrad.addColorStop(0, lighting.id === 'night' ? '#585b62' : '#c9c6c0')
      tableGrad.addColorStop(1, lighting.id === 'night' ? '#3e4148' : '#a7a39b')
      ctx.fillStyle = tableGrad
      this._roundRect(ctx, tableX, tableY, tableW, tableH, 4)
      ctx.fill()
      ctx.fillStyle = 'rgba(255, 255, 255, 0.18)'
      ctx.fillRect(tableX + 8, tableY + 2, tableW - 16, 2)
      ctx.fillStyle = 'rgba(34, 32, 30, 0.28)'
      ctx.fillRect(tableX + tableW * 0.18, tableY + tableH, 6, h - (tableY + tableH))
      ctx.fillRect(tableX + tableW * 0.80, tableY + tableH, 6, h - (tableY + tableH))
    } else if (ws.sceneVariant === 'hotel') {
      // 酒店/接待厅挑高建筑立柱与顶部暗藏灯带
      const colW = Math.max(12, w * 0.055)
      ctx.fillStyle = lighting.id === 'night' ? '#9e968c' : '#d6cec3'
      ctx.fillRect(w * 0.04, 0, colW, floorY)
      ctx.fillRect(w * 0.96 - colW, 0, colW, floorY)
      ctx.fillStyle = 'rgba(255, 240, 208, 0.26)'
      ctx.fillRect(w * 0.14, h * 0.035, w * 0.72, 3)
    }

    // 午后 / 日光斜射阳光斑块（贴合地板与窗下）
    if (lighting.id === 'afternoon' || lighting.id === 'daylight') {
      const beamX = wx + ww * 0.12
      const beamW = ww * 0.78
      const beamGrad = ctx.createLinearGradient(beamX, floorY, beamX + beamW * 0.6, h)
      beamGrad.addColorStop(0, lighting.sunbeamColor || 'rgba(255, 250, 232, 0.14)')
      beamGrad.addColorStop(1, 'rgba(255, 240, 200, 0)')
      ctx.fillStyle = beamGrad
      ctx.fillRect(beamX, floorY, beamW, floorH)
    }

    // 环境整体色温微调层
    if (lighting.ambientWash) {
      ctx.fillStyle = lighting.ambientWash
      ctx.fillRect(0, 0, w, h)
    }
  }

  _drawShadingAtmosphere(ctx, state) {
    const { width: w, height: h } = this
    const ws = this._resolveWindowScene(state)
    const lighting = this._resolveLighting(state)
    const bounds = this._resolveCurtainBounds(state, ws)
    const atmos = computeShadingAtmosphere({
      shadingRatio: state.shadingRatio,
      opening: state.opening,
      fabric: state.fabric,
      sheer: state.sheer,
      isRoller: !!state.isRoller,
      layout: state.layout || 0,
      lightingId: lighting.id
    })

    if (atmos.roomDimAlpha > 0.01) {
      ctx.fillStyle = `rgba(14, 12, 18, ${atmos.roomDimAlpha.toFixed(3)})`
      ctx.fillRect(0, 0, w, h)
    }

    // 窗洞透光/衰减光晕：高遮光拉合时窗洞显著收敛，半遮光保持柔和透光
    const rect = bounds.windowRect
    const wx = w * rect.x
    const wy = h * rect.y
    const ww = w * rect.w
    const wh = h * rect.h
    if (atmos.edgeLeakAlpha > 0.02 && lighting.id !== 'night') {
      const leakGrad = ctx.createRadialGradient(
        wx + ww * 0.5, wy + wh * 0.5, 4,
        wx + ww * 0.5, wy + wh * 0.5, Math.max(ww, wh) * 0.65
      )
      leakGrad.addColorStop(0, `rgba(255, 250, 236, ${atmos.edgeLeakAlpha.toFixed(3)})`)
      leakGrad.addColorStop(1, 'rgba(255, 250, 236, 0)')
      ctx.fillStyle = leakGrad
      ctx.fillRect(wx - 10, wy - 6, ww + 20, wh + 14)
    }
  }

  _drawTopHardware(ctx, state) {
    const { width: w, height: h } = this
    const ws = this._resolveWindowScene(state)
    const lighting = this._resolveLighting(state)
    const bounds = this._resolveCurtainBounds(state, ws)
    const shiftX = (state.currentAngle || 0) * -0.45
    const tx = w * bounds.trackX + shiftX * 0.6
    const ty = h * bounds.trackY
    const tw = w * bounds.trackW
    const th = Math.max(4, h * 0.02)

    const mode = state.isRoller || state.mountStyle === 'electric_roller'
      ? 'electric_roller'
      : (state.mountStyle === 'roman_rod' ? 'roman_rod' : 'hidden_track')

    if (mode === 'electric_roller') {
      // 电动卷帘流线型上罩盒（铝合金/哑光质感 + 底部出帘槽 + 侧端电机盖）
      const boxH = Math.max(10, h * 0.044)
      const boxY = Math.max(2, h * bounds.topRatio - boxH * 0.82)
      const bx = w * bounds.leftRatio - 4 + shiftX * 0.5
      const bw = w * (bounds.rightRatio - bounds.leftRatio) + 8
      ctx.save()
      ctx.shadowColor = 'rgba(28, 24, 22, 0.34)'
      ctx.shadowBlur = 5
      ctx.shadowOffsetY = 2
      const boxGrad = ctx.createLinearGradient(0, boxY, 0, boxY + boxH)
      boxGrad.addColorStop(0, lighting.id === 'night' ? '#8c9098' : '#e5e7eb')
      boxGrad.addColorStop(0.55, lighting.id === 'night' ? '#636870' : '#c6cbd2')
      boxGrad.addColorStop(1, lighting.id === 'night' ? '#43474f' : '#969da6')
      ctx.fillStyle = boxGrad
      this._roundRect(ctx, bx, boxY, bw, boxH, 4)
      ctx.fill()
      // 顶部高光条与底部出帘缝
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)'
      ctx.fillRect(bx + 4, boxY + 1.5, bw - 8, 1.5)
      ctx.fillStyle = 'rgba(24, 26, 30, 0.55)'
      ctx.fillRect(bx + 4, boxY + boxH - 2, bw - 8, 2)
      // 右侧电动马达端盖指示
      ctx.fillStyle = '#4e545d'
      this._roundRect(ctx, bx + bw - 9, boxY + 1, 9, boxH - 2, 2)
      ctx.fill()
      ctx.restore()
      return
    }

    if (mode === 'roman_rod') {
      // 罗马杆打孔：清晰可见横杆 + 两端装饰球头 + 帘头金属吊环
      const rodH = Math.max(5, h * 0.022)
      const rodGrad = ctx.createLinearGradient(0, ty, 0, ty + rodH)
      rodGrad.addColorStop(0, lighting.id === 'night' ? '#9e8268' : '#c6a27e')
      rodGrad.addColorStop(0.45, lighting.id === 'night' ? '#6e5642' : '#8c694c')
      rodGrad.addColorStop(1, lighting.id === 'night' ? '#3d2e22' : '#4f3a2a')
      ctx.save()
      ctx.shadowColor = 'rgba(42, 28, 20, 0.36)'
      ctx.shadowBlur = 4
      ctx.shadowOffsetY = 2
      ctx.fillStyle = rodGrad
      this._roundRect(ctx, tx, ty, tw, rodH, rodH / 2)
      ctx.fill()
      // 两端装饰罗马杆球头
      const capW = Math.max(8, rodH * 1.65)
      const capH = rodH * 1.75
      const capY = ty - (capH - rodH) / 2
      ctx.fillStyle = lighting.id === 'night' ? '#7a614c' : '#a88462'
      this._roundRect(ctx, tx - capW * 0.65, capY, capW, capH, capH / 2)
      ctx.fill()
      this._roundRect(ctx, tx + tw - capW * 0.35, capY, capW, capH, capH / 2)
      ctx.fill()

      // 金属吊环/打孔圆环（在有布帘的区间均匀排列）
      if (state.fabric) {
        const spanW = w * (bounds.rightRatio - bounds.leftRatio)
        const leftX = w * bounds.leftRatio
        const rightX = w * bounds.rightRatio
        const drawRings = (startX, panelW) => {
          if (panelW < 10) return
          const ringCount = Math.max(2, Math.min(10, Math.round(panelW / 18)))
          const step = panelW / (ringCount + 0.5)
          const ringY = ty - 1
          const ringH = rodH + Math.max(4, h * 0.018)
          for (let i = 0; i < ringCount; i++) {
            const rx = startX + step * (i + 0.45)
            ctx.fillStyle = lighting.id === 'night' ? '#c8b8a4' : '#e6d7c3'
            this._roundRect(ctx, rx - 2.5, ringY, 5, ringH, 2)
            ctx.fill()
            ctx.fillStyle = 'rgba(42, 30, 22, 0.45)'
            ctx.fillRect(rx - 1, ringY + 2, 2, ringH - 4)
          }
        }
        if (state.left > 0) drawRings(leftX, spanW * (state.left / 68))
        if (state.right > 0) {
          const pw = spanW * (state.right / 68)
          drawRings(rightX - pw, pw)
        }
      }
      ctx.restore()
      return
    }

    // 默认 hidden_track：暗轨韩褶
    // 当使用真实摄影底图时，底图天花板已自带真实建筑暗藏帘盒，不再硬画突兀的 2D 白色塑料长条，只叠加自然暗槽投影
    const hasPhotoBg = !!(state && state.bgPhotoEntry && state.bgPhotoEntry.source)
    const boxH = Math.max(10, h * 0.044)
    const boxY = Math.max(0, h * bounds.topRatio - boxH * 0.85)
    const bx = tx - 2
    const bw = tw + 4
    ctx.save()
    if (!hasPhotoBg) {
      ctx.fillStyle = lighting.id === 'night' ? '#bab2a8' : (ws.wall || '#ebe0d0')
      ctx.fillRect(bx, boxY, bw, boxH * 0.72)
    }
    // 窗帘盒底部柔和暗槽环境光遮蔽（AO）
    const recessTop = hasPhotoBg ? Math.max(0, h * bounds.topRatio - 3) : (boxY + boxH * 0.65)
    const recessH = hasPhotoBg ? Math.max(10, h * 0.038) : (boxH * 0.35 + 4)
    const recessGrad = ctx.createLinearGradient(0, recessTop, 0, recessTop + recessH)
    recessGrad.addColorStop(0, hasPhotoBg ? 'rgba(22, 18, 15, 0.42)' : 'rgba(32, 24, 18, 0.52)')
    recessGrad.addColorStop(1, 'rgba(22, 18, 15, 0)')
    ctx.fillStyle = recessGrad
    ctx.fillRect(bx + 2, recessTop, bw - 4, recessH)
    // 极细暗轨金属线
    ctx.fillStyle = hasPhotoBg ? 'rgba(42, 36, 32, 0.32)' : 'rgba(72, 60, 50, 0.55)'
    ctx.fillRect(tx + 2, boxY + boxH * 0.68, tw - 4, 2)
    ctx.restore()
  }

  _drawRollerBlind(ctx, state) {
    const { width: w, height: h } = this
    const ws = this._resolveWindowScene(state)
    const lighting = this._resolveLighting(state)
    const bounds = this._resolveCurtainBounds(state, ws)
    const shiftX = (state.currentAngle || 0) * -0.25
    const rect = bounds.windowRect

    const rx = (ws.isCustomPhoto && state && state.customWindowRect)
      ? w * bounds.leftRatio + shiftX * 0.5
      : w * Math.max(bounds.leftRatio, rect.x - 0.015) + shiftX * 0.5
    const rw = (ws.isCustomPhoto && state && state.customWindowRect)
      ? w * (bounds.rightRatio - bounds.leftRatio)
      : w * Math.min(bounds.rightRatio - bounds.leftRatio, rect.w + 0.03)
    const topY = h * bounds.topRatio
    const maxBotY = h * Math.min(0.92, Math.max(bounds.bottomRatio, rect.y + rect.h + 0.02))
    const maxH = Math.max(20, maxBotY - topY)
    const opening = Math.max(0, Math.min(80, Number(state.opening) || 0))
    const coverRatio = Math.max(0.14, Math.min(1, (100 - opening) / 100))
    const dropH = Math.max(14, maxH * coverRatio)
    const botY = topY + dropH

    const shadowRgb = lighting.curtainShadowTint || [24, 18, 14]
    const brightRgb = lighting.curtainBrightTint || [255, 250, 238]
    const shadingRatio = Number.isFinite(Number(state.shadingRatio)) ? Number(state.shadingRatio) : 0.85

    ctx.save()
    // 1. 卷帘背投墙面/窗洞柔影
    const castH = Math.max(8, h * 0.045)
    const castGrad = ctx.createLinearGradient(0, botY, 0, botY + castH)
    castGrad.addColorStop(0, `rgba(22, 18, 16, ${(lighting.castShadowAlpha || 0.26).toFixed(3)})`)
    castGrad.addColorStop(1, 'rgba(22, 18, 16, 0)')
    ctx.fillStyle = castGrad
    ctx.fillRect(rx + 2, botY, rw - 4, castH)

    // 2. 卷帘织物主体（优先保纹真染色后的纯布料裁剪采样，否则使用主色调）
    const tex = state.textureEntry
    const rawTint = Number(state.tintStrength)
    const tintStrength = Number.isFinite(rawTint) && rawTint > 0 ? Math.min(1, rawTint) : 0
    if (tex && tex.source) {
      const crop = cropRectToPixels(state.fabricCrop, tex.width, tex.height)
      const dyed = (tintStrength > 0 && state.color)
        ? this._getTintedFabricSource(tex, crop, state.color, tintStrength)
        : null
      if (dyed) {
        const sampleH = Math.max(1, dyed.height * coverRatio)
        ctx.drawImage(dyed.source, 0, 0, dyed.width, sampleH, rx, topY, rw, dropH)
      } else {
        const sampleH = Math.max(1, crop.sh * coverRatio)
        ctx.drawImage(tex.source, crop.sx, crop.sy, crop.sw, sampleH, rx, topY, rw, dropH)
        if (tintStrength > 0 && state.color) {
          this._applyCompositeTintFallback(ctx, rx, topY, rw, dropH, state.color, tintStrength)
        }
      }
    } else {
      ctx.fillStyle = state.color || '#6a859e'
      ctx.fillRect(rx, topY, rw, dropH)
    }

    // 2.5 拼接撞色支持（保纹真染色拼色 + 柔边羽化缝线）
    if (state.spliceMode === 'top_bottom' && state.spliceColor && dropH > 24) {
      const bandH = Math.max(10, dropH * 0.28)
      const bandY = botY - bandH
      const spliceDyed = (tex && tex.source)
        ? this._getTintedFabricSource(tex, cropRectToPixels(state.fabricCrop, tex.width, tex.height), state.spliceColor, 0.96)
        : null
      if (spliceDyed) {
        const sampleH = Math.max(1, spliceDyed.height * coverRatio * 0.28)
        ctx.drawImage(spliceDyed.source, 0, Math.max(0, spliceDyed.height * coverRatio - sampleH), spliceDyed.width, sampleH, rx, bandY, rw, bandH)
      } else {
        ctx.fillStyle = hexToRgba(state.spliceColor, 0.88)
        ctx.fillRect(rx, bandY, rw, bandH)
      }
      const seamFeather = ctx.createLinearGradient(0, bandY - 4, 0, bandY + 5)
      seamFeather.addColorStop(0, 'rgba(255, 255, 255, 0)')
      seamFeather.addColorStop(0.5, 'rgba(255, 255, 255, 0.24)')
      seamFeather.addColorStop(1, 'rgba(28, 22, 18, 0.10)')
      ctx.fillStyle = seamFeather
      ctx.fillRect(rx, bandY - 4, rw, 9)
    } else if (state.spliceMode === 'left_right' && state.spliceColor && rw > 30) {
      const edgeW = Math.max(8, rw * 0.16)
      const spliceDyed = (tex && tex.source)
        ? this._getTintedFabricSource(tex, cropRectToPixels(state.fabricCrop, tex.width, tex.height), state.spliceColor, 0.96)
        : null
      if (spliceDyed) {
        const sampleH = Math.max(1, spliceDyed.height * coverRatio)
        const sw = Math.max(1, spliceDyed.width * 0.16)
        ctx.drawImage(spliceDyed.source, 0, 0, sw, sampleH, rx, topY, edgeW, dropH)
        ctx.drawImage(spliceDyed.source, Math.max(0, spliceDyed.width - sw), 0, sw, sampleH, rx + rw - edgeW, topY, edgeW, dropH)
      } else {
        ctx.fillStyle = hexToRgba(state.spliceColor, 0.88)
        ctx.fillRect(rx, topY, edgeW, dropH)
        ctx.fillRect(rx + rw - edgeW, topY, edgeW, dropH)
      }
    }

    // 3. 卷帘柔和微织物张力明暗（去除离散硬横线，呈现平滑哑光画册质感）
    const vertShade = ctx.createLinearGradient(0, topY, 0, botY)
    vertShade.addColorStop(0, rgba(shadowRgb, 0.26))
    vertShade.addColorStop(0.14, 'rgba(0, 0, 0, 0)')
    vertShade.addColorStop(0.50, 'rgba(255, 255, 255, 0.04)')
    vertShade.addColorStop(0.84, 'rgba(0, 0, 0, 0)')
    vertShade.addColorStop(1, rgba(shadowRgb, 0.16))
    ctx.fillStyle = vertShade
    ctx.fillRect(rx, topY, rw, dropH)

    // 4. 透光微光透射（低遮光率在日光/午后下呈现温润背光透射，高遮光则更沉稳）
    if (lighting.id !== 'night') {
      const transAlpha = Math.max(0.02, (1 - shadingRatio) * 0.42)
      const backGlow = ctx.createRadialGradient(rx + rw * 0.5, topY + dropH * 0.5, 4, rx + rw * 0.5, topY + dropH * 0.5, rw * 0.65)
      backGlow.addColorStop(0, rgba(brightRgb, transAlpha))
      backGlow.addColorStop(1, rgba(brightRgb, 0))
      ctx.fillStyle = backGlow
      ctx.fillRect(rx, topY, rw, dropH)
    }

    // 5. 底部配重下杆（铝合金哑光配重条 + 金属高光）
    const barH = Math.max(5, h * 0.022)
    const barGrad = ctx.createLinearGradient(0, botY - barH * 0.4, 0, botY + barH * 0.6)
    barGrad.addColorStop(0, lighting.id === 'night' ? '#8c9098' : '#e0e3e8')
    barGrad.addColorStop(0.5, lighting.id === 'night' ? '#5c616a' : '#b2b8c0')
    barGrad.addColorStop(1, lighting.id === 'night' ? '#3a3e46' : '#7d848e')
    ctx.fillStyle = barGrad
    this._roundRect(ctx, rx - 1, botY - barH * 0.4, rw + 2, barH, 2.5)
    ctx.fill()

    // 6. 侧边拉珠（右侧细珠链）
    const chainX = rx + rw + Math.max(4, w * 0.012)
    const chainTop = topY + 2
    const chainLen = Math.min(h * 0.58, maxH * 0.72)
    ctx.fillStyle = lighting.id === 'night' ? 'rgba(180, 184, 192, 0.55)' : 'rgba(120, 126, 134, 0.72)'
    ctx.fillRect(chainX, chainTop, 1.5, chainLen)
    for (let cy = chainTop + 5; cy < chainTop + chainLen; cy += 7) {
      ctx.fillRect(chainX - 1, cy, 3.5, 2.5)
    }
    ctx.restore()
  }

  _drawTrack(ctx, tx, ty, tw, th, lighting) {
    const trackGrad = ctx.createLinearGradient(0, ty, 0, ty + th)
    trackGrad.addColorStop(0, lighting.id === 'night' ? '#8b7b6c' : '#a89683')
    trackGrad.addColorStop(1, lighting.id === 'night' ? '#43352c' : '#58473a')
    ctx.save()
    ctx.shadowColor = 'rgba(54, 38, 28, 0.34)'
    ctx.shadowBlur = 4
    ctx.shadowOffsetY = 2
    ctx.fillStyle = trackGrad
    this._roundRect(ctx, tx, ty, tw, th, th / 2)
    ctx.fill()
    // 左右轨道装饰堵头
    const capW = Math.max(4, th * 1.15)
    const capH = th * 1.45
    const capY = ty - (capH - th) / 2
    ctx.fillStyle = '#5a483b'
    this._roundRect(ctx, tx - capW * 0.45, capY, capW, capH, capW / 2)
    ctx.fill()
    this._roundRect(ctx, tx + tw - capW * 0.55, capY, capW, capH, capW / 2)
    ctx.fill()
    ctx.restore()
  }

  _applyCompositeTintFallback(ctx, x, y, w, h, color, strength = 1) {
    const s = Math.max(0, Math.min(1, Number(strength) || 0))
    if (s <= 0 || !color) return
    ctx.save()
    try {
      ctx.globalCompositeOperation = 'multiply'
      ctx.fillStyle = hexToRgba(color, 0.72 * s)
      ctx.fillRect(x, y, w, h)
      ctx.globalCompositeOperation = 'soft-light'
      ctx.fillStyle = hexToRgba(color, 0.42 * s)
      ctx.fillRect(x, y, w, h)
    } catch (_) {
      ctx.fillStyle = hexToRgba(color, 0.36 * s)
      ctx.fillRect(x, y, w, h)
    }
    ctx.restore()
  }

  _clipSmoothWaveRect(ctx, x, y, w, h, folds = 8, waveAmp = 2.5) {
    if (typeof ctx.beginPath !== 'function' || typeof ctx.moveTo !== 'function' || typeof ctx.lineTo !== 'function' || typeof ctx.clip !== 'function') return
    const steps = Math.max(24, Math.min(64, Math.round(w / 4)))
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + w, y)
    ctx.lineTo(x + w, y + h)
    for (let i = steps; i >= 0; i--) {
      const u = i / steps
      const px = x + u * w
      const py = y + h + Math.sin(u * Math.PI * 2 * folds) * waveAmp
      ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.clip()
  }

  _clipSmoothCurtainPath(ctx, strips) {
    if (!strips || !strips.length || typeof ctx.beginPath !== 'function' || typeof ctx.moveTo !== 'function' || typeof ctx.lineTo !== 'function' || typeof ctx.clip !== 'function') return null
    const ordered = strips.slice().sort((a, b) => a.dx - b.dx)
    const minX = ordered[0].dx
    const last = ordered[ordered.length - 1]
    const maxX = last.dx + last.dw
    let minY = Infinity
    let maxY = -Infinity
    for (let i = 0; i < ordered.length; i++) {
      if (ordered[i].dy < minY) minY = ordered[i].dy
      if (ordered[i].dy + ordered[i].dh > maxY) maxY = ordered[i].dy + ordered[i].dh
    }

    ctx.beginPath()
    ctx.moveTo(ordered[0].dx, ordered[0].dy)
    for (let i = 1; i < ordered.length; i++) {
      const prev = ordered[i - 1]
      const cur = ordered[i]
      const mx = (prev.dx + cur.dx) * 0.5
      const my = (prev.dy + cur.dy) * 0.5
      if (typeof ctx.quadraticCurveTo === 'function') ctx.quadraticCurveTo(prev.dx, prev.dy, mx, my)
      else ctx.lineTo(cur.dx, cur.dy)
    }
    ctx.lineTo(maxX, last.dy)
    ctx.lineTo(maxX, last.dy + last.dh)
    for (let i = ordered.length - 1; i >= 1; i--) {
      const cur = ordered[i]
      const prev = ordered[i - 1]
      const cx = cur.dx + cur.dw * 0.5
      const cy = cur.dy + cur.dh
      const px = prev.dx + prev.dw * 0.5
      const py = prev.dy + prev.dh
      const mx = (cx + px) * 0.5
      const my = (cy + py) * 0.5
      if (typeof ctx.quadraticCurveTo === 'function') ctx.quadraticCurveTo(cx, cy, mx, my)
      else ctx.lineTo(px, py)
    }
    ctx.lineTo(minX, ordered[0].dy + ordered[0].dh)
    ctx.closePath()
    ctx.clip()
    return { minX, maxX, minY, maxY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) }
  }

  _drawSheer(ctx, state) {
    const { width: w, height: h } = this
    const ws = this._resolveWindowScene(state)
    const lighting = this._resolveLighting(state)
    const bounds = this._resolveCurtainBounds(state, ws)
    const shiftX = (state.currentAngle || 0) * -0.25
    const rect = bounds.windowRect

    const sx = ws.isCustomPhoto && state && state.customWindowRect
      ? w * bounds.leftRatio + shiftX * 0.6
      : w * Math.max(0.17, rect.x - 0.025) + shiftX
    const sw = ws.isCustomPhoto && state && state.customWindowRect
      ? w * (bounds.rightRatio - bounds.leftRatio)
      : w * Math.min(0.66, rect.w + 0.05)
    const sy = h * bounds.sheerTop
    const sheerBottom = h * bounds.sheerBottom
    const sh = Math.max(12, sheerBottom - sy)

    ctx.save()
    this._applyHighQualitySmoothing(ctx)
    const folds = state.sheerTexture === 'stripe' ? 9 : 11
    const waveAmp = Math.max(1.6, h * 0.008)
    this._clipSmoothWaveRect(ctx, sx, sy, sw, sh, folds, waveAmp)

    // 1. 整幅平滑采样窗纱（优先店内真实纱帘纹理，去除宽条带像素拼贴感）
    const sheerTex = state.sheerTextureEntry
    const baseColor = state.sheerColor || 'rgba(255,251,245,.71)'
    if (sheerTex && sheerTex.source) {
      ctx.save()
      ctx.globalAlpha = lighting.id === 'night' ? 0.62 : 0.76
      ctx.drawImage(sheerTex.source, 0, 0, Math.max(1, sheerTex.width || 100), Math.max(1, sheerTex.height || 100), sx, sy, sw, sh + waveAmp)
      ctx.restore()
    } else {
      ctx.fillStyle = baseColor
      ctx.fillRect(sx, sy, sw, sh + waveAmp)
    }

    // 2. 跨整幅连续平滑褶皱渐变（柔和周期光影，无接缝无硬块）
    const pleatGrad = ctx.createLinearGradient(sx, 0, sx + sw, 0)
    const stops = Math.min(36, folds * 3)
    const shadeCol = lighting.id === 'night' ? 'rgba(32, 30, 38, 0.20)' : 'rgba(110, 92, 76, 0.12)'
    const crestCol = lighting.id === 'night' ? 'rgba(232, 226, 216, 0.22)' : 'rgba(255, 254, 250, 0.56)'
    for (let i = 0; i <= stops; i++) {
      const t = i / stops
      const wave = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * folds)
      pleatGrad.addColorStop(t, wave > 0.52 ? crestCol : shadeCol)
    }
    ctx.fillStyle = pleatGrad
    ctx.fillRect(sx, sy, sw, sh + waveAmp)

    // 3. 窗洞逆光区柔光漫射，拉开窗纱轻透层次
    const wx = w * rect.x + shiftX * 1.4
    const ww = w * rect.w
    const glow = ctx.createRadialGradient(wx + ww * 0.5, sy + sh * 0.42, 0, wx + ww * 0.5, sy + sh * 0.42, ww * 0.68)
    glow.addColorStop(0, lighting.sheerBacklight || 'rgba(255, 254, 248, 0.50)')
    glow.addColorStop(1, 'rgba(255, 254, 248, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(sx, sy, sw, sh + waveAmp)

    // 4. 细织纱极柔和光影微纹（取消 1px 硬横线循环，改用淡雅竖向柔光）
    if (state.sheerTexture === 'woven') {
      const wovenGrad = ctx.createLinearGradient(0, sy, 0, sy + sh)
      wovenGrad.addColorStop(0, 'rgba(255, 253, 248, 0.14)')
      wovenGrad.addColorStop(0.5, lighting.id === 'night' ? 'rgba(70, 66, 64, 0.08)' : 'rgba(130, 114, 96, 0.06)')
      wovenGrad.addColorStop(1, 'rgba(255, 253, 248, 0.12)')
      ctx.fillStyle = wovenGrad
      ctx.fillRect(sx, sy, sw, sh + waveAmp)
    }

    // 5. 顶部轨道下柔和挂钩微影 + 下摆轻柔羽化收边
    const topFade = ctx.createLinearGradient(0, sy, 0, sy + Math.max(12, sh * 0.12))
    topFade.addColorStop(0, 'rgba(42, 32, 24, 0.18)')
    topFade.addColorStop(1, 'rgba(42, 32, 24, 0)')
    ctx.fillStyle = topFade
    ctx.fillRect(sx, sy, sw, Math.max(12, sh * 0.12))
    ctx.restore()
  }

  _drawCastShadows(ctx, state) {
    const { width: w, height: h } = this
    const ws = this._resolveWindowScene(state)
    const lighting = this._resolveLighting(state)
    const bounds = this._resolveCurtainBounds(state, ws)
    const angle = state.currentAngle || 0
    const alpha = lighting.castShadowAlpha || 0.24
    const dirX = lighting.lightDir ? -lighting.lightDir.x : -0.52
    const offsetX = dirX * 9 + angle * 0.22

    const topY = h * bounds.topRatio
    const botY = h * bounds.bottomRatio
    const panelH = Math.max(10, botY - topY)
    const leftX = w * bounds.leftRatio
    const rightX = w * bounds.rightRatio
    const spanW = rightX - leftX

    const panels = []
    if (state.left > 0) {
      const pw = spanW * (state.left / 68)
      panels.push({ x: leftX, pw, side: 'left' })
    }
    if (state.right > 0) {
      const pw = spanW * (state.right / 68)
      panels.push({ x: rightX - pw, pw, side: 'right' })
    }

    for (let i = 0; i < panels.length; i++) {
      const p = panels[i]
      // 1) 墙面/窗框柔边侧投影
      const wallShadowW = Math.max(8, Math.min(20, p.pw * 0.26))
      const sx = p.side === 'left'
        ? p.x + p.pw - 3 + Math.max(0, offsetX * 0.4)
        : p.x - wallShadowW + 3 + Math.min(0, offsetX * 0.4)
      const wallGrad = ctx.createLinearGradient(
        p.side === 'left' ? sx : sx + wallShadowW,
        0,
        p.side === 'left' ? sx + wallShadowW : sx,
        0
      )
      wallGrad.addColorStop(0, `rgba(28, 20, 15, ${(alpha * 0.85).toFixed(3)})`)
      wallGrad.addColorStop(0.55, `rgba(28, 20, 15, ${(alpha * 0.28).toFixed(3)})`)
      wallGrad.addColorStop(1, 'rgba(28, 20, 15, 0)')
      ctx.fillStyle = wallGrad
      ctx.fillRect(sx, topY + 2, wallShadowW, panelH)

      // 2) 地面 / 飘窗台面 / 下墙柔边落地投影
      const dropH = Math.max(8, h * (ws.isBay ? 0.048 : 0.068))
      const dropY = botY - 2
      const dropX = p.x - 4 + offsetX * 0.45
      const dropW = p.pw + 8
      const dropGrad = ctx.createLinearGradient(0, dropY, 0, dropY + dropH)
      dropGrad.addColorStop(0, `rgba(26, 18, 13, ${(alpha * 0.92).toFixed(3)})`)
      dropGrad.addColorStop(0.5, `rgba(26, 18, 13, ${(alpha * 0.34).toFixed(3)})`)
      dropGrad.addColorStop(1, 'rgba(26, 18, 13, 0)')
      ctx.fillStyle = dropGrad
      ctx.fillRect(dropX, dropY, dropW, dropH)
    }
  }

  _drawCurtainPanel(ctx, state, side, widthPct) {
    const tex = state.textureEntry
    if (tex && tex.source) {
      this._drawPhotoCurtain(ctx, state, side, widthPct, tex)
    } else {
      this._drawSchematicCurtain(ctx, state, side, widthPct)
    }
  }

  _drawPhotoCurtain(ctx, state, side, widthPct, tex) {
    const ws = this._resolveWindowScene(state)
    const lighting = this._resolveLighting(state)
    const bounds = this._resolveCurtainBounds(state, ws)
    const strips = computeCurtainStrips({
      widthPct,
      side,
      canvasW: this.width,
      canvasH: this.height,
      viewAngle: state.currentAngle || 0,
      opening: state.opening,
      highQuality: !state.isDragging && !state.animating,
      topRatio: bounds.topRatio,
      bottomRatio: bounds.bottomRatio,
      leftRatio: bounds.leftRatio,
      rightRatio: bounds.rightRatio,
      lightDir: lighting.lightDir
    })
    if (!strips.length) return

    const patternObj = state.pattern > 0 ? this._getPattern(ctx, state.pattern) : null
    const imgW = tex.width
    const imgH = tex.height
    const crop = cropRectToPixels(state.fabricCrop, imgW, imgH)
    const rawTint = Number(state.tintStrength)
    const tintStrength = Number.isFinite(rawTint) && rawTint > 0 ? Math.min(1, rawTint) : 0

    // 保纹真染色离屏纹理（缓存命中 0 重算；原布本色 tintStrength=0 直接使用原布裁剪图）
    const dyedEntry = (tintStrength > 0 && state.color)
      ? this._getTintedFabricSource(tex, crop, state.color, tintStrength)
      : null
    const drawSource = dyedEntry ? dyedEntry.source : tex.source
    const srcCrop = dyedEntry
      ? { sx: 0, sy: 0, sw: dyedEntry.width, sh: dyedEntry.height }
      : crop
    const needCompositeFallback = tintStrength > 0 && state.color && !dyedEntry

    // 拼接撞色同样采用保纹真染色，避免硬色块覆盖纹理
    const hasSplice = (state.spliceMode === 'top_bottom' || state.spliceMode === 'left_right') && state.spliceColor
    const spliceEntry = hasSplice
      ? this._getTintedFabricSource(tex, crop, state.spliceColor, 0.96)
      : null

    const brightRgb = lighting.curtainBrightTint || [255, 248, 232]
    const brightScale = lighting.curtainBrightScale || 0.16
    const shadowRgb = lighting.curtainShadowTint || [24, 18, 13]
    const shadowScale = lighting.curtainShadowScale || 0.34
    const ambientDarken = lighting.curtainAmbientDarken || 0

    ctx.save()
    this._applyHighQualitySmoothing(ctx)

    // 1) 建立连续平滑曲线下摆裁剪路径，彻底消除锯齿/阶梯感
    const ordered = strips.slice().sort((a, b) => a.dx - b.dx)
    const minX = ordered[0].dx
    const last = ordered[ordered.length - 1]
    const maxX = last.dx + last.dw
    let minY = Infinity
    let maxY = -Infinity
    for (let i = 0; i < ordered.length; i++) {
      if (ordered[i].dy < minY) minY = ordered[i].dy
      if (ordered[i].dy + ordered[i].dh > maxY) maxY = ordered[i].dy + ordered[i].dh
    }
    const panelW = Math.max(1, maxX - minX)
    const panelH = Math.max(1, maxY - minY)
    this._clipSmoothCurtainPath(ctx, ordered)

    // 2) 高平滑褶皱条带采样绘制（主布纹）
    for (let i = 0; i < strips.length; i++) {
      const s = strips[i]
      const sx = srcCrop.sx + s.u0 * srcCrop.sw
      const sw = Math.max(1, (s.u1 - s.u0) * srcCrop.sw)
      const dw = s.dw + 0.75
      ctx.drawImage(drawSource, sx, srcCrop.sy, sw, srcCrop.sh, s.dx, s.dy, dw, s.dh)
    }

    // 2.2) 离屏 getImageData 不可用时的复合通道保纹染色兜底
    if (needCompositeFallback) {
      this._applyCompositeTintFallback(ctx, minX, minY, panelW, panelH, state.color, tintStrength)
    }

    // 2.5) 拼接撞色（保纹同材质染色 + 柔边羽化过渡带）
    if (state.spliceMode === 'top_bottom' && state.spliceColor) {
      const bandH = Math.max(12, panelH * 0.28)
      const bandY = maxY - bandH
      if (spliceEntry) {
        const spliceSy = Math.max(0, spliceEntry.height * 0.72)
        const spliceSh = Math.max(1, spliceEntry.height - spliceSy)
        for (let i = 0; i < strips.length; i++) {
          const s = strips[i]
          const sx = s.u0 * spliceEntry.width
          const sw = Math.max(1, (s.u1 - s.u0) * spliceEntry.width)
          const shDest = Math.max(8, s.dh * 0.28)
          ctx.drawImage(spliceEntry.source, sx, spliceSy, sw, spliceSh, s.dx, s.dy + s.dh - shDest, s.dw + 0.75, shDest)
        }
      } else {
        this._applyCompositeTintFallback(ctx, minX, bandY, panelW, bandH, state.spliceColor, 0.92)
      }
      // 柔和压线与 8px 羽化缝线过渡
      const seamGrad = ctx.createLinearGradient(0, bandY - 4, 0, bandY + 5)
      seamGrad.addColorStop(0, 'rgba(255, 255, 255, 0)')
      seamGrad.addColorStop(0.45, 'rgba(255, 252, 246, 0.24)')
      seamGrad.addColorStop(0.75, 'rgba(28, 20, 14, 0.12)')
      seamGrad.addColorStop(1, 'rgba(28, 20, 14, 0)')
      ctx.fillStyle = seamGrad
      ctx.fillRect(minX, bandY - 4, panelW, 9)
    } else if (state.spliceMode === 'left_right' && state.spliceColor) {
      const edgeW = Math.max(10, panelW * 0.26)
      const edgeX = side === 'left' ? (maxX - edgeW) : minX
      if (spliceEntry) {
        for (let i = 0; i < strips.length; i++) {
          const s = strips[i]
          const uMid = (s.u0 + s.u1) * 0.5
          const isEdge = side === 'left' ? uMid >= 0.74 : uMid <= 0.26
          if (!isEdge) continue
          const sx = s.u0 * spliceEntry.width
          const sw = Math.max(1, (s.u1 - s.u0) * spliceEntry.width)
          ctx.drawImage(spliceEntry.source, sx, 0, sw, spliceEntry.height, s.dx, s.dy, s.dw + 0.75, s.dh)
        }
      } else {
        this._applyCompositeTintFallback(ctx, edgeX, minY, edgeW, panelH, state.spliceColor, 0.92)
      }
      const seamX = side === 'left' ? edgeX : (edgeX + edgeW)
      const seamGrad = ctx.createLinearGradient(seamX - 4, 0, seamX + 4, 0)
      seamGrad.addColorStop(0, 'rgba(255, 255, 255, 0)')
      seamGrad.addColorStop(0.5, 'rgba(255, 252, 246, 0.22)')
      seamGrad.addColorStop(1, 'rgba(28, 20, 14, 0)')
      ctx.fillStyle = seamGrad
      ctx.fillRect(seamX - 4, minY, 8, panelH)
    }

    // 3) 花样纹理叠加（仅非素色）
    if (patternObj) {
      ctx.fillStyle = patternObj
      ctx.fillRect(minX, minY, panelW, panelH)
    }

    // 4) 跨整幅连续平滑褶皱光影（multiply 褶谷阴影 + soft-light 褶峰高光，彻底告别离散竖条像素块）
    const shadeGrad = ctx.createLinearGradient(minX, 0, maxX, 0)
    const brightGrad = ctx.createLinearGradient(minX, 0, maxX, 0)
    const sampleStep = Math.max(1, Math.floor(ordered.length / 40))
    for (let i = 0; i < ordered.length; i += sampleStep) {
      const s = ordered[i]
      const t = Math.max(0, Math.min(1, ((s.dx + s.dw * 0.5) - minX) / panelW))
      const pd = Number.isFinite(s.pleatDepth) ? s.pleatDepth : 0.5
      const valleyAo = Math.pow(pd, 1.5) * (shadowScale * 0.50)
      const darkA = Math.min(0.56, (s.light < 0 ? Math.abs(s.light) * shadowScale * 0.85 : 0) + valleyAo + ambientDarken * (0.55 + pd * 0.35))
      const brightA = s.light > 0 ? Math.min(0.32, s.light * brightScale * (1 - pd * 0.42)) : 0
      shadeGrad.addColorStop(t, rgba(shadowRgb, darkA))
      brightGrad.addColorStop(t, rgba(brightRgb, brightA))
    }
    shadeGrad.addColorStop(1, rgba(shadowRgb, shadowScale * 0.30))
    brightGrad.addColorStop(1, rgba(brightRgb, 0))

    ctx.save()
    try { ctx.globalCompositeOperation = 'multiply' } catch (_) {}
    ctx.fillStyle = shadeGrad
    ctx.fillRect(minX, minY, panelW, panelH)
    ctx.restore()

    ctx.save()
    try { ctx.globalCompositeOperation = 'soft-light' } catch (_) {}
    ctx.fillStyle = brightGrad
    ctx.fillRect(minX, minY, panelW, panelH)
    ctx.restore()

    // 5) 顶部韩褶柔影 + 下摆自然垂坠柔影 + 侧边柔边羽化融入背景
    const pinchBoost = state.mountStyle === 'hidden_track' ? 0.06 : 0
    const vertAo = ctx.createLinearGradient(0, minY, 0, maxY)
    vertAo.addColorStop(0, rgba(shadowRgb, 0.24 + pinchBoost))
    vertAo.addColorStop(0.12, rgba(shadowRgb, 0.06))
    vertAo.addColorStop(0.24, 'rgba(22, 15, 12, 0)')
    vertAo.addColorStop(0.82, 'rgba(28, 18, 14, 0)')
    vertAo.addColorStop(1, rgba(shadowRgb, 0.18))
    ctx.fillStyle = vertAo
    ctx.fillRect(minX, minY, panelW, panelH)

    // 软装画册级侧缘柔光收边（靠近窗洞一侧微带漫射边缘光，避免贴纸硬边感）
    const rimW = Math.max(6, Math.min(14, panelW * 0.12))
    const rimX = side === 'left' ? (maxX - rimW) : minX
    const rimGrad = ctx.createLinearGradient(
      side === 'left' ? rimX : rimX + rimW, 0,
      side === 'left' ? rimX + rimW : rimX, 0
    )
    rimGrad.addColorStop(0, 'rgba(255, 250, 240, 0)')
    rimGrad.addColorStop(1, lighting.id === 'night' ? 'rgba(255, 226, 178, 0.08)' : 'rgba(255, 252, 242, 0.16)')
    ctx.fillStyle = rimGrad
    ctx.fillRect(rimX, minY, rimW, panelH)

    ctx.restore()
  }

  _drawSchematicCurtain(ctx, state, side, widthPct) {
    const { width: w, height: h } = this
    const ws = this._resolveWindowScene(state)
    const lighting = this._resolveLighting(state)
    const bounds = this._resolveCurtainBounds(state, ws)
    const spanW = w * (bounds.rightRatio - bounds.leftRatio)
    const pw = spanW * (widthPct / 68)
    const px = side === 'left' ? w * bounds.leftRatio : w * bounds.rightRatio - pw
    const py = h * bounds.topRatio
    const ph = Math.max(12, h * bounds.bottomRatio - py)
    const folds = Math.max(3, Math.round(widthPct / 6))
    const waveAmp = Math.max(2, h * 0.014)
    const patternObj = state.pattern > 0 ? this._getPattern(ctx, state.pattern) : null
    const brightRgb = lighting.curtainBrightTint || [255, 245, 222]
    const shadowRgb = lighting.curtainShadowTint || [30, 22, 13]

    ctx.save()
    this._applyHighQualitySmoothing(ctx)
    this._clipSmoothWaveRect(ctx, px, py, pw, ph, folds, waveAmp)

    // 整幅平滑底色
    ctx.fillStyle = state.color || '#ded2bc'
    ctx.fillRect(px, py, pw, ph + waveAmp)

    // 柔边拼色支持
    if (state.spliceMode === 'top_bottom' && state.spliceColor) {
      const bandH = Math.max(12, ph * 0.28)
      const bandY = py + ph - bandH
      ctx.fillStyle = hexToRgba(state.spliceColor, 0.90)
      ctx.fillRect(px, bandY, pw, bandH + waveAmp)
      const seam = ctx.createLinearGradient(0, bandY - 3, 0, bandY + 4)
      seam.addColorStop(0, 'rgba(255, 255, 255, 0)')
      seam.addColorStop(0.5, 'rgba(255, 252, 246, 0.24)')
      seam.addColorStop(1, 'rgba(28, 20, 14, 0)')
      ctx.fillStyle = seam
      ctx.fillRect(px, bandY - 3, pw, 7)
    } else if (state.spliceMode === 'left_right' && state.spliceColor) {
      const edgeW = Math.max(10, pw * 0.26)
      const edgeX = side === 'left' ? (px + pw - edgeW) : px
      ctx.fillStyle = hexToRgba(state.spliceColor, 0.90)
      ctx.fillRect(edgeX, py, edgeW, ph + waveAmp)
    }

    if (patternObj) {
      ctx.fillStyle = patternObj
      ctx.fillRect(px, py, pw, ph + waveAmp)
    }

    // 跨整幅连续平滑褶皱渐变（彻底去除 14px 阶梯矩形块）
    const pleatGrad = ctx.createLinearGradient(px, 0, px + pw, 0)
    const stops = Math.min(36, folds * 4)
    for (let i = 0; i <= stops; i++) {
      const t = i / stops
      const wave = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * folds)
      if (wave > 0.55) {
        pleatGrad.addColorStop(t, rgba(brightRgb, ((lighting.curtainBrightScale || 0.18) + 0.04) * (wave - 0.35)))
      } else {
        pleatGrad.addColorStop(t, rgba(shadowRgb, (lighting.curtainShadowScale || 0.34) * (0.85 - wave)))
      }
    }
    ctx.fillStyle = pleatGrad
    ctx.fillRect(px, py, pw, ph + waveAmp)

    // 顶部韩褶与下摆垂坠阴影
    const vert = ctx.createLinearGradient(0, py, 0, py + ph + waveAmp)
    vert.addColorStop(0, rgba(shadowRgb, 0.26))
    vert.addColorStop(0.16, 'rgba(24, 16, 12, 0)')
    vert.addColorStop(0.82, 'rgba(24, 16, 12, 0)')
    vert.addColorStop(1, rgba(shadowRgb, 0.20))
    ctx.fillStyle = vert
    ctx.fillRect(px, py, pw, ph + waveAmp)

    if (lighting.curtainAmbientDarken > 0) {
      ctx.fillStyle = rgba(shadowRgb, lighting.curtainAmbientDarken)
      ctx.fillRect(px, py, pw, ph + waveAmp)
    }
    ctx.restore()
  }

  _getPattern(ctx, patternIndex) {
    if (this.patterns.has(patternIndex)) return this.patterns.get(patternIndex)
    if (typeof wx === 'undefined' || typeof wx.createOffscreenCanvas !== 'function') return null
    try {
      const tile = wx.createOffscreenCanvas({ type: '2d', width: 24, height: 24 })
      const tctx = tile.getContext('2d')
      if (!tctx) return null
      if (patternIndex === 0) {
        tctx.fillStyle = 'rgba(255,255,255,0.18)'
        for (let y = 0; y < 24; y += 4) tctx.fillRect(0, y, 24, 1)
      } else if (patternIndex === 1) {
        tctx.fillStyle = 'rgba(255,255,255,0.34)'
        tctx.fillRect(10, 0, 2, 24)
      } else if (patternIndex === 2) {
        tctx.fillStyle = 'rgba(255,255,255,0.48)'
        tctx.beginPath()
        tctx.arc(6, 6, 1.8, 0, Math.PI * 2)
        tctx.arc(18, 18, 1.8, 0, Math.PI * 2)
        tctx.fill()
      } else if (patternIndex === 3) {
        tctx.fillStyle = 'rgba(255,255,255,0.32)'
        tctx.fillRect(0, 0, 2, 24)
        tctx.fillRect(0, 0, 24, 2)
      }
      const pat = ctx.createPattern(tile, 'repeat')
      this.patterns.set(patternIndex, pat)
      return pat
    } catch (_) {
      return null
    }
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
  }

  dispose() {
    this.patterns.clear()
    if (this.tintedCache) {
      this.tintedCache.forEach(item => {
        if (item && item.source) {
          item.source.width = 0
          item.source.height = 0
        }
      })
      this.tintedCache.clear()
    }
    if (this.bgCanvas) {
      this.bgCanvas.width = 0
      this.bgCanvas.height = 0
    }
    this.bgCanvas = null
    this.bgCtx = null
    if (this.canvas) {
      this.canvas.width = 0
      this.canvas.height = 0
    }
    this.canvas = null
    this.ctx = null
  }
}

module.exports = {
  TryonRenderer,
  DIRTY_BG,
  DIRTY_SCENE,
  DIRTY_ALL,
  parseHexColor,
  rgbToHsl,
  hslToRgb,
  tintTexturePixels
}
