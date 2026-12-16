const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const {
  palette,
  combinations,
  windowScenes,
  lightingModes,
  mountStyles,
  spliceModes,
  spliceColors,
  sheerTones
} = require('../data/curtains.js')
const { products } = require('../data/catalog.js')
const {
  TryonRenderer,
  tintTexturePixels,
  parseHexColor
} = require('../components/photo-tryon-canvas/renderer.js')
const {
  ENHANCE_PRESETS,
  getEnhancePreset,
  enhanceImagePixels,
  renderEnhancedToCanvas
} = require('../data/image-enhance.js')
const {
  getShopProfile,
  buildServiceConsultText,
  buildContactCardProps
} = require('../data/store.js')
const { getRoomCoverOverride } = require('../data/local.js')
const { estimateCurtainBudget } = require('../data/estimator.js')

const ROOT = path.resolve(__dirname, '..')

function createWxMock() {
  const storage = new Map()
  const toasts = []
  const copied = []
  const dialed = []
  const copiedFiles = []
  const mockWx = {
    env: { USER_DATA_PATH: '/mock-user-data' },
    getStorageSync(key) { return storage.get(key) },
    setStorageSync(key, val) { storage.set(key, val) },
    showToast(opts) { toasts.push(opts && opts.title) },
    setClipboardData(opts) {
      copied.push(opts && opts.data)
      if (opts && opts.success) opts.success()
    },
    makePhoneCall(opts) {
      dialed.push(opts && opts.phoneNumber)
      if (opts && opts.success) opts.success()
    },
    getFileSystemManager() {
      return {
        copyFile({ srcPath, destPath, success }) {
          copiedFiles.push({ srcPath, destPath })
          if (success) success()
        },
        unlink({ success }) {
          if (success) success()
        }
      }
    },
    chooseMedia({ success }) {
      if (success) success({ tempFiles: [{ tempFilePath: '/tmp/custom-room-cover.jpg' }] })
    },
    canvasToTempFilePath({ success }) {
      if (success) success({ tempFilePath: '/tmp/enhanced-room-cover.jpg' })
    },
    createSelectorQuery() {
      return {
        in() { return this },
        select() { return this },
        fields() { return this },
        exec(cb) {
          const fakeCtx = createRichCtx()
          const fakeCanvas = {
            width: 960,
            height: 720,
            getContext: () => fakeCtx,
            createImage: () => {
              const img = { width: 400, height: 300 }
              Object.defineProperty(img, 'src', {
                set(v) {
                  img._src = v
                  setTimeout(() => img.onload && img.onload(), 0)
                },
                get() { return img._src }
              })
              return img
            }
          }
          cb([{ node: fakeCanvas, width: 960, height: 720 }])
        }
      }
    }
  }
  return { mockWx, storage, toasts, copied, dialed, copiedFiles }
}

function createRichCtx() {
  const ops = []
  const compositeOps = []
  let gco = 'source-over'
  const ctx = {
    imageSmoothingEnabled: false,
    imageSmoothingQuality: 'low',
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    get globalCompositeOperation() { return gco },
    set globalCompositeOperation(v) { gco = v; compositeOps.push(v) },
    setTransform() {},
    save() { ops.push('save') },
    restore() { ops.push('restore') },
    clearRect() {},
    fillRect() { ops.push('fillRect') },
    strokeRect() {},
    drawImage() { ops.push('drawImage') },
    beginPath() { ops.push('beginPath') },
    moveTo() { ops.push('moveTo') },
    lineTo() { ops.push('lineTo') },
    quadraticCurveTo() { ops.push('quadraticCurveTo') },
    arcTo() {},
    closePath() { ops.push('closePath') },
    clip() { ops.push('clip') },
    fill() {},
    createLinearGradient() { return { addColorStop() {} } },
    createRadialGradient() { return { addColorStop() {} } },
    createPattern() { return {} },
    getImageData(x, y, w, h) {
      const data = new Uint8ClampedArray(w * h * 4)
      for (let i = 0; i < data.length; i += 4) {
        const v = (i / 4) % 2 === 0 ? 190 : 140
        data[i] = v
        data[i + 1] = v - 6
        data[i + 2] = v - 14
        data[i + 3] = 255
      }
      return { data, width: w, height: h }
    },
    putImageData() { ops.push('putImageData') },
    _ops: ops,
    _compositeOps: compositeOps
  }
  return ctx
}

