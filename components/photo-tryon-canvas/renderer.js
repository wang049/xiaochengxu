// components/photo-tryon-canvas/renderer.js
const { computeCurtainStrips, computeCustomWindowBounds } = require('./geometry.js')
const { cropRectToPixels } = require('../../data/fabric-crop.js')
const { windowScenes, lightingModes } = require('../../data/curtains.js')

const DIRTY_BG = 1 << 0
const DIRTY_SCENE = 1 << 1
const DIRTY_ALL = DIRTY_BG | DIRTY_SCENE

function rgba(rgb, alpha) {
  const a = Math.max(0, Math.min(1, Number(alpha) || 0))
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a.toFixed(3)})`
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
    ctx.clearRect(0, 0, w, h)

    // Layer 1~4: 静态房间 + 多窗型结构 + 光照氛围 + 轨道（命中离屏缓存直接贴图）
    if (this.bgCanvas && this.bgCtx) {
      if (dirtyFlags & DIRTY_BG) {
        this.bgCtx.clearRect(0, 0, w, h)
        this._drawRoomAndWindow(this.bgCtx, state)
      }
      ctx.drawImage(this.bgCanvas, 0, 0, w, h)
    } else {
      this._drawRoomAndWindow(ctx, state)
    }

    // Layer 5: 内层窗纱（含窗洞逆光柔光漫射与下摆柔波）
    if (state.sheer) {
      this._drawSheer(ctx, state)
    }

    // Layer 5.5: 布帘墙面侧投影与地面/台面柔边落地投影
    if (state.fabric && (state.left > 0 || state.right > 0)) {
      this._drawCastShadows(ctx, state)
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
    const ws = this._resolveWindowScene(state)
    const lighting = this._resolveLighting(state)
    const bounds = this._resolveCurtainBounds(state, ws)
    const angle = state.currentAngle || 0
    const shiftX = angle * -0.45

    // 自家窗户实景照片模式：铺满顾客上传的窗户底图 + 光照氛围联动 + 窗洞轨道
    if (ws.isCustomPhoto && state && state.bgPhotoEntry && state.bgPhotoEntry.source) {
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
      this._drawTrack(ctx, w * bounds.trackX + shiftX * 0.4, h * bounds.trackY, w * bounds.trackW, Math.max(4, h * 0.018), lighting)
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

    // 4. 窗帘轨道 + 两端堵头（随窗型 trackY 自适应）
    const tx = w * bounds.trackX + shiftX * 0.6
    const ty = h * bounds.trackY
    const tw = w * bounds.trackW
    const th = Math.max(4, h * 0.02)
    this._drawTrack(ctx, tx, ty, tw, th, lighting)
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
    // 分条带绘制轻盈窗纱，带自然下摆微波浪
    const step = state.sheerTexture === 'stripe' ? 14 : 11
    const baseColor = state.sheerColor || 'rgba(255,251,245,.71)'
    const waveAmp = Math.max(1.5, h * 0.008)
    let idx = 0
    for (let x = sx; x < sx + sw; x += step) {
      const bw = Math.min(step + 0.6, sx + sw - x)
      const wave = Math.sin(idx * 1.35) * waveAmp
      const stripH = Math.max(8, sh + wave)

      ctx.fillStyle = baseColor
      ctx.fillRect(x, sy, bw, stripH)

      const g = ctx.createLinearGradient(x, 0, x + step, 0)
      g.addColorStop(0, lighting.id === 'night' ? 'rgba(32, 30, 38, 0.22)' : 'rgba(107, 89, 73, 0.13)')
      g.addColorStop(0.38, lighting.id === 'night' ? 'rgba(230, 224, 214, 0.24)' : 'rgba(255, 254, 250, 0.62)')
      g.addColorStop(0.68, 'rgba(255, 254, 250, 0)')
      g.addColorStop(1, lighting.id === 'night' ? 'rgba(32, 30, 38, 0.22)' : 'rgba(107, 89, 73, 0.13)')
      ctx.fillStyle = g
      ctx.fillRect(x, sy, bw, stripH)
      idx++
    }

    // 窗洞逆光区柔光漫射，拉开窗纱轻透层次
    const wx = w * rect.x + shiftX * 1.4
    const ww = w * rect.w
    const glow = ctx.createRadialGradient(wx + ww * 0.5, sy + sh * 0.42, 0, wx + ww * 0.5, sy + sh * 0.42, ww * 0.62)
    glow.addColorStop(0, lighting.sheerBacklight || 'rgba(255, 254, 248, 0.48)')
    glow.addColorStop(1, 'rgba(255, 254, 248, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(sx, sy, sw, sh)

    // 细织纱横纹
    if (state.sheerTexture === 'woven') {
      ctx.fillStyle = lighting.id === 'night' ? 'rgba(70, 66, 64, 0.12)' : 'rgba(110, 98, 82, 0.09)'
      for (let y = sy; y < sy + sh; y += 3) ctx.fillRect(sx, y, sw, 1)
    }

    // 顶部轨道下柔和挂钩微影
    const topFade = ctx.createLinearGradient(0, sy, 0, sy + Math.max(10, sh * 0.10))
    topFade.addColorStop(0, 'rgba(42, 32, 24, 0.18)')
    topFade.addColorStop(1, 'rgba(42, 32, 24, 0)')
    ctx.fillStyle = topFade
    ctx.fillRect(sx, sy, sw, Math.max(10, sh * 0.10))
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

    // 仅在用户主动选择非素色花样时叠加纹样，避免给真实布纹硬加横条线
    const patternObj = state.pattern > 0 ? this._getPattern(ctx, state.pattern) : null
    const imgW = tex.width
    const imgH = tex.height
    const crop = cropRectToPixels(state.fabricCrop, imgW, imgH)
    // 默认关闭（0）导致真实布料发灰的纯色覆盖罩；仅在显式开启叠色试染时生效
    const rawTint = Number(state.tintStrength)
    const tintStrength = Number.isFinite(rawTint) && rawTint > 0 ? Math.min(0.28, rawTint) : 0

    const brightRgb = lighting.curtainBrightTint || [255, 248, 232]
    const brightScale = lighting.curtainBrightScale || 0.16
    const shadowRgb = lighting.curtainShadowTint || [24, 18, 13]
    const shadowScale = lighting.curtainShadowScale || 0.34
    const ambientDarken = lighting.curtainAmbientDarken || 0

    for (let i = 0; i < strips.length; i++) {
      const s = strips[i]
      const sx = crop.sx + s.u0 * crop.sw
      const sw = Math.max(1, (s.u1 - s.u0) * crop.sw)
      const dw = s.dw + 0.65 // 亚像素抗锯齿防白缝
      const pleatDepth = Number.isFinite(s.pleatDepth) ? s.pleatDepth : 0.5

      // 1) 切片纹理（严格采样裁剪后的纯布料区域，贴合波浪下摆与顶部韩褶）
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

      // 4) 褶峰微高光 + 褶谷柔和环境遮蔽（AO）+ 光照氛围明暗对比
      if (ambientDarken > 0) {
        ctx.fillStyle = rgba(shadowRgb, ambientDarken * (0.68 + pleatDepth * 0.45))
        ctx.fillRect(s.dx, s.dy, dw, s.dh)
      }

      const valleyAo = Math.pow(pleatDepth, 1.6) * (shadowScale * 0.55)
      if (s.light < 0 || valleyAo > 0.02) {
        const darkAlpha = Math.min(0.62, (s.light < 0 ? Math.abs(s.light) * shadowScale : 0) + valleyAo)
        ctx.fillStyle = rgba(shadowRgb, darkAlpha)
        ctx.fillRect(s.dx, s.dy, dw, s.dh)
      }
      if (s.light > 0) {
        const crestBoost = 1 - pleatDepth * 0.45
        ctx.fillStyle = rgba(brightRgb, s.light * brightScale * crestBoost)
        ctx.fillRect(s.dx, s.dy, dw, s.dh)
      }

      // 5) 顶部韩褶/挂法投影 + 下摆自然垂坠阴影（按褶谷深度动态变化）
      const topPinchAlpha = 0.16 + pleatDepth * 0.24
      const hemDropAlpha = 0.12 + pleatDepth * 0.14
      const ao = ctx.createLinearGradient(0, s.dy, 0, s.dy + s.dh)
      ao.addColorStop(0, rgba(shadowRgb, topPinchAlpha))
      ao.addColorStop(0.14, rgba(shadowRgb, pleatDepth * 0.07))
      ao.addColorStop(0.24, 'rgba(22, 15, 12, 0)')
      ao.addColorStop(0.80, 'rgba(28, 18, 14, 0)')
      ao.addColorStop(1, rgba(shadowRgb, hemDropAlpha))
      ctx.fillStyle = ao
      ctx.fillRect(s.dx, s.dy, dw, s.dh)

      // 顶部挂钩/韩褶折头微阴影细节
      if (pleatDepth > 0.72) {
        ctx.fillStyle = rgba(shadowRgb, 0.22)
        ctx.fillRect(s.dx, s.dy, dw, Math.max(3, s.dh * 0.045))
      }
    }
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
    const foldW = 14
    const waveAmp = Math.max(2, h * 0.014)
    const patternObj = state.pattern > 0 ? this._getPattern(ctx, state.pattern) : null
    const brightRgb = lighting.curtainBrightTint || [255, 245, 222]
    const shadowRgb = lighting.curtainShadowTint || [30, 22, 13]

    let idx = 0
    for (let x = px; x < px + pw; x += foldW) {
      const bw = Math.min(foldW + 0.5, px + pw - x)
      const wave = Math.sin(idx * 1.6) * waveAmp
      const stripH = Math.max(10, ph + wave)

      ctx.fillStyle = state.color || '#ded2bc'
      ctx.fillRect(x, py, bw, stripH)

      if (patternObj) {
        ctx.fillStyle = patternObj
        ctx.fillRect(x, py, bw, stripH)
      }

      const g = ctx.createLinearGradient(x, 0, x + foldW, 0)
      g.addColorStop(0, rgba(shadowRgb, lighting.curtainShadowScale || 0.36))
      g.addColorStop(0.4, rgba(brightRgb, (lighting.curtainBrightScale || 0.18) + 0.06))
      g.addColorStop(0.75, 'rgba(255, 248, 236, 0)')
      g.addColorStop(1, rgba(shadowRgb, (lighting.curtainShadowScale || 0.36) * 0.92))
      ctx.fillStyle = g
      ctx.fillRect(x, py, bw, stripH)

      // 顶部韩褶与下摆垂坠阴影
      const vert = ctx.createLinearGradient(0, py, 0, py + stripH)
      vert.addColorStop(0, rgba(shadowRgb, 0.28))
      vert.addColorStop(0.16, 'rgba(24, 16, 12, 0)')
      vert.addColorStop(0.82, 'rgba(24, 16, 12, 0)')
      vert.addColorStop(1, rgba(shadowRgb, 0.20))
      ctx.fillStyle = vert
      ctx.fillRect(x, py, bw, stripH)

      if (lighting.curtainAmbientDarken > 0) {
        ctx.fillStyle = rgba(shadowRgb, lighting.curtainAmbientDarken)
        ctx.fillRect(x, py, bw, stripH)
      }
      idx++
    }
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
