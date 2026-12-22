const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const {
  windowScenes,
  CUSTOM_WINDOW_PRESETS,
  normalizeWindowRect,
  lightingModes,
  pairSceneFor
} = require('../data/curtains.js')
const {
  products,
  WHOLE_HOUSE_PACKAGES,
  normalizeCasePhotos,
  resolvePackages,
  describeProduct,
  withLocal
} = require('../data/catalog.js')
const {
  readWishlistIds,
  toggleWishlist,
  removeFromWishlist,
  clearWishlist,
  buildCompareItems
} = require('../data/wishlist.js')
const {
  parseUnitPrice,
  estimateCurtainBudget,
  validateAppointmentForm,
  readAppointments,
  saveAppointment,
  updateAppointmentStatus,
  deleteAppointment
} = require('../data/estimator.js')
const {
  resetCloudState,
  saveAppointmentToCloud,
  syncAppointmentsFromCloud
} = require('../data/cloud.js')
const {
  computeCustomWindowBounds,
  computeCurtainStrips
} = require('../components/photo-tryon-canvas/geometry.js')
const { TryonRenderer, DIRTY_ALL } = require('../components/photo-tryon-canvas/renderer.js')

const root = path.resolve(__dirname, '..')

function createMockWx(extra = {}) {
  const storage = new Map()
  const files = new Set()
  const toasts = []
  const previews = []
  const nav = []
  const wxMock = {
    env: { USER_DATA_PATH: '/saved' },
    getStorageSync: key => structuredClone(storage.get(key)),
    setStorageSync: (key, val) => storage.set(key, structuredClone(val)),
    getFileSystemManager: () => ({
      copyFile({ destPath, success }) { files.add(destPath); success() },
      unlink({ filePath }) { files.delete(filePath) }
    }),
    showToast: ({ title }) => toasts.push(title),
    previewImage: opts => previews.push(opts),
    navigateTo: ({ url }) => nav.push(url),
    navigateBack: () => nav.push('back'),
    redirectTo: ({ url }) => nav.push(url),
    reLaunch: ({ url }) => nav.push(url),
    ...extra
  }
  return { wxMock, storage, files, toasts, previews, nav }
}