function loadPageInstance(relPath, options = {}) {
  let def = null
  global.Page = d => { def = d }
  global.getCurrentPages = () => [{ route: 'pages/catalog/index' }]
  const full = path.resolve(ROOT, relPath)
  delete require.cache[full]
  require(full)
  const inst = {
    ...def,
    data: JSON.parse(JSON.stringify(def.data)),
    setData(patch, cb) {
      for (const [k, v] of Object.entries(patch || {})) {
        if (k.includes('.')) {
          const [p, c] = k.split('.')
          this.data[p] = { ...(this.data[p] || {}), [c]: v }
        } else {
          this.data[k] = v
        }
      }
      if (typeof cb === 'function') cb()
    },
    selectComponent: () => null
  }
  if (inst.onLoad) inst.onLoad(options)
  if (inst.onShow) inst.onShow()
  return inst
}

test('1. 保纹真换色算法与色板首项「原布本色」自动生效逻辑', () => {
  // 色板首项必须是原布本色
  assert.equal(palette[0].label, '原布本色')
  assert.equal(palette[0].isOriginal, true)
  assert.ok(palette.length >= 7, 'palette should include original + rich color options')

  // 构造带明显经纬织纹起伏（亮/暗交替）的测试布料像素块
  const makeFabricBlock = () => new Uint8ClampedArray([
    210, 202, 190, 255, // 经线亮纹
    130, 122, 112, 255, // 纬线暗纹
    195, 188, 178, 255,
    145, 138, 128, 255
  ])

  // strength = 0 必须保持原布像素完全不变
  const unchanged = makeFabricBlock()
  tintTexturePixels(unchanged, '#6a859e', 0)
  assert.deepEqual(Array.from(unchanged), Array.from(makeFabricBlock()))

  // 分别染成奶咖、鼠尾草绿、雾霾蓝、深咖，验证色彩纯正且经纬纹理明暗差被完整保留
  const targets = ['#a8785a', '#77917d', '#6a859e', '#5a4134']
  for (const hex of targets) {
    const px = makeFabricBlock()
    tintTexturePixels(px, hex, 1)
    const lum0 = 0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2]
    const lum1 = 0.2126 * px[4] + 0.7152 * px[5] + 0.0722 * px[6]
    assert.ok(lum0 - lum1 >= 18, `texture contrast must be preserved for ${hex}, got diff=${(lum0 - lum1).toFixed(1)}`)
    const t = parseHexColor(hex)
    const avgR = (px[0] + px[4] + px[8] + px[12]) / 4
    const avgG = (px[1] + px[5] + px[9] + px[13]) / 4
    const avgB = (px[2] + px[6] + px[10] + px[14]) / 4
    const dist = Math.hypot(avgR - t.r, avgG - t.g, avgB - t.b)
    assert.ok(dist < 38, `dyed average RGB should closely match target ${hex}, got dist=${dist.toFixed(1)}`)
  }

  // 详情页交互直觉：进入带真实布料的商品默认「原布本色」(tintStrength=0)，点击任意色板或推荐搭配立即自动生效(tintStrength=1)
  const { mockWx } = createWxMock()
  global.wx = mockWx
  const detail = loadPageInstance('pages/detail/index.js', { id: 'linen' })
  assert.equal(detail.data.scheme.tone, 0)
  assert.equal(detail.data.scene.isOriginalTone, true)
  assert.equal(detail.data.scene.tintStrength, 0)

  // 点选雾霾蓝（index 4）→ 无需任何开关，自动触发保纹真换色
  detail.choose({ currentTarget: { dataset: { field: 'tone', index: 4 } } })
  assert.equal(detail.data.scheme.tone, 4)
  assert.equal(detail.data.scene.isOriginalTone, false)
  assert.equal(detail.data.scene.tintStrength, 1)

  // 点回「原布本色」（index 0）→ 一键还原
  detail.choose({ currentTarget: { dataset: { field: 'tone', index: 0 } } })
  assert.equal(detail.data.scene.isOriginalTone, true)
  assert.equal(detail.data.scene.tintStrength, 0)

  // 点「推荐搭配」→ 自动生效真换色
  detail.useCombination({ currentTarget: { dataset: { index: 0 } } })
  assert.equal(detail.data.scheme.tone, combinations[0].tone)
  assert.equal(detail.data.scene.tintStrength, 1)
})

