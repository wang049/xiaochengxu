const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const {
  windowScenes,
  lightingModes,
  normalizeScheme,
  pairSceneFor
} = require('../data/curtains.js')
const { computeCurtainStrips } = require('../components/photo-tryon-canvas/geometry.js')
const { TryonRenderer, DIRTY_BG, DIRTY_SCENE, DIRTY_ALL } = require('../components/photo-tryon-canvas/renderer.js')

const root = path.resolve(__dirname, '..')

function makeMockCtx() {
  const ops = []
  const fillStyles = []
  const alphaHistory = []
  let currentAlpha = 1
  let fillStyle = ''
  const ctx = {
    setTransform() {},
    save() {},
    restore() { currentAlpha = 1 },
    clearRect(...args) { ops.push(['clearRect', ...args]) },
    fillRect(...args) {
      ops.push(['fillRect', ...args])
      fillStyles.push(fillStyle)
      alphaHistory.push(currentAlpha)
    },
    strokeRect(...args) { ops.push(['strokeRect', ...args]) },
    beginPath() {},
    moveTo() {},
    arcTo() {},
    closePath() {},
    fill() { ops.push(['fill']) },
    clip() {},
    createRadialGradient(...args) {
      const stops = []
      ops.push(['radialGrad', ...args, stops])
      return { addColorStop(o, c) { stops.push([o, c]) } }
    },
    createLinearGradient(...args) {
      const stops = []
      ops.push(['linearGrad', ...args, stops])
      return { addColorStop(o, c) { stops.push([o, c]) } }
    },
    drawImage(...args) { ops.push(['drawImage', ...args]) },
    get globalAlpha() { return currentAlpha },
    set globalAlpha(v) { currentAlpha = v },
    get fillStyle() { return fillStyle },
    set fillStyle(v) { fillStyle = v }
  }
  return { ctx, ops, fillStyles, alphaHistory }
}

test('geometry: bottom hem wave, top pinch, window height adaptation, and light direction', () => {
  const living = windowScenes[0]
  const bay = windowScenes[1]
  const study = windowScenes[2]

  const livingStrips = computeCurtainStrips({
    widthPct: 24, side: 'left', canvasW: 360, canvasH: 200,
    viewAngle: 0, opening: 36, highQuality: true,
    topRatio: living.curtainTop, bottomRatio: living.curtainBottom,
    lightDir: lightingModes[0].lightDir
  })
  const bayStrips = computeCurtainStrips({
    widthPct: 24, side: 'left', canvasW: 360, canvasH: 200,
    viewAngle: 0, opening: 36, highQuality: true,
    topRatio: bay.curtainTop, bottomRatio: bay.curtainBottom,
    lightDir: lightingModes[0].lightDir
  })
  const studyStrips = computeCurtainStrips({
    widthPct: 24, side: 'left', canvasW: 360, canvasH: 200,
    viewAngle: 0, opening: 36, highQuality: true,
    topRatio: study.curtainTop, bottomRatio: study.curtainBottom,
    lightDir: lightingModes[0].lightDir
  })

  // 下摆呈周期波浪轮廓（非直线）
  const bottoms = livingStrips.map(s => s.dy + s.dh)
  const hemSpan = Math.max(...bottoms) - Math.min(...bottoms)
  assert.ok(hemSpan > 2.0, `expected visible bottom hem wave, got span=${hemSpan}`)
  assert.ok(livingStrips.some(s => s.hemOffset > 0) && livingStrips.some(s => s.hemOffset < 0))
  assert.ok(livingStrips.some(s => s.pleatDepth > 0.85) && livingStrips.some(s => s.pleatDepth < 0.15))

  // 不同窗型落点高度自适应：客厅落地窗 > 书房平窗 > 卧室飘窗
  const avgBottom = arr => arr.reduce((sum, s) => sum + s.dy + s.dh, 0) / arr.length
  assert.ok(avgBottom(livingStrips) > avgBottom(studyStrips), 'living floor curtain should hang lower than study')
  assert.ok(avgBottom(studyStrips) > avgBottom(bayStrips), 'study curtain should hang lower than bedroom bay window')

  // 光照方向联动影响褶皱受光明暗
  const afternoonStrips = computeCurtainStrips({
    widthPct: 24, side: 'left', canvasW: 360, canvasH: 200,
    viewAngle: 0, opening: 36, highQuality: true,
    topRatio: living.curtainTop, bottomRatio: living.curtainBottom,
    lightDir: lightingModes[1].lightDir
  })
  const nightStrips = computeCurtainStrips({
    widthPct: 24, side: 'left', canvasW: 360, canvasH: 200,
    viewAngle: 0, opening: 36, highQuality: true,
    topRatio: living.curtainTop, bottomRatio: living.curtainBottom,
    lightDir: lightingModes[2].lightDir
  })
  assert.ok(afternoonStrips.some((s, i) => Math.abs(s.light - nightStrips[i].light) > 0.15))

  // 三视角与窗型组合深度排序单调且全为有限值
  for (const ws of windowScenes) {
    for (const viewAngle of [-18, 0, 18]) {
      const strips = computeCurtainStrips({
        widthPct: 28, side: 'right', canvasW: 360, canvasH: 200,
        viewAngle, opening: 45, highQuality: true,
        topRatio: ws.curtainTop, bottomRatio: ws.curtainBottom
      })
      assert.ok(strips.length > 0)
      assert.ok(strips.every((s, i) => Number.isFinite(s.dx) && Number.isFinite(s.dy) && s.dw > 0 && s.dh > 0 &&
        (!viewAngle || i === 0 || s.depth >= strips[i - 1].depth)))
    }
  }
})

