const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const {
  WINDOW_SCENE_GROUPS,
  windowScenes,
  lightingModes,
  mountStyles,
  spliceModes,
  spliceColors,
  parseShadingRate,
  isRollerMode,
  defaultWindowSceneForProduct,
  normalizeScheme,
  pairSceneFor
} = require('../data/curtains.js')
const {
  USAGE_MODES,
  WHOLE_HOUSE_PACKAGES,
  products,
  normalizeUsageMode,
  matchesUsageMode,
  resolvePackages,
  selectProducts
} = require('../data/catalog.js')
const {
  AI_SCENE_TIERS,
  buildRoomPreviewRequest,
  generateRoomPreview,
  registerAiPreviewAdapter
} = require('../data/ai-room-preview.js')
const {
  ESTIMATE_MODES,
  estimateCurtainBudget
} = require('../data/estimator.js')
const {
  computeGestureOpening,
  computeShadingAtmosphere
} = require('../components/photo-tryon-canvas/geometry.js')
const { TryonRenderer, DIRTY_ALL } = require('../components/photo-tryon-canvas/renderer.js')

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
    clearRect(...a) { ops.push(['clearRect', ...a]) },
    fillRect(...a) {
      ops.push(['fillRect', ...a])
      fillStyles.push(fillStyle)
      alphaHistory.push(currentAlpha)
    },
    strokeRect(...a) { ops.push(['strokeRect', ...a]) },
    beginPath() {},
    moveTo() {},
    arcTo() {},
    closePath() {},
    fill() { ops.push(['fill', fillStyle]) },
    clip() {},
    createRadialGradient(...a) {
      const stops = []
      ops.push(['radialGrad', ...a, stops])
      return { addColorStop(o, c) { stops.push([o, c]) } }
    },
    createLinearGradient(...a) {
      const stops = []
      ops.push(['linearGrad', ...a, stops])
      return { addColorStop(o, c) { stops.push([o, c]) } }
    },
    drawImage(...a) { ops.push(['drawImage', ...a]) },
    get globalAlpha() { return currentAlpha },
    set globalAlpha(v) { currentAlpha = v },
    get fillStyle() { return fillStyle },
    set fillStyle(v) { fillStyle = v },
    strokeStyle: '',
    lineWidth: 1,
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetY: 0
  }
  return { ctx, ops, fillStyles, alphaHistory }
}

function createMockWx(extra = {}) {
  const storage = new Map()
  const toasts = []
  const wxMock = {
    env: { USER_DATA_PATH: '/saved' },
    getStorageSync: key => structuredClone(storage.get(key)),
    setStorageSync: (key, val) => storage.set(key, structuredClone(val)),
    showToast: ({ title }) => toasts.push(title),
    ...extra
  }
  return { wxMock, storage, toasts }
}

function loadPage(pageName, options = {}) {
  let pageDef
  global.Page = cfg => { pageDef = cfg }
  const modPath = require.resolve(`../pages/${pageName}/index.js`)
  delete require.cache[modPath]
  require(modPath)
  const page = {
    ...pageDef,
    data: structuredClone(pageDef.data),
    setData(patch, cb) {
      for (const [key, val] of Object.entries(patch)) {
        const segs = key.split('.')
        const target = segs.slice(0, -1).reduce((obj, k) => obj[k], this.data)
        target[segs.at(-1)] = val
      }
      if (cb) cb()
    }
  }
  if (page.onLoad) page.onLoad(options)
  if (page.onShow) page.onShow()
  return page
}