function makeMockCtx() {
  const ops = []
  const ctx = {
    setTransform() {},
    save() {},
    restore() {},
    clearRect(...a) { ops.push(['clearRect', ...a]) },
    fillRect(...a) { ops.push(['fillRect', ...a]) },
    strokeRect(...a) { ops.push(['strokeRect', ...a]) },
    beginPath() {},
    moveTo() {},
    arcTo() {},
    closePath() {},
    fill() { ops.push(['fill']) },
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
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetY: 0
  }
  return { ctx, ops }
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

test('custom window photo try-on: bounds mapping, renderer cover draw & detail page flow', () => {
  const customScene = windowScenes.find(item => item.isCustomPhoto)
  assert.ok(customScene, 'windowScenes should include custom_photo scene')
  assert.equal(customScene.label, '自家窗户')
  assert.ok(CUSTOM_WINDOW_PRESETS.length >= 3)

  const norm = normalizeWindowRect({ x: -0.5, y: 0.9, w: 0.1, h: 1.5 })
  assert.ok(norm.w >= 0.24 && norm.w <= 0.94)
  assert.ok(norm.h >= 0.24 && norm.h <= 0.92)
  assert.ok(norm.x >= 0.02 && norm.x + norm.w <= 0.981)

  const bayBounds = computeCustomWindowBounds(CUSTOM_WINDOW_PRESETS[1].rect)
  const floorBounds = computeCustomWindowBounds(CUSTOM_WINDOW_PRESETS[0].rect)
  assert.ok(floorBounds.bottomRatio > bayBounds.bottomRatio)

  const strips = computeCurtainStrips({
    widthPct: 34, side: 'left', canvasW: 360, canvasH: 220,
    viewAngle: 0, opening: 0, highQuality: true,
    topRatio: bayBounds.topRatio, bottomRatio: bayBounds.bottomRatio,
    leftRatio: bayBounds.leftRatio, rightRatio: bayBounds.rightRatio
  })
  assert.ok(strips.length > 0)
  assert.ok(Math.abs(strips[0].dx - 360 * bayBounds.leftRatio) < 3)

  // TryonRenderer 在自家窗户模式下绘制顾客上传底图并叠加光照与布纹
  const { ctx, ops } = makeMockCtx()
  const renderer = new TryonRenderer({ width: 360, height: 220 }, ctx)
  renderer.resize(360, 220, 2)
  const customIdx = windowScenes.findIndex(item => item.isCustomPhoto)
  const scene = pairSceneFor({ windowScene: customIdx, lighting: 2, opening: 28, layerMode: 0 })
  const bgPhoto = { source: { id: 'my-window-photo' }, width: 1200, height: 800 }
  const fabricTex = { source: { id: 'fabric-tex' }, width: 400, height: 400 }
  renderer.render({
    ...scene,
    opening: 28,
    currentAngle: 0,
    isDragging: false,
    animating: false,
    textureEntry: fabricTex,
    bgPhotoEntry: bgPhoto,
    customWindowRect: CUSTOM_WINDOW_PRESETS[1].rect,
    tintStrength: 0
  }, DIRTY_ALL)

  const drawImages = ops.filter(([op]) => op === 'drawImage')
  assert.ok(drawImages.some(op => op[1] === bgPhoto.source), 'should draw custom window background photo')
  assert.ok(drawImages.some(op => op[1] === fabricTex.source), 'should draw curtain fabric texture over photo')

  // 详情页交互：选自家窗户照片、切预设、微调、清除
  const { wxMock } = createMockWx({
    chooseMedia({ success }) {
      success({ tempFiles: [{ tempFilePath: '/tmp/my-window.jpg', size: 512000 }] })
    }
  })
  global.wx = wxMock
  global.getCurrentPages = () => [{}, {}]

  const detail = loadPage('detail', { id: 'blackout' })
  detail.chooseCustomWindowPhoto()
  assert.equal(detail.data.customBgImage, '/tmp/my-window.jpg')
  assert.equal(detail.data.previewView, 'tryon')
  assert.equal(detail.data.scene.windowScene.isCustomPhoto, true)

  detail.chooseCustomWindowPreset({ currentTarget: { dataset: { key: 'casement' } } })
  assert.equal(detail.data.customWindowPreset, 'casement')
  detail.onCustomWindowSlider({ currentTarget: { dataset: { field: 'w' } }, detail: { value: 70 } })
  assert.equal(detail.data.customWindowPreset, 'custom')
  assert.equal(detail.data.cwW, 70)

  detail.clearCustomWindowPhoto()
  assert.equal(detail.data.customBgImage, '')
})

test('wishlist: toggle persistence, compare builder (2-4 items) and catalog/detail sync', () => {
  const { wxMock } = createMockWx()
  global.wx = wxMock
  global.getCurrentPages = () => [{}, {}]

  clearWishlist()
  assert.deepEqual(readWishlistIds(), [])

  const r1 = toggleWishlist('blackout')
  assert.equal(r1.saved, true)
  assert.equal(r1.count, 1)

  toggleWishlist('linen')
  toggleWishlist('sheer')
  toggleWishlist('roller')
  toggleWishlist('non-existent-id')

  const compare = buildCompareItems(readWishlistIds(), products, 4)
  assert.equal(compare.length, 4)
  assert.ok(compare.every(item => item.name && item.priceLabel && item.shadingRate))

  removeFromWishlist('roller')
  assert.equal(readWishlistIds().includes('roller'), false)

  const catalog = loadPage('catalog')
  assert.equal(catalog.data.wishlistCount, 4)
  catalog.openWishlistModal()
  assert.equal(catalog.data.showWishlistModal, true)
  assert.equal(catalog.data.compareItems.length, 3)

  catalog.toggleWishlistItem({ currentTarget: { dataset: { id: 'blackout' } } })
  assert.equal(catalog.data.wishlistIds.includes('blackout'), false)
})

test('budget estimator & free measurement appointment: price parsing, math, validation & local/cloud fallback', async () => {
  const { wxMock } = createMockWx()
  global.wx = wxMock
  global.getCurrentPages = () => [{}, {}]
  resetCloudState()

  // 单价解析：米价 / ㎡价 / 无法解析按类目兜底
  assert.deepEqual(parseUnitPrice('¥68/米起', '遮光帘'), { unitPrice: 68, unitType: 'meter', parsed: true })
  assert.deepEqual(parseUnitPrice('¥85/㎡起', '卷帘 / 百叶'), { unitPrice: 85, unitType: 'sqm', parsed: true })
  assert.deepEqual(parseUnitPrice('到店面议', '布艺帘'), { unitPrice: 78, unitType: 'meter', parsed: false })

  // 预算估算：3.0m * 2.0倍 * 68 = 408；窗纱 6.0 * 38 = 228；静音滑轨双轨 3.0 * 38 * 1.6 = 182
  const est = estimateCurtainBudget({
    product: products.find(p => p.id === 'blackout'),
    width: 3.0,
    pleatRatio: 2.0,
    includeSheer: true,
    hardwareId: 'track'
  })
  assert.equal(est.fabricCost, 408)
  assert.equal(est.sheerCost, 228)
  assert.equal(est.hardwareCost, 182)
  assert.equal(est.baseTotal, 818)
  assert.ok(est.minTotal < est.baseTotal && est.maxTotal > est.baseTotal)
  assert.match(est.rangeLabel, /^¥\d+ ~ ¥\d+$/)

  // 卷帘按面积计价
  const rollerEst = estimateCurtainBudget({
    product: products.find(p => p.id === 'roller'),
    width: 2.0,
    height: 2.5,
    includeSheer: false,
    hardwareId: 'none'
  })
  assert.equal(rollerEst.unitType, 'sqm')
  assert.equal(rollerEst.fabricQuantity, 5)
  assert.equal(rollerEst.fabricCost, 425)
  assert.equal(rollerEst.hardwareCost, 0)

  // 预约表单校验与存储
  assert.equal(validateAppointmentForm({ customerName: '', contact: '13800138000' }).ok, false)
  assert.equal(validateAppointmentForm({ customerName: '林女士', contact: '123' }).ok, false)

  const saved = saveAppointment({
    customerName: '林女士',
    contact: '13800138000',
    community: '阳光花园二期',
    windowCount: '4扇窗',
    productId: 'blackout',
    productName: '奶咖遮光帘',
    budgetRange: est.rangeLabel
  })
  assert.equal(saved.ok, true)
  assert.equal(readAppointments().length, 1)

  // 无云环境时优雅降级
  const cloudWrite = await saveAppointmentToCloud(saved.item)
  assert.equal(cloudWrite.ok, false)
  assert.equal(cloudWrite.mode, 'local')
  const cloudSync = await syncAppointmentsFromCloud()
  assert.equal(cloudSync.mode, 'local')
  assert.equal(cloudSync.items.length, 1)

  // 老板模式更新状态 & 删除
  const updated = updateAppointmentStatus(saved.item.id, 'contacted')
  assert.equal(updated.ok, true)
  assert.equal(updated.list[0].status, 'contacted')

  const removed = deleteAppointment(saved.item.id)
  assert.equal(removed.ok, true)
  assert.equal(readAppointments().length, 0)
})

test('whole-house packages, casePhotos normalization, editor case management & compact detail WXSS', async () => {
  // 全屋套餐解析
  assert.ok(WHOLE_HOUSE_PACKAGES.length >= 2)
  const resolved = resolvePackages(products)
  assert.equal(resolved.length, WHOLE_HOUSE_PACKAGES.length)
  assert.ok(resolved.every(pkg => pkg.rooms.length >= 2 && pkg.rooms.every(r => r.productName && r.productCover)))

  // 案例图集规范化（最多6张，兼容旧数据无 casePhotos）
  assert.deepEqual(normalizeCasePhotos(undefined), [])
  assert.deepEqual(normalizeCasePhotos(['a.jpg', 'a.jpg', '', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg', 'g.jpg']).length, 6)
  const legacyProduct = describeProduct({ id: 'old-1', name: '旧款', category: '遮光帘', room: '卧室' })
  assert.deepEqual(legacyProduct.casePhotos, [])
  assert.equal(withLocal([{ id: 'old-2', name: '旧款2', category: '布艺帘', room: '客厅' }])[0].casePhotos.length, 0)

  // 编辑器追加与删除案例图 + 保存持久化
  const { wxMock, previews } = createMockWx({
    chooseMedia({ mediaType, success, complete }) {
      const type = mediaType[0]
      success({
        tempFiles: [
          { tempFilePath: `/tmp/pick-${type}-1.jpg`, size: 12000 },
          { tempFilePath: `/tmp/pick-${type}-2.jpg`, size: 14000 }
        ]
      })
      if (complete) complete()
    }
  })
  global.wx = wxMock
  global.getCurrentPages = () => [{}, {}]

  require('../data/store.js').setOwnerMode(true)
  const editor = loadPage('editor')
  editor.onName({ detail: { value: '客厅奶油遮光帘' } })
  editor.pickMedia({ currentTarget: { dataset: { type: 'image' } } })
  editor.pickCasePhotos()
  assert.equal(editor.data.casePhotos.length, 2)
  editor.removeCasePhoto({ currentTarget: { dataset: { index: 0 } } })
  assert.equal(editor.data.casePhotos.length, 1)
  await editor.save()

  // 详情页客户实拍全屏预览
  const detail = loadPage('detail', { id: 'blackout' })
  assert.ok(detail.data.product.casePhotos.length >= 2)
  detail.previewCasePhoto({ currentTarget: { dataset: { url: detail.data.product.casePhotos[0] } } })
  assert.equal(previews.length, 1)
  assert.equal(previews[0].urls.length, detail.data.product.casePhotos.length)

  // 详情页 UI 紧凑化修复核验：显式覆盖小程序 button 默认宽度与外边距
  const detailWxss = fs.readFileSync(path.join(root, 'pages/detail/index.wxss'), 'utf8')
  assert.match(detailWxss, /\.option[^{]*\{[^}]*width:\s*auto/i, 'detail .option must override default button width')
  assert.match(detailWxss, /\.option[^{]*\{[^}]*margin:\s*0/i, 'detail .option must reset default button margin')
  assert.match(detailWxss, /\.options[^{]*\{[^}]*flex-wrap:\s*wrap/i, 'detail .options must wrap horizontally')
})