test('TryonRenderer: renders all 3 window scenes x 3 lighting modes without tint wash', () => {
  assert.ok(windowScenes.length >= 3)
  assert.ok(lightingModes.length >= 3)
  const fakeTex = { source: { id: 'fabric' }, width: 200, height: 120 }

  for (let wi = 0; wi < windowScenes.length; wi++) {
    for (let li = 0; li < lightingModes.length; li++) {
      const { ctx, ops, alphaHistory } = makeMockCtx()
      const canvas = { width: 360, height: 200 }
      const renderer = new TryonRenderer(canvas, ctx)
      renderer.resize(360, 200, 2)

      const scene = pairSceneFor({ windowScene: wi, lighting: li, opening: 32, layerMode: 0 })
      renderer.render({
        ...scene,
        opening: 32,
        currentAngle: wi === 1 ? -18 : wi === 2 ? 18 : 0,
        isDragging: false,
        animating: false,
        textureEntry: fakeTex,
        fabricCrop: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
        tintStrength: 0
      }, DIRTY_ALL)

      assert.ok(ops.some(([op]) => op === 'drawImage'), `missing drawImage for scene=${wi}, light=${li}`)
      assert.ok(alphaHistory.every(a => a === 1), `tintStrength=0 must keep globalAlpha=1 for scene=${wi}, light=${li}`)

      // 夜间模式应包含暖灯径向光晕与深蓝夜空
      if (lightingModes[li].id === 'night') {
        const hasNightSky = ops.some(([op, ...rest]) => op === 'linearGrad' && rest[4].some(([, c]) => c === '#182235'))
        const hasWarmLamp = ops.some(([op, ...rest]) => op === 'radialGrad' && rest[6].some(([, c]) => String(c).includes('255, 224, 166')))
        assert.ok(hasNightSky, 'night mode should draw night sky gradient')
        assert.ok(hasWarmLamp, 'night mode should draw warm ceiling lamp glow')
      }
    }
  }
})

test('photo-tryon-canvas component: windowScene and lighting trigger DIRTY_BG while dragging reuses cache', () => {
  let def
  global.Component = config => { def = config }
  const compPath = require.resolve('../components/photo-tryon-canvas/index.js')
  delete require.cache[compPath]
  require(compPath)

  let bgClears = 0
  const { ctx } = makeMockCtx()
  const pending = new Map()
  let frame = 0
  const node = {
    getContext: () => ctx,
    createImage: () => ({ width: 100, height: 100 }),
    requestAnimationFrame(cb) { const id = frame++; pending.set(id, cb); return id },
    cancelAnimationFrame(id) { pending.delete(id) }
  }
  global.wx = {
    getAppBaseInfo: () => ({ SDKVersion: '3.8.0' }),
    getWindowInfo: () => ({ pixelRatio: 2 }),
    createOffscreenCanvas: () => ({
      getContext: () => ({
        ...makeMockCtx().ctx,
        clearRect() { bgClears++ }
      })
    })
  }

  const inst = {
    ...def.methods,
    properties: Object.fromEntries(Object.entries(def.properties).map(([k, v]) => [k, v.value])),
    data: structuredClone(def.data),
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb() },
    triggerEvent() {},
    createSelectorQuery: () => ({
      select: () => ({ fields: () => ({ exec: cb => cb([{ width: 360, height: 180, node }]) }) })
    })
  }
  const flush = () => { for (const [id, cb] of [...pending]) { pending.delete(id); cb() } }
  def.lifetimes.created.call(inst)
  def.lifetimes.ready.call(inst)
  flush()
  assert.equal(bgClears, 1)

  // 拖动滑块不重绘离屏背景缓存
  inst.setLiveState({ opening: 55, left: 15, right: 15, isDragging: true })
  flush()
  assert.equal(bgClears, 1)

  // 切换窗型场景触发离屏背景重绘
  def.observers['room, windowScene, lighting'].call(inst, inst.properties.room, windowScenes[1], lightingModes[0])
  flush()
  assert.equal(bgClears, 2)

  // 切换光照氛围触发离屏背景重绘
  def.observers['room, windowScene, lighting'].call(inst, inst.properties.room, windowScenes[1], lightingModes[2])
  flush()
  assert.equal(bgClears, 3)

  def.lifetimes.detached.call(inst)
})