test('gesture: horizontal curtain drag & vertical roller drag with component touch sync', () => {
  // 布帘双开：右侧向右划开、向左划合；左侧向左划开
  const openRight = computeGestureOpening({ startOpening: 30, deltaX: 90, width: 360, isRoller: false, layout: 0, startX: 260 })
  const closeRight = computeGestureOpening({ startOpening: 50, deltaX: -90, width: 360, isRoller: false, layout: 0, startX: 260 })
  const openLeft = computeGestureOpening({ startOpening: 30, deltaX: -90, width: 360, isRoller: false, layout: 0, startX: 80 })
  assert.ok(openRight > 30 && openRight <= 80)
  assert.ok(closeRight < 50 && closeRight >= 0)
  assert.ok(openLeft > 30 && openLeft <= 80)

  // 卷帘：上滑收起 (opening 增大)、下滑拉下 (opening 减小)
  const rollUp = computeGestureOpening({ startOpening: 30, deltaY: -80, height: 220, isRoller: true })
  const rollDown = computeGestureOpening({ startOpening: 50, deltaY: 80, height: 220, isRoller: true })
  assert.ok(rollUp > 30 && rollUp <= 80)
  assert.ok(rollDown < 50 && rollDown >= 0)

  // 组件级 touchstart/touchmove/touchend 触发 rAF 重绘并发出 openingchange 事件
  let compDef
  global.Component = def => { compDef = def }
  const compPath = require.resolve('../components/photo-tryon-canvas/index.js')
  delete require.cache[compPath]
  require(compPath)

  const emitted = []
  let scheduled = 0
  const inst = {
    properties: {
      room: { wall: '#e9dbc8', floor: '#c6a786' },
      windowScene: windowScenes[0],
      lighting: lightingModes[0],
      fabric: true, sheer: true, color: '#ded2bc', pattern: 0,
      left: 21.76, right: 21.76, opening: 36,
      sheerColor: 'rgba(255,251,245,.71)', sheerTexture: 'plain', sheerProductTexture: '',
      fabricTexture: '', fabricCrop: null, tintStrength: 0,
      mountStyle: 'electric_roller', isRoller: true, shadingRatio: 0.85,
      spliceMode: 'solid', spliceColor: '#6b5040', layout: 0,
      customBgImage: '', customWindowRect: null, viewAngle: 0, forceFallback: false
    },
    data: { renderMode: 'canvas2d', fallbackScene: {} },
    ...compDef.methods,
    triggerEvent(name, detail) { emitted.push({ name, detail }) },
    _scheduleRender() { scheduled++ }
  }
  compDef.lifetimes.created.call(inst)
  Object.assign(inst._state, { fabric: true, isRoller: true, opening: 40, layout: 0 })
  inst._width = 360
  inst._height = 220

  inst.onCanvasTouchStart({ touches: [{ x: 180, y: 150 }] })
  assert.equal(inst._state.isDragging, true)
  inst.onCanvasTouchMove({ touches: [{ x: 180, y: 70 }] })
  assert.ok(inst._state.opening > 40, 'swiping up should raise roller opening')
  assert.ok(scheduled > 0, 'touchmove should schedule rAF render')
  inst.onCanvasTouchEnd()
  assert.equal(inst._state.isDragging, false)
  assert.ok(emitted.some(e => e.name === 'openingchange' && e.detail.opening === inst._state.opening))

  // WXML 绑定确认
  const compWxml = fs.readFileSync(path.join(root, 'components/photo-tryon-canvas/index.wxml'), 'utf8')
  assert.ok(compWxml.includes('bindtouchstart="onCanvasTouchStart"'))
  assert.ok(compWxml.includes('bindtouchmove="onCanvasTouchMove"'))
  assert.ok(compWxml.includes('bindtouchend="onCanvasTouchEnd"'))
})