test('2. 高平滑画册级渲染：开启 high smoothing、离屏染色缓存、平滑曲线路径与复合光影', () => {
  let offscreenCount = 0
  global.wx = {
    createOffscreenCanvas({ width, height }) {
      offscreenCount++
      return { width, height, getContext: () => createRichCtx() }
    }
  }
  const ctx = createRichCtx()
  const canvas = { width: 0, height: 0 }
  const renderer = new TryonRenderer(canvas, ctx)
  renderer.resize(360, 220, 2)
  assert.equal(ctx.imageSmoothingEnabled, true)
  assert.equal(ctx.imageSmoothingQuality, 'high')

  const baseState = {
    room: { wall: '#e9dbc8', floor: '#c6a786' },
    windowScene: windowScenes[0],
    lighting: lightingModes[0],
    fabric: true,
    sheer: true,
    color: '#6a859e',
    pattern: 0,
    left: 22,
    right: 22,
    opening: 36,
    currentAngle: 0,
    isDragging: false,
    animating: false,
    textureEntry: { source: { id: 'tex1' }, src: '/assets/samples/fabric-linen.jpg', width: 240, height: 240 },
    fabricCrop: { x: 0, y: 0, w: 1, h: 1 },
    tintStrength: 1,
    spliceMode: 'top_bottom',
    spliceColor: '#5a4134'
  }

  const beforeRenderOffscreen = offscreenCount
  renderer.render(baseState)
  const afterFirstRender = offscreenCount
  assert.ok(afterFirstRender > beforeRenderOffscreen, 'should create offscreen tinted fabric cache on first dyed render')
  assert.ok(ctx._ops.includes('clip'), 'should use smooth clip path for curtain/sheer')
  assert.ok(ctx._ops.includes('quadraticCurveTo'), 'should use quadratic curves for smooth curtain hem')
  assert.ok(ctx._compositeOps.includes('multiply'), 'should use multiply shading for smooth folds')
  assert.ok(ctx._compositeOps.includes('soft-light'), 'should use soft-light highlight for smooth folds')

  // 二次渲染命中离屏染色缓存，不重复创建离屏 canvas
  renderer.render({ ...baseState, opening: 52 })
  assert.equal(offscreenCount, afterFirstRender, 'subsequent drag frames must reuse tinted offscreen cache')
  renderer.dispose()
})

test('3. 纯本地 4 档图片美化替代 AI 实景主图，且前端无 AI 占位残留', async () => {
  assert.deepEqual(ENHANCE_PRESETS.map(p => p.id), ['original', 'bright', 'warm', 'crisp'])
  assert.equal(getEnhancePreset('unknown').id, 'original')

  const makeSampleImg = () => {
    // 4x4 带明暗边缘的像素矩阵
    const arr = new Uint8ClampedArray(4 * 4 * 4)
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        const i = (y * 4 + x) * 4
        const base = (x + y) % 2 === 0 ? 110 : 150
        arr[i] = base
        arr[i + 1] = base
        arr[i + 2] = base
        arr[i + 3] = 255
      }
    }
    return arr
  }

  const orig = makeSampleImg()
  enhanceImagePixels(orig, 4, 4, 'original')
  assert.deepEqual(Array.from(orig), Array.from(makeSampleImg()))

  const bright = makeSampleImg()
  enhanceImagePixels(bright, 4, 4, 'bright')
  assert.ok(bright[0] > orig[0], 'bright preset should increase luminance')

  const warm = makeSampleImg()
  enhanceImagePixels(warm, 4, 4, 'warm')
  assert.ok(warm[0] > warm[2], 'warm preset should boost red channel over blue channel')

  const crisp = makeSampleImg()
  enhanceImagePixels(crisp, 4, 4, 'crisp')
  const origDiff = Math.abs(orig[4] - orig[0])
  const crispDiff = Math.abs(crisp[4] - crisp[0])
  assert.ok(crispDiff > origDiff, 'crisp preset should increase local edge contrast')

  // Canvas 渲染校验
  const ctx = createRichCtx()
  const canvas = { width: 0, height: 0 }
  const rendered = renderEnhancedToCanvas(canvas, ctx, { id: 'img' }, 800, 600, 'warm', 640)
  assert.equal(rendered.width, 640)
  assert.equal(rendered.height, 480)
  assert.ok(ctx._ops.includes('putImageData'))

  // 详情页上传实景主图 + 美化预览 + 保存持久化 + 首页同步展示
  const { mockWx } = createWxMock()
  global.wx = mockWx
  const detail = loadPageInstance('pages/detail/index.js', { id: 'blackout' })
  detail.uploadRoomCover()
  assert.equal(detail.data.roomCoverRawUrl, '/tmp/custom-room-cover.jpg')
  assert.equal(detail.data.roomCoverDirty, true)

  await detail.selectEnhancePreset({ currentTarget: { dataset: { preset: 'warm' } } })
  assert.equal(detail.data.enhancePreset, 'warm')
  assert.equal(detail.data.roomCoverUrl, '/tmp/enhanced-room-cover.jpg')

  await detail.applyEnhancedRoomCover()
  assert.equal(detail.data.roomCoverDirty, false)
  const savedOverride = getRoomCoverOverride('blackout')
  assert.ok(savedOverride && savedOverride.presetId === 'warm')

  const catalog = loadPageInstance('pages/catalog/index.js')
  const blackoutCard = catalog.data.galleryItems.find(item => item.id === 'blackout')
  assert.equal(blackoutCard.cover, savedOverride.path)

  // 静态模板检查：彻底移除 AI 实景主图占位
  const detailWxml = fs.readFileSync(path.join(ROOT, 'pages/detail/index.wxml'), 'utf8')
  assert.ok(!detailWxml.includes('AI 实景主图'), 'detail wxml must not contain AI 实景主图')
  assert.ok(!detailWxml.includes('generateAiRoomCover'), 'detail wxml must not bind generateAiRoomCover')
  assert.ok(detailWxml.includes('selectEnhancePreset'), 'detail wxml must wire local enhance presets')
  assert.ok(detailWxml.includes('uploadRoomCover'), 'detail wxml must allow uploading room cover')
})