test('scheme compatibility & detail page: persists windowScene + lighting and keeps legacy data compatible', () => {
  // 旧数据无 windowScene/lighting 时平滑兼容
  const fromLegacyLiving = normalizeScheme({ room: 0, tone: 2, opening: 40 })
  assert.equal(fromLegacyLiving.windowScene, 0)
  assert.equal(fromLegacyLiving.lighting, 0)

  const fromLegacyBedroom = normalizeScheme({ room: 1, tone: 1, opening: 20 })
  assert.equal(fromLegacyBedroom.windowScene, 1)
  assert.equal(fromLegacyBedroom.lighting, 0)

  const fromInvalid = normalizeScheme({ windowScene: 99, lighting: -3 })
  assert.equal(fromInvalid.windowScene, 0)
  assert.equal(fromInvalid.lighting, 0)

  // 详情页交互与持久化验证
  const storage = new Map()
  global.wx = {
    getStorageSync: key => structuredClone(storage.get(key)),
    setStorageSync: (key, val) => storage.set(key, structuredClone(val)),
    showToast() {}
  }
  global.getCurrentPages = () => [{}, {}]
  let pageDef
  global.Page = cfg => { pageDef = cfg }
  const detailPath = require.resolve('../pages/detail/index.js')
  delete require.cache[detailPath]
  require(detailPath)

  const page = {
    ...pageDef,
    data: structuredClone(pageDef.data),
    setData(patch) {
      for (const [key, val] of Object.entries(patch)) {
        const segs = key.split('.')
        const target = segs.slice(0, -1).reduce((obj, k) => obj[k], this.data)
        target[segs.at(-1)] = val
      }
    }
  }
  page.onLoad({ id: 'blackout' })
  page.onShow()
  page.choose({ currentTarget: { dataset: { field: 'windowScene', index: 2 } } })
  page.choose({ currentTarget: { dataset: { field: 'lighting', index: 2 } } })
  assert.equal(page.data.scheme.windowScene, 2)
  assert.equal(page.data.scheme.lighting, 2)
  assert.equal(page.data.scene.windowScene.id, 'study_casement')
  assert.equal(page.data.scene.lighting.id, 'night')
  page.save()

  // 重新进入页面后窗型与光照正确回显
  const reloaded = {
    ...pageDef,
    data: structuredClone(pageDef.data),
    setData(patch) {
      for (const [key, val] of Object.entries(patch)) {
        const segs = key.split('.')
        const target = segs.slice(0, -1).reduce((obj, k) => obj[k], this.data)
        target[segs.at(-1)] = val
      }
    }
  }
  reloaded.onLoad({ id: 'blackout' })
  reloaded.onShow()
  assert.equal(reloaded.data.scheme.windowScene, 2)
  assert.equal(reloaded.data.scheme.lighting, 2)

  // WXML 绑定核验
  const wxml = fs.readFileSync(path.join(root, 'pages/detail/index.wxml'), 'utf8')
  assert.match(wxml, /window-scene="\{\{scene\.windowScene\}\}"/)
  assert.match(wxml, /lighting="\{\{scene\.lighting\}\}"/)
  assert.match(wxml, /data-field="windowScene"/)
  assert.match(wxml, /data-field="lighting"/)
})