test('roller blind mode, mount styles, shading atmosphere & splice color-blocking rendering', () => {
  // 1. 卷帘模式判定
  assert.equal(isRollerMode({ category: '卷帘 / 百叶', mountStyle: 0 }), true)
  assert.equal(isRollerMode({ category: '遮光帘', mountStyle: 2 }), true)
  assert.equal(isRollerMode({ category: '遮光帘', mountStyle: 0 }), false)
  assert.equal(mountStyles.length, 3)

  // 2. 遮光率解析与室内暗度对比：95% 全遮光 > 60% 半遮光 > 透光纱
  assert.equal(parseShadingRate('95% 全遮光'), 0.95)
  assert.equal(parseShadingRate('60% 半遮光'), 0.6)
  assert.equal(parseShadingRate('透光窗纱', '纱帘'), 0.25)

  const dimFullClosed = computeShadingAtmosphere({ shadingRatio: 0.95, opening: 0, fabric: true, lightingId: 'daylight' })
  const dimHalfClosed = computeShadingAtmosphere({ shadingRatio: 0.60, opening: 0, fabric: true, lightingId: 'daylight' })
  const dimFullOpen = computeShadingAtmosphere({ shadingRatio: 0.95, opening: 75, fabric: true, lightingId: 'daylight' })
  assert.ok(dimFullClosed.roomDimAlpha - dimHalfClosed.roomDimAlpha > 0.15, '95% blackout must darken room noticeably more than 60% semi-blackout')
  assert.ok(dimFullClosed.roomDimAlpha > dimFullOpen.roomDimAlpha * 2, 'closing curtain must darken room much more than opening it')

  // 3. 卷帘升降渲染：opening=0 下放高度显著大于 opening=70，且仅绘单幅卷帘不绘对开布帘
  const fakeTex = { source: { id: 'roller-tex' }, width: 200, height: 200 }
  const renderRoller = opening => {
    const { ctx, ops, alphaHistory } = makeMockCtx()
    const renderer = new TryonRenderer({ width: 360, height: 220 }, ctx)
    renderer.resize(360, 220, 2)
    renderer.render({
      ...pairSceneFor({ windowScene: 4, lighting: 0, opening, mountStyle: 2, spliceMode: 1, spliceColor: 2 }),
      opening,
      isRoller: true,
      shadingRatio: 0.85,
      textureEntry: fakeTex,
      fabricCrop: { x: 0, y: 0, w: 1, h: 1 },
      tintStrength: 0
    }, DIRTY_ALL)
    assert.ok(alphaHistory.every(a => a === 1), 'roller render with tintStrength=0 must keep globalAlpha=1')
    const texDraw = ops.find(([op, src]) => op === 'drawImage' && src === fakeTex.source)
    assert.ok(texDraw, 'roller should draw cropped fabric texture')
    return { dropH: texDraw[9], ops }
  }
  const lowered = renderRoller(0)
  const raised = renderRoller(70)
  assert.ok(lowered.dropH > raised.dropH * 2, `lowered roller (${lowered.dropH}) should be much taller than raised (${raised.dropH})`)

  // 4. 挂法顶部结构 + 拼接撞色 + 跨款真实纱帘纹理叠入
  const fakeSheerTex = { source: { id: 'real-sheer' }, width: 180, height: 180 }
  for (const mountIdx of [0, 1]) {
    for (const spliceIdx of [0, 1, 2]) {
      const { ctx, ops, fillStyles } = makeMockCtx()
      const renderer = new TryonRenderer({ width: 360, height: 220 }, ctx)
      renderer.resize(360, 220, 2)
      renderer.render({
        ...pairSceneFor({ windowScene: 0, lighting: 0, opening: 25, mountStyle: mountIdx, spliceMode: spliceIdx, spliceColor: 1 }),
        opening: 25,
        isRoller: false,
        shadingRatio: 0.95,
        textureEntry: fakeTex,
        sheerTextureEntry: fakeSheerTex,
        fabricCrop: { x: 0, y: 0, w: 1, h: 1 },
        tintStrength: 0
      }, DIRTY_ALL)
      assert.ok(ops.some(([op, src]) => op === 'drawImage' && src === fakeSheerTex.source), 'should render cross-product real sheer texture')
      if (spliceIdx > 0) {
        // 深咖棕 #6b5040 => rgba(107, 80, 64, ...)
        assert.ok(fillStyles.some(s => typeof s === 'string' && s.includes('107, 80, 64')), `spliceMode=${spliceIdx} should draw splice color overlay`)
      }
      if (mountIdx === 1) {
        // 罗马杆打孔金属吊环色 #e6d7c3
        assert.ok(ops.some(([op, style]) => op === 'fill' && style === '#e6d7c3'), 'roman_rod should render metallic grommet rings')
      }
    }
  }
  assert.equal(spliceModes.length, 3)
  assert.ok(spliceColors.length >= 4)
})

