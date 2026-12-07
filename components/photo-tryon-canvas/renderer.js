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

function hexToRgba(hex, alpha = 1) {
  const a = Math.max(0, Math.min(1, Number(alpha) || 0))
  const clean = String(hex || '').trim().replace(/^#/, '')
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16)
    const g = parseInt(clean.slice(2, 4), 16)
    const b = parseInt(clean.slice(4, 6), 16)
    return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`
  }
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16)
    const g = parseInt(clean[1] + clean[1], 16)
    const b = parseInt(clean[2] + clean[2], 16)
    return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`
  }
  return `rgba(107, 80, 64, ${a.toFixed(3)})`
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

    // 默认 hidden_track：暗轨韩褶（隐形窗帘盒 + 内凹轨道深影）
    const boxH = Math.max(10, h * 0.046)
    const boxY = Math.max(0, h * bounds.topRatio - boxH * 0.88)
    const bx = tx - 4
    const bw = tw + 8
    ctx.save()
    ctx.fillStyle = lighting.id === 'night' ? '#bab2a8' : (ws.wall || '#ebe0d0')
    ctx.fillRect(bx, boxY, bw, boxH * 0.72)
    // 窗帘盒底部暗槽阴影
    const recessGrad = ctx.createLinearGradient(0, boxY + boxH * 0.65, 0, boxY + boxH + 4)
    recessGrad.addColorStop(0, 'rgba(32, 24, 18, 0.52)')
    recessGrad.addColorStop(1, 'rgba(32, 24, 18, 0)')
    ctx.fillStyle = recessGrad
    ctx.fillRect(bx + 2, boxY + boxH * 0.65, bw - 4, boxH * 0.35 + 4)
    // 暗轨细金属线
    ctx.fillStyle = 'rgba(72, 60, 50, 0.55)'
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

    // 2. 卷帘织物主体（优先真实布纹裁剪采样，否则使用主色调）
    const tex = state.textureEntry
    if (tex && tex.source) {
      const crop = cropRectToPixels(state.fabricCrop, tex.width, tex.height)
      const sampleH = Math.max(1, crop.sh * coverRatio)
      ctx.drawImage(tex.source, crop.sx, crop.sy, crop.sw, sampleH, rx, topY, rw, dropH)
      const rawTint = Number(state.tintStrength)
      const tintStrength = Number.isFinite(rawTint) && rawTint > 0 ? Math.min(0.28, rawTint) : 0
      if (tintStrength > 0 && state.color) {
        ctx.fillStyle = hexToRgba(state.color, tintStrength)
        ctx.fillRect(rx, topY, rw, dropH)
      }
    } else {
      ctx.fillStyle = state.color || '#6a859e'
      ctx.fillRect(rx, topY, rw, dropH)
    }

    // 2.5 拼接撞色支持（卷帘同样支持上下拼色/左右拼边）
    if (state.spliceMode === 'top_bottom' && state.spliceColor && dropH > 24) {
      const bandH = Math.max(10, dropH * 0.28)
      ctx.fillStyle = hexToRgba(state.spliceColor, 0.82)
      ctx.fillRect(rx, botY - bandH, rw, bandH)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.26)'
      ctx.fillRect(rx, botY - bandH, rw, 1.5)
    } else if (state.spliceMode === 'left_right' && state.spliceColor && rw > 30) {
      const edgeW = Math.max(8, rw * 0.16)
      ctx.fillStyle = hexToRgba(state.spliceColor, 0.82)
      ctx.fillRect(rx, topY, edgeW, dropH)
      ctx.fillRect(rx + rw - edgeW, topY, edgeW, dropH)
    }

    // 3. 卷帘横向微纹理与百叶/织物平展张力明暗
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)'
    const slatStep = 8
    for (let y = topY + slatStep; y < botY - 4; y += slatStep) {
      ctx.fillRect(rx, y, rw, 1)
    }
    const vertShade = ctx.createLinearGradient(0, topY, 0, botY)
    vertShade.addColorStop(0, rgba(shadowRgb, 0.28))
    vertShade.addColorStop(0.12, 'rgba(0, 0, 0, 0)')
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
    // 分条带绘制轻盈窗纱（优先使用店内真实纱帘跨款纹理，否则程序化柔纱）
    const sheerTex = state.sheerTextureEntry
    const step = state.sheerTexture === 'stripe' ? 14 : 11
    const baseColor = state.sheerColor || 'rgba(255,251,245,.71)'
    const waveAmp = Math.max(1.5, h * 0.008)
    let idx = 0
    for (let x = sx; x < sx + sw; x += step) {
      const bw = Math.min(step + 0.6, sx + sw - x)
      const wave = Math.sin(idx * 1.35) * waveAmp
      const stripH = Math.max(8, sh + wave)

      if (sheerTex && sheerTex.source) {
        const u0 = (x - sx) / Math.max(1, sw)
        const u1 = Math.min(1, (x + bw - sx) / Math.max(1, sw))
        const texW = Math.max(1, sheerTex.width || 100)
        const texH = Math.max(1, sheerTex.height || 100)
        ctx.save()
        ctx.globalAlpha = lighting.id === 'night' ? 0.62 : 0.72
        ctx.drawImage(sheerTex.source, u0 * texW, 0, Math.max(1, (u1 - u0) * texW), texH, x, sy, bw, stripH)
        ctx.restore()
      } else {
        ctx.fillStyle = baseColor
        ctx.fillRect(x, sy, bw, stripH)
      }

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

      // 2.5) 拼接撞色（上下拼色 / 左右拼边，叠加在褶皱明暗之下保持立体垂感）
      if (state.spliceMode === 'top_bottom' && state.spliceColor) {
        const bandH = Math.max(10, s.dh * 0.28)
        ctx.fillStyle = hexToRgba(state.spliceColor, 0.80)
        ctx.fillRect(s.dx, s.dy + s.dh - bandH, dw, bandH)
        ctx.fillStyle = 'rgba(255, 255, 255, 0.26)'
        ctx.fillRect(s.dx, s.dy + s.dh - bandH, dw, 1.5)
      } else if (state.spliceMode === 'left_right' && state.spliceColor) {
        const uMid = (s.u0 + s.u1) * 0.5
        const isEdge = side === 'left' ? uMid >= 0.74 : uMid <= 0.26
        if (isEdge) {
          ctx.fillStyle = hexToRgba(state.spliceColor, 0.82)
          ctx.fillRect(s.dx, s.dy, dw, s.dh)
        }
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

      // 5) 顶部韩褶/挂法投影 + 下摆自然垂坠阴影（按褶谷深度与挂法动态变化）
      const pinchBoost = state.mountStyle === 'hidden_track' ? 0.07 : 0
      const topPinchAlpha = 0.16 + pleatDepth * 0.24 + pinchBoost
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
        ctx.fillStyle = rgba(shadowRgb, state.mountStyle === 'hidden_track' ? 0.30 : 0.20)
        ctx.fillRect(s.dx, s.dy, dw, Math.max(3, s.dh * 0.05))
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

      if (state.spliceMode === 'top_bottom' && state.spliceColor) {
        const bandH = Math.max(10, stripH * 0.28)
        ctx.fillStyle = hexToRgba(state.spliceColor, 0.88)
        ctx.fillRect(x, py + stripH - bandH, bw, bandH)
        ctx.fillStyle = 'rgba(255, 255, 255, 0.26)'
        ctx.fillRect(x, py + stripH - bandH, bw, 1.5)
      } else if (state.spliceMode === 'left_right' && state.spliceColor) {
        const uMid = (x + bw * 0.5 - px) / Math.max(1, pw)
        const isEdge = side === 'left' ? uMid >= 0.74 : uMid <= 0.26
        if (isEdge) {
          ctx.fillStyle = hexToRgba(state.spliceColor, 0.88)
          ctx.fillRect(x, py, bw, stripH)
        }
      }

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
