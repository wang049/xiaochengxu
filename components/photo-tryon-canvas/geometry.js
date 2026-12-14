// components/photo-tryon-canvas/geometry.js
const DEG2RAD = Math.PI / 180

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v))
}

function easeOutCubic(t) {
  const p = 1 - clamp(t, 0, 1)
  return 1 - p * p * p
}

function computeCustomWindowBounds(windowRect) {
  const src = windowRect && typeof windowRect === 'object' ? windowRect : { x: 0.12, y: 0.08, w: 0.76, h: 0.82 }
  const w = clamp(Number.isFinite(Number(src.w)) ? Number(src.w) : 0.76, 0.24, 0.94)
  const h = clamp(Number.isFinite(Number(src.h)) ? Number(src.h) : 0.82, 0.24, 0.92)
  const x = clamp(Number.isFinite(Number(src.x)) ? Number(src.x) : (1 - w) / 2, 0.02, Math.max(0.02, 0.98 - w))
  const y = clamp(Number.isFinite(Number(src.y)) ? Number(src.y) : 0.08, 0.04, Math.max(0.04, 0.96 - h))
  const padX = Math.min(0.04, w * 0.06)
  const leftRatio = clamp(x - padX, 0.02, 0.70)
  const rightRatio = clamp(x + w + padX, leftRatio + 0.24, 0.98)
  const topRatio = clamp(y, 0.04, 0.60)
  const bottomRatio = clamp(y + h, topRatio + 0.24, 0.96)
  return {
    leftRatio: Number(leftRatio.toFixed(4)),
    rightRatio: Number(rightRatio.toFixed(4)),
    topRatio: Number(topRatio.toFixed(4)),
    bottomRatio: Number(bottomRatio.toFixed(4)),
    sheerTop: Number(clamp(topRatio + 0.01, 0.04, 0.62).toFixed(4)),
    sheerBottom: Number(clamp(bottomRatio - 0.015, topRatio + 0.20, 0.95).toFixed(4)),
    trackY: Number(clamp(topRatio - 0.014, 0.02, 0.58).toFixed(4)),
    trackX: Number(clamp(leftRatio - 0.02, 0.01, 0.68).toFixed(4)),
    trackW: Number(clamp(rightRatio - leftRatio + 0.04, 0.26, 0.98).toFixed(4)),
    windowRect: { x, y, w, h }
  }
}

/**
 * 计算单侧布帘的 3D 褶皱条带几何信息（纯函数，无 wx 依赖）
 * @param {Object} opts
 * @param {number} opts.widthPct    布帘占画布宽度百分比 (0..68)
 * @param {number} opts.side        'left' | 'right'
 * @param {number} opts.canvasW     画布逻辑宽 (px)
 * @param {number} opts.canvasH     画布逻辑高 (px)
 * @param {number} opts.viewAngle   观察角度 (-18 | 0 | 18)
 * @param {number} opts.opening     开合度 (0..80)，影响褶皱深度
 * @param {boolean} opts.highQuality 静止高画质 / 拖动快速模式
 * @param {number} opts.topRatio    顶部挂点相对画布高度比例 (默认 0.10)
 * @param {number} opts.bottomRatio 底部落点相对画布高度比例 (默认 0.86)
 * @param {number} opts.leftRatio   窗洞左侧挂载比例 (默认 0.16)
 * @param {number} opts.rightRatio  窗洞右侧挂载比例 (默认 0.84)
 * @param {Object} opts.lightDir    主光源方向 { x, z }
 */