test('dual-scene system: catalog practical/business filter, 7 grouped window scenes, AI tiers & area estimator', async () => {
  // 1. 展厅双场景切换与商务套餐
  assert.deepEqual(USAGE_MODES.map(m => m.id), ['all', 'practical', 'business'])
  assert.equal(normalizeUsageMode(undefined), 'practical')
  assert.equal(matchesUsageMode('both', 'business'), true)
  assert.equal(matchesUsageMode('practical', 'business'), false)

  const businessProducts = selectProducts('全部', '', products, '不限房间', { usageMode: 'business' })
  assert.ok(businessProducts.some(p => p.id === 'roller'), 'roller blind should appear in business mode')
  assert.ok(businessProducts.every(p => p.usageMode === 'business' || p.usageMode === 'both'))

  const businessPkgs = resolvePackages(products, 'business')
  assert.ok(businessPkgs.length >= 1, 'should include at least 1 business office package')
  assert.ok(businessPkgs.some(pkg => /商务|办公|会议室/.test(pkg.title)))
  assert.equal(resolvePackages(products, 'all').length, WHOLE_HOUSE_PACKAGES.length)

  // 2. Canvas 7 个场景按务实居家(4) + 商务办公(3) 分组
  assert.equal(WINDOW_SCENE_GROUPS.length, 2)
  assert.equal(windowScenes.length, 7)
  const practicalScenes = windowScenes.filter(s => s.sceneGroup === 'practical')
  const businessScenes = windowScenes.filter(s => s.sceneGroup === 'business')
  assert.equal(practicalScenes.length, 4)
  assert.equal(businessScenes.length, 3)
  assert.ok(businessScenes.some(s => s.id === 'office_curtainwall'))
  assert.ok(businessScenes.some(s => s.id === 'meeting_room'))
  assert.ok(businessScenes.some(s => s.id === 'hotel_lobby'))

  const rollerProduct = products.find(p => p.id === 'roller')
  const blackoutProduct = products.find(p => p.id === 'blackout')
  assert.equal(windowScenes[defaultWindowSceneForProduct(rollerProduct)].sceneGroup, 'business')
  assert.equal(windowScenes[defaultWindowSceneForProduct(blackoutProduct)].sceneGroup, 'practical')

  // 3. AI 实景生图双模板（practical / business）与离线优雅降级
  assert.ok(AI_SCENE_TIERS.practical && AI_SCENE_TIERS.business)
  registerAiPreviewAdapter(null)
  const practicalReq = buildRoomPreviewRequest({ product: blackoutProduct, room: '卧室飘窗', sceneTier: 'practical' })
  const businessReq = buildRoomPreviewRequest({ product: rollerProduct, room: '高层幕墙办公室', sceneTier: 'business' })
  assert.equal(practicalReq.scene.sceneTier, 'practical')
  assert.equal(businessReq.scene.sceneTier, 'business')
  assert.notEqual(practicalReq.prompt, businessReq.prompt)
  assert.ok(businessReq.prompt.includes('商务办公'))
  const degradedRes = await generateRoomPreview({ product: rollerProduct, sceneTier: 'business' })
  assert.equal(degradedRes.ok, true)
  assert.equal(degradedRes.degraded, true)
  assert.equal(degradedRes.sceneTier, 'business')
  assert.ok(degradedRes.message.includes('商务办公'))

  // 4. 估价器双模式（家庭按窗宽 vs 商务按面积×套数）
  assert.deepEqual(ESTIMATE_MODES.map(m => m.id), ['practical', 'business'])
  const homeEst = estimateCurtainBudget({
    product: blackoutProduct,
    estimateMode: 'practical',
    width: 3.0,
    pleatRatio: 2.0,
    includeSheer: false,
    hardwareId: 'none'
  })
  assert.equal(homeEst.estimateMode, 'practical')
  assert.equal(homeEst.fabricQuantity, 6.0)
  assert.equal(homeEst.fabricCost, 408)

  const bizEst = estimateCurtainBudget({
    product: rollerProduct,
    estimateMode: 'business',
    width: 3.0,
    height: 3.0,
    windowCount: 4,
    includeSheer: false,
    hardwareId: 'electric'
  })
  assert.equal(bizEst.estimateMode, 'business')
  assert.equal(bizEst.unitType, 'sqm')
  assert.equal(bizEst.totalArea, 36)
  assert.equal(bizEst.fabricCost, 36 * 85)
  assert.equal(bizEst.hardwareCost, Math.round(3.0 * 4 * 188))
  assert.ok(bizEst.summaryText.includes('4套'))

  // 5. 页面联动：首页 usageMode 切换 & 详情页手势/纱帘混搭/拼接/双场景估价
  const { wxMock } = createMockWx()
  global.wx = wxMock
  global.getCurrentPages = () => [{ route: 'pages/catalog/index' }]

  const catalogPage = loadPage('catalog')
  catalogPage.onUsageMode({ currentTarget: { dataset: { mode: 'business' } } })
  assert.equal(catalogPage.data.usageMode, 'business')
  assert.ok(catalogPage.data.packages.every(p => p.usageMode === 'business'))
  assert.ok(catalogPage.data.galleryItems.some(p => p.id === 'roller'))

  const detailPage = loadPage('detail', { id: 'blackout' })
  assert.equal(detailPage.data.windowSceneGroup, 'practical')
  assert.ok(detailPage.data.sheerProducts.some(s => s.id === 'sheer'))
  detailPage.chooseSheerProduct({ currentTarget: { dataset: { id: 'sheer' } } })
  assert.equal(detailPage.data.scheme.sheerProductId, 'sheer')
  assert.ok(detailPage.data.scene.sheerProductTexture.includes('fabric-sheer'))

  detailPage.choose({ currentTarget: { dataset: { field: 'spliceMode', index: 1 } } })
  assert.equal(detailPage.data.scene.spliceMode, 'top_bottom')

  detailPage.chooseWindowSceneGroup({ currentTarget: { dataset: { group: 'business' } } })
  assert.equal(detailPage.data.windowSceneGroup, 'business')
  assert.equal(detailPage.data.scene.windowScene.sceneGroup, 'business')

  detailPage.onCanvasOpeningChange({ detail: { opening: 64 } })
  assert.equal(detailPage.data.scheme.opening, 64)
  assert.equal(detailPage.data.openingText, 64)

  detailPage.pickEstMode({ currentTarget: { dataset: { mode: 'business' } } })
  detailPage.pickEstWindowCount({ currentTarget: { dataset: { count: 6 } } })
  assert.equal(detailPage.data.budget.estimateMode, 'business')
  assert.equal(detailPage.data.budget.windowCount, 6)

  // 卷帘商品进入详情页默认商务场景 + 电动卷帘模式 + 商务估价模式
  const rollerDetail = loadPage('detail', { id: 'roller' })
  assert.equal(rollerDetail.data.windowSceneGroup, 'business')
  assert.equal(rollerDetail.data.scene.isRoller, true)
  assert.equal(rollerDetail.data.estMode, 'business')
  assert.equal(rollerDetail.data.enhancePreset, 'original')
  assert.equal(rollerDetail.data.aiSceneTier, undefined)
})