test('4. 取消预约上门量尺，统一升级为客服咨询服务（在线客服卡片 + 一键复制清单 + 拨号 + 微信）', () => {
  const { mockWx, copied, dialed } = createWxMock()
  global.wx = mockWx
  const product = products[1] // 奶咖遮光帘
  const shopProfile = getShopProfile()
  assert.ok(!shopProfile.servicePromise.includes('上门量尺'), 'default shop profile should remove 上门量尺 copy')

  const budget = estimateCurtainBudget({ product, width: 3.5, pleatRatio: 2.0, includeSheer: true, hardwareId: 'track' })
  const consultText = buildServiceConsultText({
    product,
    scheme: { tone: 4, windowScene: 0, lighting: 1, mountStyle: 1, spliceMode: 1, spliceColor: 1, sheerTone: 0 },
    scene: { sheer: true, sheerProductName: '燕麦白纱帘' },
    budget,
    shopProfile,
    palette,
    windowScenes,
    lightingModes,
    mountStyles,
    spliceModes,
    spliceColors,
    sheerTones
  })
  assert.ok(consultText.includes(product.name))
  assert.ok(consultText.includes('雾霾蓝'))
  assert.ok(consultText.includes('罗马杆打孔'))
  assert.ok(consultText.includes('上下拼色'))
  assert.ok(consultText.includes('燕麦白纱帘'))
  assert.ok(consultText.includes(budget.rangeLabel))
  assert.ok(consultText.includes(shopProfile.businessHours))

  const card = buildContactCardProps({ product, shopProfile })
  assert.ok(card.title.includes(product.name))
  assert.equal(card.path, `/pages/detail/index?id=${product.id}`)
  assert.equal(card.sessionFrom, `curtain_product_${product.id}`)

  // 详情页客服咨询面板交互（在显式配置门店联系方式后验证拨号与复制微信）
  const { saveShopProfile } = require(path.join(ROOT, 'data/store.js'))
  const configuredShop = saveShopProfile({ shopName: '窗边光影志', phone: '13800001111', wechat: 'window_test' })
  const detail = loadPageInstance('pages/detail/index.js', { id: 'blackout' })
  assert.equal(typeof detail.openAppointModal, 'undefined')
  detail.openServiceModal()
  assert.equal(detail.data.showServiceModal, true)
  assert.ok(detail.data.consultSummary.includes('奶咖高精密黑丝遮光帘'))
  detail.copyConsultList()
  assert.ok(copied.length >= 1 && copied[copied.length - 1].includes('奶咖高精密黑丝遮光帘'))
  detail.callShop()
  assert.equal(dialed[dialed.length - 1], configuredShop.phone)
  detail.copyWechat()
  assert.equal(copied[copied.length - 1], configuredShop.wechat)
  detail.closeServiceModal()
  assert.equal(detail.data.showServiceModal, false)

  // 首页客服咨询面板交互
  const catalog = loadPageInstance('pages/catalog/index.js')
  assert.equal(typeof catalog.openAppointmentsModal, 'undefined')
  catalog.openServiceModal()
  assert.equal(catalog.data.showServiceModal, true)
  catalog.copyConsultInfo()
  assert.ok(copied[copied.length - 1].includes(shopProfile.shopName))

  // 静态模板检查：彻底移除预约上门量尺按钮与表单，统一替换为客服咨询服务 + open-type="contact"
  const detailWxml = fs.readFileSync(path.join(ROOT, 'pages/detail/index.wxml'), 'utf8')
  const catalogWxml = fs.readFileSync(path.join(ROOT, 'pages/catalog/index.wxml'), 'utf8')
  assert.ok(!detailWxml.includes('预约免费上门量尺'))
  assert.ok(!detailWxml.includes('showAppointModal'))
  assert.ok(detailWxml.includes('open-type="contact"'))
  assert.ok(detailWxml.includes('show-message-card="true"'))
  assert.ok(detailWxml.includes('客服咨询服务'))
  assert.ok(!catalogWxml.includes('量尺预约'))
  assert.ok(!catalogWxml.includes('showAppointmentsModal'))
  assert.ok(catalogWxml.includes('open-type="contact"'))
  assert.ok(catalogWxml.includes('客服咨询服务'))
})
