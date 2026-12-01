// components/photo-tryon-canvas/geometry.js
const DEG2RAD = Math.PI / 180

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v))
}

function easeOutCubic(t) {
  const p = 1 - clamp(t, 0, 1)
  return 1 - p * p * p
}

/**
 * 计算单侧布帘的 3D 褶皱条带几何信息（纯函数，无 wx 依赖）
 * @param {Object} opts
 * @param {number} opts.widthPct   布帘占画布宽度百分比 (0..68)
 * @param {number} opts.side       'left' | 'right'
 * @param {number} opts.canvasW    画布逻辑宽 (px)
 * @param {number} opts.canvasH    画布逻辑高 (px)
 * @param {number} opts.viewAngle  观察角度 (-18 | 0 | 18)
 * @param {number} opts.opening    开合度 (0..80)，影响褶皱深度
 * @param {boolean} opts.highQuality 静止高画质 / 拖动快速模式
 */
function computeCurtainStrips({ widthPct, side, canvasW, canvasH, viewAngle = 0, opening = 36, highQuality = true }) {
  if (!widthPct || widthPct <= 0 || canvasW <= 0 || canvasH <= 0) return []

  const ridges = Math.max(2, Math.round(widthPct / 6))
  const perRidge = highQuality ? 10 : 5
  const maxStrips = highQuality ? 72 : 36
  const count = Math.min(maxStrips, ridges * perRidge)

  // 对齐原 WXSS: top:10%, bottom:14%, left/right:16%
  const marginX = canvasW * 0.16
  const topY = canvasH * 0.10
  const botY = canvasH * 0.86
  const panelW = canvasW * (widthPct / 100)
  const startX = side === 'left' ? marginX : (canvasW - marginX - panelW)

  const cx = canvasW / 2
  const cy = canvasH / 2
  const focal = Math.max(420, canvasW * 1.45) // 等效 perspective: 1100rpx
  const rad = viewAngle * DEG2RAD
  const cosT = Math.cos(rad)
  const sinT = Math.sin(rad)

  // 开合度越大（收拢越紧），波幅略深
  const amplitude = 6 + (clamp(opening, 0, 80) / 80) * 6
  const baseZ = 10

  // 预计算 count + 1 个边界顶点
  const pts = new Array(count + 1)
  for (let i = 0; i <= count; i++) {
    const u = i / count
    const phase = 2 * Math.PI * ridges * u
    const worldX = (startX + u * panelW) - cx
    const worldZ = baseZ + amplitude * (0.5 - 0.5 * Math.cos(phase))

    const rx = worldX * cosT + worldZ * sinT
    const rz = -worldX * sinT + worldZ * cosT
    const scale = focal / Math.max(60, focal - rz)

    pts[i] = {
      x: cx + rx * scale,
      topY: cy + (topY - cy) * scale,
      botY: cy + (botY - cy) * scale,
      z: rz
    }
  }

  // 主光源方向（右上偏前，对齐原径向高光 57%, 44%）
  const lx = 0.52
  const lz = 0.85

  const strips = new Array(count)
  for (let i = 0; i < count; i++) {
    const p0 = pts[i]
    const p1 = pts[i + 1]
    const uMid = (i + 0.5) / count
    const phaseMid = 2 * Math.PI * ridges * uMid

    // 褶皱斜率导数推算法线
    const slope = Math.sin(phaseMid) * 0.85
    const invLen = 1 / Math.hypot(slope, 1)
    const nx = -slope * invLen
    const nz = invLen
    const light = clamp(nx * lx + nz * lz - 0.55, -1, 1)

    const dx = Math.min(p0.x, p1.x)
    const dw = Math.abs(p1.x - p0.x)
    const dy = (p0.topY + p1.topY) * 0.5
    const dh = (p0.botY + p1.botY) * 0.5 - dy

    strips[i] = {
      u0: i / count,
      u1: (i + 1) / count,
      dx,
      dy,
      dw,
      dh,
      depth: (p0.z + p1.z) * 0.5,
      light
    }
  }

  // 非零视角下按深度从远到近排序（画家算法）
  if (Math.abs(viewAngle) > 0.5) {
    strips.sort((a, b) => a.depth - b.depth)
  }
  return strips
}

module.exports = { clamp, easeOutCubic, computeCurtainStrips }
