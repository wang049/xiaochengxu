// components/photo-tryon-canvas/renderer.js
const { computeCurtainStrips } = require('./geometry.js')
const { cropRectToPixels } = require('../../data/fabric-crop.js')

const DIRTY_BG = 1 << 0
const DIRTY_SCENE = 1 << 1
const DIRTY_ALL = DIRTY_BG | DIRTY_SCENE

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
  }

  resize(width, height, dpr) {
    this.width = width
    this.height = height
    this.dpr = dpr
    this.canvas.width = Math.max(1, Math.round(width * dpr))
    this.canvas.height = Math.max(1, Math.round(height * dpr))
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this._initBgCache()
  }

  _initBgCache() {
    if (typeof wx !== 'undefined' && typeof wx.createOffscreenCanvas === 'function') {
      try {
        const w = Math.max(1, Math.round(this.width * this.dpr))
        const h = Math.max(1, Math.round(this.height * this.dpr))
        this.bgCanvas = wx.createOffscreenCanvas({ type: '2d', width: w, height: h })
        this.bgCtx = this.bgCanvas.getContext('2d')
        if (this.bgCtx) this.bgCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
        return
      } catch (_) { /* 不支持则回退主画布直绘 */ }
    }
    this.bgCanvas = null
    this.bgCtx = null
  }

  render(state, dirtyFlags = DIRTY_ALL) {
    const { ctx, width: w, height: h } = this
    if (!ctx || w <= 0 || h <= 0) return

    ctx.save()
    ctx.clearRect(0, 0, w, h)

    // Layer 1~4: 静态房间 + 窗框 + 轨道（命中离屏缓存直接贴图）
    if (this.bgCanvas && this.bgCtx) {
      if (dirtyFlags & DIRTY_BG) {
        this.bgCtx.clearRect(0, 0, w, h)
        this._drawRoomAndWindow(this.bgCtx, state)
      }
      ctx.drawImage(this.bgCanvas, 0, 0, w, h)
    } else {
      this._drawRoomAndWindow(ctx, state)
    }

    // Layer 5: 内层窗纱
    if (state.sheer) {
      this._drawSheer(ctx, state)
    }

    // Layer 6: 外层布帘（照片 3D 切片 或 2D 示意）
    if (state.fabric) {
      if (state.left > 0) this._drawCurtainPanel(ctx, state, 'left', state.left)
      if (state.right > 0) this._drawCurtainPanel(ctx, state, 'right', state.right)
    }

    ctx.restore()
  }

  _drawRoomAndWindow(ctx, state) {
    const { width: w, height: h } = this
    const room = state.room || { wall: '#e9dbc8', floor: '#c6a786' }

    // 1. 墙面底色 + 径向暖光 + 斜向暗角
    ctx.fillStyle = room.wall
    ctx.fillRect(0, 0, w, h)

    const rad = ctx.createRadialGradient(w * 0.57, h * 0.44, 0, w * 0.57, h * 0.44, w * 0.67)
    rad.addColorStop(0, 'rgba(255, 253, 243, 0.71)')
    rad.addColorStop(1, 'rgba(255, 253, 243, 0)')
    ctx.fillStyle = rad
    ctx.fillRect(0, 0, w, h)

    const wallShade = ctx.createLinearGradient(0, 0, w * 0.65, h * 0.55)
    wallShade.addColorStop(0, 'rgba(64, 49, 37, 0.19)')
    wallShade.addColorStop(1, 'rgba(64, 49, 37, 0)')
    ctx.fillStyle = wallShade
    ctx.fillRect(0, 0, w, h)

    // 2. 地板（bottom 19%）
    const floorY = h * 0.81
    const floorH = h * 0.19
    ctx.fillStyle = room.floor
    ctx.fillRect(0, floorY, w, floorH)
    const floorGrad = ctx.createLinearGradient(0, floorY, 0, floorY + floorH * 0.65)
    floorGrad.addColorStop(0, 'rgba(57, 44, 35, 0.35)')
    floorGrad.addColorStop(1, 'rgba(57, 44, 35, 0)')
    ctx.fillStyle = floorGrad
    ctx.fillRect(0, floorY, w, floorH)

    // 3. 窗框（带轻微视角水平位移）
    const shiftX = (state.currentAngle || 0) * -0.45
    const wx = w * 0.23 + shiftX
    const wy = h * 0.14
    const ww = w * 0.54
    const wh = h * 0.64

    ctx.save()
    ctx.shadowColor = 'rgba(75, 57, 46, 0.28)'
    ctx.shadowBlur = 8
    ctx.shadowOffsetY = 2
    const sky = ctx.createLinearGradient(wx, wy, wx + ww * 0.4, wy + wh)
    sky.addColorStop(0, '#c2d0d6')
    sky.addColorStop(0.61, '#edf1e6')
    sky.addColorStop(1, '#a5af92')
    ctx.fillStyle = sky
    ctx.fillRect(wx, wy, ww, wh)
    ctx.restore()

    // 中梃与窗框边框
    ctx.fillStyle = '#faf2e6'
    ctx.fillRect(wx + ww * 0.49, wy, 3.5, wh)
    ctx.strokeStyle = '#f6f0e8'
    ctx.lineWidth = 4.5
    ctx.strokeRect(wx + 2.25, wy + 2.25, ww - 4.5, wh - 4.5)

    // 4. 窗帘轨道（top 9%, left/right 14%）
    const tx = w * 0.14 + shiftX * 0.6
    const ty = h * 0.09
    const tw = w * 0.72
    const th = Math.max(4, h * 0.02)
    const trackGrad = ctx.createLinearGradient(0, ty, 0, ty + th)
    trackGrad.addColorStop(0, '#a1907e')
    trackGrad.addColorStop(1, '#5a493c')
    ctx.save()
    ctx.shadowColor = 'rgba(82, 59, 46, 0.32)'
    ctx.shadowBlur = 4
    ctx.shadowOffsetY = 2
    ctx.fillStyle = trackGrad
    this._roundRect(ctx, tx, ty, tw, th, th / 2)
    ctx.fill()
    ctx.restore()
  }

  _drawSheer(ctx, state) {
    const { width: w, height: h } = this
    const sx = w * 0.20 + (state.currentAngle || 0) * -0.25
    const sy = h * 0.11
    const sw = w * 0.60
    const sh = h * 0.71

    ctx.save()
    this._roundRect(ctx, sx, sy, sw, sh, 4)
    ctx.clip()
    ctx.fillStyle = state.sheerColor || 'rgba(255,251,245,.71)'
    ctx.fillRect(sx, sy, sw, sh)

    // 竖向柔和褶皱 + 纱纹（plain / stripe / woven）
    const step = state.sheerTexture === 'stripe' ? 15 : 12
    for (let x = sx; x < sx + sw; x += step) {
      const g = ctx.createLinearGradient(x, 0, x + step, 0)
      g.addColorStop(0, 'rgba(107, 89, 73, 0.14)')
      g.addColorStop(0.35, 'rgba(255, 254, 250, 0.62)')
      g.addColorStop(0.65, 'rgba(255, 254, 250, 0)')
      g.addColorStop(1, 'rgba(107, 89, 73, 0.14)')
      ctx.fillStyle = g
      ctx.fillRect(x, sy, step, sh)
    }
    if (state.sheerTexture === 'woven') {
      ctx.fillStyle = 'rgba(110, 98, 82, 0.10)'
      for (let y = sy; y < sy + sh; y += 3) ctx.fillRect(sx, y, sw, 1)
    }
    ctx.restore()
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
    const strips = computeCurtainStrips({
      widthPct,
      side,
      canvasW: this.width,
      canvasH: this.height,
      viewAngle: state.currentAngle || 0,
      opening: state.opening,
      highQuality: !state.isDragging && !state.animating
    })
    if (!strips.length) return

    // 仅在用户主动选择非素色花样时叠加纹样，避免给真实布纹硬加横条线
    const patternObj = state.pattern > 0 ? this._getPattern(ctx, state.pattern) : null
    const imgW = tex.width
    const imgH = tex.height
    const crop = cropRectToPixels(state.fabricCrop, imgW, imgH)
    // 默认关闭（0）导致真实布料发灰的纯色覆盖罩；仅在显式开启叠色试染时生效
    const rawTint = Number(state.tintStrength)
    const tintStrength = Number.isFinite(rawTint) && rawTint > 0 ? Math.min(0.28, rawTint) : 0

    for (let i = 0; i < strips.length; i++) {
      const s = strips[i]
      const sx = crop.sx + s.u0 * crop.sw
      const sw = Math.max(1, (s.u1 - s.u0) * crop.sw)
      const dw = s.dw + 0.65 // 亚像素抗锯齿防白缝

      // 1) 切片纹理（严格采样裁剪后的纯布料区域）
      ctx.drawImage(tex.source, sx, crop.sy, sw, crop.sh, s.dx, s.dy, dw, s.dh)

      // 2) 可选叠色试染（默认关闭，保留实拍布料真实色彩与肌理）
      if (tintStrength > 0 && state.color) {
        ctx.save()
        ctx.globalAlpha = tintStrength
        ctx.fillStyle = state.color
        ctx.fillRect(s.dx, s.dy, dw, s.dh)
        ctx.restore()
      }

      // 3) 花样纹理叠加（仅非素色）
      if (patternObj) {
        ctx.fillStyle = patternObj
        ctx.fillRect(s.dx, s.dy, dw, s.dh)
      }

      // 4) 自然褶皱漫反射明暗 + 上下垂坠阴影
      if (s.light < 0) {
        ctx.fillStyle = `rgba(24, 18, 13, ${(Math.abs(s.light) * 0.34).toFixed(3)})`
        ctx.fillRect(s.dx, s.dy, dw, s.dh)
      } else if (s.light > 0) {
        ctx.fillStyle = `rgba(255, 248, 232, ${(s.light * 0.14).toFixed(3)})`
        ctx.fillRect(s.dx, s.dy, dw, s.dh)
      }

      const ao = ctx.createLinearGradient(0, s.dy, 0, s.dy + s.dh)
      ao.addColorStop(0, 'rgba(22, 15, 12, 0.28)')
      ao.addColorStop(0.18, 'rgba(22, 15, 12, 0)')
      ao.addColorStop(0.78, 'rgba(28, 18, 14, 0)')
      ao.addColorStop(1, 'rgba(28, 18, 14, 0.22)')
      ctx.fillStyle = ao
      ctx.fillRect(s.dx, s.dy, dw, s.dh)
    }
  }

  _drawSchematicCurtain(ctx, state, side, widthPct) {
    const { width: w, height: h } = this
    const pw = w * (widthPct / 100)
    const px = side === 'left' ? w * 0.16 : w * 0.84 - pw
    const py = h * 0.10
    const ph = h * 0.76

    ctx.save()
    ctx.shadowColor = 'rgba(40, 27, 22, 0.36)'
    ctx.shadowBlur = 7
    ctx.shadowOffsetX = 1.5
    ctx.shadowOffsetY = 2.5
    this._roundRect(ctx, px, py, pw, ph, 5)
    ctx.fillStyle = state.color
    ctx.fill()
    ctx.restore()

    ctx.save()
    this._roundRect(ctx, px, py, pw, ph, 5)
    ctx.clip()

    const patternObj = this._getPattern(ctx, state.pattern)
    if (patternObj) {
      ctx.fillStyle = patternObj
      ctx.fillRect(px, py, pw, ph)
    }

    // 2D 示意垂直褶皱（对齐原 .pair-folds）
    const foldW = 14
    for (let x = px; x < px + pw; x += foldW) {
      const g = ctx.createLinearGradient(x, 0, x + foldW, 0)
      g.addColorStop(0, 'rgba(32, 22, 15, 0.38)')
      g.addColorStop(0.4, 'rgba(255, 245, 222, 0.24)')
      g.addColorStop(0.75, 'rgba(255, 248, 236, 0)')
      g.addColorStop(1, 'rgba(30, 22, 13, 0.34)')
      ctx.fillStyle = g
      ctx.fillRect(x, py, foldW, ph)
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

module.exports = { TryonRenderer, DIRTY_BG, DIRTY_SCENE, DIRTY_ALL }