function computeCurtainStrips({
  widthPct,
  side,
  canvasW,
  canvasH,
  viewAngle = 0,
  opening = 36,
  highQuality = true,
  topRatio = 0.10,
  bottomRatio = 0.86,
  leftRatio = 0.16,
  rightRatio = 0.84,
  lightDir = null
}) {
  if (!widthPct || widthPct <= 0 || canvasW <= 0 || canvasH <= 0) return []

  const ridges = Math.max(2, Math.round(widthPct / 6))
  const perRidge = highQuality ? 12 : 6
  const maxStrips = highQuality ? 96 : 44
  const count = Math.min(maxStrips, ridges * perRidge)

  // 对齐原 WXSS 水平范围，同时支持不同窗型与自家窗户矩形自适应
  const safeLeft = clamp(Number.isFinite(leftRatio) ? leftRatio : 0.16, 0.01, 0.72)
  const safeRight = clamp(Number.isFinite(rightRatio) ? rightRatio : 0.84, safeLeft + 0.22, 0.99)
  const topY = canvasH * clamp(Number.isFinite(topRatio) ? topRatio : 0.10, 0.04, 0.60)
  const botY = canvasH * clamp(Number.isFinite(bottomRatio) ? bottomRatio : 0.86, 0.30, 0.96)
  const spanW = canvasW * (safeRight - safeLeft)
  const panelW = spanW * (widthPct / 68)
  const startX = side === 'left' ? (canvasW * safeLeft) : (canvasW * safeRight - panelW)

  const cx = canvasW / 2
  const cy = canvasH / 2
  const focal = Math.max(420, canvasW * 1.45) // 等效 perspective: 1100rpx
  const rad = viewAngle * DEG2RAD
  const cosT = Math.cos(rad)
  const sinT = Math.sin(rad)

  // 开合度越大（收拢越紧），波幅略深；下摆波浪与顶部韩褶随之联动
  const gatherRatio = clamp(opening, 0, 80) / 80
  const amplitude = 6 + gatherRatio * 6
  const baseZ = 10
  // 收柔底部波浪幅值，贴合真实高端记忆定型帘自然垂感（告别卡通大锯齿波浪）
  const hemAmp = Math.max(1.0, canvasH * (0.0055 + gatherRatio * 0.003))
  const topAmp = Math.max(0.6, canvasH * 0.0032)

  // 预计算 count + 1 个边界顶点
  const pts = new Array(count + 1)
  for (let i = 0; i <= count; i++) {
    const u = i / count
    const phase = 2 * Math.PI * ridges * u
    const pleatWave = 0.5 - 0.5 * Math.cos(phase) // 0=褶谷, 1=褶峰
    const edgeTaper = 0.72 + 0.28 * Math.sin(Math.PI * u)
    const worldX = (startX + u * panelW) - cx
    const worldZ = baseZ + amplitude * pleatWave

    // 下摆自然波浪轮廓（褶峰微向前下垂，褶谷微向内收）+ 顶部挂钩/韩褶微起伏
    const hemOffset = ((pleatWave - 0.5) * 1.65 + Math.sin(phase) * 0.35) * hemAmp * edgeTaper
    const topOffset = (0.5 - pleatWave) * topAmp * edgeTaper

    const rx = worldX * cosT + worldZ * sinT
    const rz = -worldX * sinT + worldZ * cosT
    const scale = focal / Math.max(60, focal - rz)

    pts[i] = {
      x: cx + rx * scale,
      topY: cy + (topY + topOffset - cy) * scale,
      botY: cy + (botY + hemOffset - cy) * scale,
      hemOffset,
      topOffset,
      z: rz
    }
  }

  // 主光源方向（默认右上偏前，支持随日/午/夜光照氛围动态联动）
  const rawLx = lightDir && Number.isFinite(lightDir.x) ? lightDir.x : 0.52
  const rawLz = lightDir && Number.isFinite(lightDir.z) ? lightDir.z : 0.85
  const lightNorm = Math.hypot(rawLx, rawLz) || 1
  const lx = rawLx / lightNorm
  const lz = rawLz / lightNorm

  const strips = new Array(count)
  for (let i = 0; i < count; i++) {
    const p0 = pts[i]
    const p1 = pts[i + 1]
    const uMid = (i + 0.5) / count
    const phaseMid = 2 * Math.PI * ridges * uMid

    // 褶皱斜率导数推算法线；pleatDepth: 0=褶峰(亮), 1=褶谷(暗/AO)
    const slope = Math.sin(phaseMid) * 0.85
    const invLen = 1 / Math.hypot(slope, 1)
    const nx = -slope * invLen
    const nz = invLen
    const light = clamp(nx * lx + nz * lz - 0.55, -1, 1)
    const pleatDepth = clamp(0.5 + 0.5 * Math.cos(phaseMid), 0, 1)

    const dx = Math.min(p0.x, p1.x)
    const dw = Math.abs(p1.x - p0.x)
    const dy = (p0.topY + p1.topY) * 0.5
    const dh = Math.max(1, (p0.botY + p1.botY) * 0.5 - dy)

    strips[i] = {
      u0: i / count,
      u1: (i + 1) / count,
      dx,
      dy,
      dw,
      dh,
      depth: (p0.z + p1.z) * 0.5,
      light,
      pleatDepth,
      phase: phaseMid,
      hemOffset: (p0.hemOffset + p1.hemOffset) * 0.5,
      topOffset: (p0.topOffset + p1.topOffset) * 0.5
    }
  }

  // 非零视角下按深度从远到近排序（画家算法）
  if (Math.abs(viewAngle) > 0.5) {
    strips.sort((a, b) => a.depth - b.depth)
  }
  return strips
}

/**
 * 画布手势滑动换算为开合度/升降比例 (0..80，纯函数)
 * - 卷帘模式 (isRoller=true): 上滑 (deltaY<0) 收起卷帘 → opening 增大；下滑 (deltaY>0) 放低卷帘 → opening 减小
 * - 布帘模式 (isRoller=false): 左右滑动拉合布帘；双开时根据起始半区方向直觉拉合
 */
function computeGestureOpening({
  startOpening = 36,
  deltaX = 0,
  deltaY = 0,
  width = 360,
  height = 220,
  isRoller = false,
  layout = 0,
  startX = null
} = {}) {
  const base = clamp(Number.isFinite(Number(startOpening)) ? Number(startOpening) : 36, 0, 80)
  if (isRoller) {
    const spanY = Math.max(80, (Number(height) || 220) * 0.65)
    const deltaOpening = (-Number(deltaY || 0) / spanY) * 80
    return Math.round(clamp(base + deltaOpening, 0, 80))
  }
  const safeW = Math.max(80, Number(width) || 360)
  const spanX = safeW * 0.52
  let dir = 1
  if (layout === 1) {
    // 靠左收拢：向左划收拢（opening 增大）
    dir = -1
  } else if (layout === 0 && Number.isFinite(Number(startX))) {
    // 双开：在左半边向左划开、在右半边向右划开
    dir = Number(startX) < safeW * 0.5 ? -1 : 1
  }
  const deltaOpening = (Number(deltaX || 0) * dir / spanX) * 80
  return Math.round(clamp(base + deltaOpening, 0, 80))
}

/**
 * 计算实时遮光率驱动的室内暗度与窗缝漏光系数（纯函数）
 */
function computeShadingAtmosphere({
  shadingRatio = 0.85,
  opening = 36,
  fabric = true,
  sheer = true,
  isRoller = false,
  layout = 0,
  lightingId = 'daylight'
} = {}) {
  const safeShading = clamp(Number.isFinite(Number(shadingRatio)) ? Number(shadingRatio) : 0.85, 0.15, 0.98)
  const safeOpening = clamp(Number.isFinite(Number(opening)) ? Number(opening) : 36, 0, 80)
  let coverRatio = 0
  if (!fabric) {
    coverRatio = sheer ? 0.18 : 0
  } else if (isRoller) {
    coverRatio = clamp((100 - safeOpening) / 100, 0.14, 1)
  } else if (layout === 3) {
    coverRatio = 1
  } else {
    coverRatio = clamp((100 - safeOpening) / 100, 0.16, 1)
  }
  const effectiveShading = clamp(coverRatio * safeShading, 0, 0.98)
  const lightMul = lightingId === 'afternoon' ? 0.62 : lightingId === 'night' ? 0.18 : 0.56
  const roomDimAlpha = Number(clamp(effectiveShading * lightMul, 0, 0.58).toFixed(3))
  const windowGlowScale = Number(clamp(1 - effectiveShading * 0.88, 0.08, 1).toFixed(3))
  const edgeLeakAlpha = Number(clamp((1 - safeShading * 0.82) * coverRatio * (lightingId === 'night' ? 0.12 : 0.36), 0.02, 0.42).toFixed(3))
  return {
    coverRatio: Number(coverRatio.toFixed(3)),
    effectiveShading: Number(effectiveShading.toFixed(3)),
    roomDimAlpha,
    windowGlowScale,
    edgeLeakAlpha
  }
}

module.exports = {
  clamp,
  easeOutCubic,
  computeCustomWindowBounds,
  computeCurtainStrips,
  computeGestureOpening,
  computeShadingAtmosphere
}
