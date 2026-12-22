const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const {
  DEFAULT_SHOP_PROFILE,
  DEFAULT_OWNER_PIN,
  getShopProfile,
  saveShopProfile,
  setCloudEnvId,
  isOwnerMode,
  unlockOwnerMode,
  lockOwnerMode,
  updateOwnerPin
} = require('../data/store.js')
const {
  initCloud,
  getCloudStatus,
  resetCloudState,
  uploadMediaIfCloud,
  syncProductsFromCloud,
  saveProductToCloud,
  saveShopProfileToCloud,
  syncShopProfileFromCloud
} = require('../data/cloud.js')
const {
  products,
  allRooms,
  normalizeSellingTags,
  selectProducts,
  describeProduct
} = require('../data/catalog.js')
const { readProducts, upsert } = require('../data/local.js')
const {
  buildPosterModel,
  buildShareAppMessage,
  buildCatalogShareMessage,
  drawSelectionPoster
} = require('../data/poster.js')

function createMockWx(overrides = {}) {
  const storage = new Map()
  const calls = {
    phoneCalls: [],
    clipboard: [],
    toasts: [],
    modals: [],
    openSettings: 0,
    savedAlbums: []
  }
  const mockWx = {
    env: { USER_DATA_PATH: '/mock-user' },
    getStorageSync: key => structuredClone(storage.get(key)),
    setStorageSync: (key, val) => storage.set(key, structuredClone(val)),
    showToast: opts => calls.toasts.push(opts.title),
    showLoading: () => {},
    hideLoading: () => {},
    showModal: opts => {
      calls.modals.push(opts)
      if (opts && opts.success) opts.success({ confirm: true })
    },
    openSetting: opts => {
      calls.openSettings += 1
      if (opts && opts.success) opts.success({ authSetting: { 'scope.writePhotosAlbum': true } })
    },
    makePhoneCall: opts => {
      calls.phoneCalls.push(opts.phoneNumber)
      if (opts.success) opts.success()
    },
    setClipboardData: opts => {
      calls.clipboard.push(opts.data)
      if (opts.success) opts.success()
    },
    previewImage: () => {},
    getWindowInfo: () => ({ pixelRatio: 2 }),
    getFileSystemManager: () => ({
      copyFile: ({ destPath, success }) => success && success(destPath),
      unlink: () => {}
    }),
    ...overrides
  }
  return { mockWx, storage, calls }
}

function createMockCtx() {
  const ops = []
  return {
    ops,
    fillStyle: '',
    font: '',
    setTransform() { ops.push('setTransform') },
    scale() { ops.push('scale') },
    fillRect(...args) { ops.push(['fillRect', ...args]) },
    beginPath() {},
    moveTo() {},
    arcTo() {},
    closePath() {},
    fill() { ops.push('fill') },
    save() {},
    restore() {},
    clip() {},
    drawImage() { ops.push('drawImage') },
    measureText: str => ({ width: String(str).length * 20 }),
    fillText(text, x, y) { ops.push(['fillText', String(text), x, y]) }
  }
}

function loadPage(relPath, args = {}) {
  let def
  global.Page = config => { def = config }
  const resolved = require.resolve(path.join('..', relPath))
  delete require.cache[resolved]
  require(resolved)
  const page = {
    ...def,
    data: structuredClone(def.data),
    setData(patch, cb) {
      for (const [key, value] of Object.entries(patch)) {
        const fields = key.split('.')
        const target = fields.slice(0, -1).reduce((obj, f) => obj[f], this.data)
        target[fields.at(-1)] = value
      }
      if (typeof cb === 'function') cb()
    }
  }
  if (page.onLoad) page.onLoad(args)
  if (page.onShow) page.onShow()
  return page
}

test('cloud sync: gracefully degrades to local mode without envId or wx.cloud, and syncs when configured', async () => {
  const { mockWx } = createMockWx()
  global.wx = mockWx
  resetCloudState()

  // 1. 未配置 envId：无报错降级本地模式
  const statusNoEnv = initCloud('')
  assert.equal(statusNoEnv.ready, false)
  assert.equal(statusNoEnv.mode, 'local')

  const uploadLocal = await uploadMediaIfCloud('/local/a.jpg')
  assert.equal(uploadLocal.uploaded, false)
  assert.equal(uploadLocal.path, '/local/a.jpg')

  const syncLocal = await syncProductsFromCloud()
  assert.equal(syncLocal.ok, false)
  assert.equal(syncLocal.mode, 'local')

  // 2. 配置 envId 但缺少 wx.cloud：依旧优雅降级
  setCloudEnvId('cloud1-demo-env')
  const statusNoSdk = initCloud()
  assert.equal(statusNoSdk.ready, false)
  assert.equal(statusNoSdk.mode, 'local')

  // 3. 配置 envId 且存在 wx.cloud：正常初始化、上传文件、读写集合
  const cloudDbDocs = {
    products: new Map(),
    shop_profile: new Map()
  }
  let initedEnv = ''
  mockWx.cloud = {
    init: ({ env }) => { initedEnv = env },
    uploadFile: ({ cloudPath, success }) => {
      success({ fileID: `cloud://cloud1-demo-env.bucket/${cloudPath}` })
    },
    database: () => ({
      collection: name => ({
        limit: () => ({
          get: async () => ({ data: Array.from(cloudDbDocs[name].values()) })
        }),
        doc: id => ({
          get: async () => ({ data: cloudDbDocs[name].get(id) || null }),
          set: async ({ data }) => { cloudDbDocs[name].set(id, { _id: id, ...data }) },
          remove: async () => { cloudDbDocs[name].delete(id) }
        })
      })
    })
  }

  const statusReady = initCloud('cloud1-demo-env')
  assert.equal(statusReady.ready, true)
  assert.equal(statusReady.mode, 'cloud')
  assert.equal(initedEnv, 'cloud1-demo-env')
  assert.equal(getCloudStatus().ready, true)

  const uploaded = await uploadMediaIfCloud('/saved/photo.jpg', 'curtains/media')
  assert.equal(uploaded.uploaded, true)
  assert.match(uploaded.path, /^cloud:\/\/cloud1-demo-env\.bucket\/curtains\/media\//)

  const saveRes = await saveProductToCloud({
    id: 'cloud-p1',
    name: '云端奶油雪尼尔帘',
    category: '遮光帘',
    room: '卧室',
    kind: 0,
    roomIndex: 1,
    position: 0,
    mediaType: 'image',
    mediaPath: uploaded.path,
    shadingRate: '95% 全遮光',
    priceLabel: '¥78/米起'
  })
  assert.equal(saveRes.ok, true)

  const pullRes = await syncProductsFromCloud()
  assert.equal(pullRes.ok, true)
  assert.equal(pullRes.items.some(p => p.id === 'cloud-p1' && p.cloudSynced), true)
  assert.equal(readProducts().some(p => p.id === 'cloud-p1'), true)

  const shopSave = await saveShopProfileToCloud({ shopName: '星港暖居窗帘', phone: '13900001111' })
  assert.equal(shopSave.ok, true)
  const shopPull = await syncShopProfileFromCloud()
  assert.equal(shopPull.ok, true)
  assert.equal(shopPull.profile.shopName, '星港暖居窗帘')

  resetCloudState()
})

test('owner mode & shop card: default customer mode hides admin controls, PIN unlocks and edits shop card', async () => {
  const { mockWx, calls } = createMockWx()
  global.wx = mockWx
  global.getCurrentPages = () => [{}, {}]
  resetCloudState()

  // 默认顾客模式
  assert.equal(isOwnerMode(), false)
  assert.equal(unlockOwnerMode('0000').ok, false)
  assert.equal(isOwnerMode(), false)

  const catalog = loadPage('pages/catalog/index')
  assert.equal(catalog.data.ownerMode, false)
  assert.equal(catalog.data.personalMode, false)
  assert.equal(catalog.data.shopProfile.shopName, '窗边光影志')
  assert.equal(DEFAULT_SHOP_PROFILE.phone, '')

  // 配置联系方式后测试拨号 & 复制微信能力
  const savedCard = saveShopProfile({ phone: '13800138000', wechat: 'curtain_demo' })
  catalog.setData({ shopProfile: savedCard })
  catalog.callShop()
  catalog.copyWechat()
  assert.equal(calls.phoneCalls[0], savedCard.phone)
  assert.equal(calls.clipboard[0], savedCard.wechat)

  // 解锁老板模式
  catalog.openOwnerEntry()
  assert.equal(catalog.data.showPinModal, true)
  catalog.onPinInput({ detail: { value: DEFAULT_OWNER_PIN } })
  catalog.submitOwnerPin()
  assert.equal(catalog.data.ownerMode, false)
  catalog.setData({ nextPin: 'test392', confirmPin: 'test392' })
  catalog.submitOwnerPin()
  assert.equal(catalog.data.ownerMode, true)
  assert.equal(isOwnerMode(), true)

  // 编辑门店名片并保存
  catalog.openShopEditor()
  catalog.onShopField({ currentTarget: { dataset: { field: 'shopName' } }, detail: { value: '云锦窗帘定制馆' } })
  catalog.onShopField({ currentTarget: { dataset: { field: 'wechat' } }, detail: { value: 'yunjin_888' } })
  await catalog.saveShopEditor()
  assert.equal(getShopProfile().shopName, '云锦窗帘定制馆')
  assert.equal(getShopProfile().wechat, 'yunjin_888')

  // 修改口令并退出老板模式
  assert.equal(updateOwnerPin('test392', 'test817').ok, true)
  catalog.exitOwnerMode()
  assert.equal(catalog.data.ownerMode, false)
  assert.equal(unlockOwnerMode(DEFAULT_OWNER_PIN).ok, false)
  assert.equal(unlockOwnerMode('test817').ok, true)
  lockOwnerMode()

  // 验证 WXML 模板中顾客态隐藏录入/编辑/删除
  const catalogWxml = fs.readFileSync(path.resolve(__dirname, '../pages/catalog/index.wxml'), 'utf8')
  const detailWxml = fs.readFileSync(path.resolve(__dirname, '../pages/detail/index.wxml'), 'utf8')
  assert.match(catalogWxml, /wx:if="\{\{ownerMode\}\}"[^>]*url="\/pages\/editor\/index"/)
  assert.match(detailWxml, /wx:if="\{\{ownerMode\}\}"[^>]*class="tools"/)
})

test('selling tags: normalizes legacy data, filters by shading/style, and persists from editor', () => {
  const { mockWx } = createMockWx()
  global.wx = mockWx

  // 旧数据无卖点字段时优雅兜底
  const legacyTags = normalizeSellingTags({ id: 'old-1', name: '旧款布帘' })
  assert.deepEqual(legacyTags, { shadingRate: '', materialTag: '', priceLabel: '', styleTags: [] })

  // 内置样板均已补齐卖点标签
  for (const item of products) {
    assert.ok(item.shadingRate, `${item.id} should have shadingRate`)
    assert.ok(item.materialTag, `${item.id} should have materialTag`)
    assert.ok(item.priceLabel, `${item.id} should have priceLabel`)
    assert.ok(Array.isArray(item.styleTags) && item.styleTags.length > 0, `${item.id} should have styleTags`)
  }

  // 多维筛选：按遮光率、风格、标签关键词
  const fullShadingIds = selectProducts('全部', '', products, allRooms, { shading: '95% 全遮光' }).map(p => p.id)
  assert.ok(fullShadingIds.includes('blackout') && fullShadingIds.length >= 1)
  const frenchIds = selectProducts('全部', '', products, allRooms, { style: '法式复古' }).map(p => p.id)
  assert.deepEqual(frenchIds, ['sheer', 'marble-jacquard'])
  const chenilleIds = selectProducts('全部', '雪尼尔', products, allRooms).map(p => p.id)
  assert.ok(chenilleIds.includes('blackout') && chenilleIds.length >= 1)

  // upsert 持久化卖点标签
  const saved = upsert({
    name: '客厅法式奶油雪尼尔帘',
    kind: 0,
    room: 0,
    position: 0,
    mediaType: 'image',
    shadingRate: '95% 全遮光',
    materialTag: '高精密雪尼尔',
    priceLabel: '¥98/米起',
    styleTags: ['奶油风', '法式复古']
  }, null, '/saved/new.jpg')
  assert.equal(saved.shadingRate, '95% 全遮光')
  assert.equal(saved.materialTag, '高精密雪尼尔')
  assert.equal(saved.priceLabel, '¥98/米起')
  assert.deepEqual(saved.styleTags, ['奶油风', '法式复古'])
  assert.equal(describeProduct(saved).shadingRate, '95% 全遮光')
})

test('poster generator & WeChat sharing: builds model, renders canvas 2D, handles album auth fallback, and builds share configs', async () => {
  const albumAttempts = []
  let denyFirstAlbum = true
  const { mockWx, calls } = createMockWx({
    saveImageToPhotosAlbum: ({ filePath, success, fail, complete }) => {
      albumAttempts.push(filePath)
      if (denyFirstAlbum) {
        denyFirstAlbum = false
        fail && fail({ errMsg: 'saveImageToPhotosAlbum:fail auth deny' })
      } else {
        calls.savedAlbums.push(filePath)
        success && success()
      }
      complete && complete()
    }
  })
  global.wx = mockWx
  global.getCurrentPages = () => [{}, {}]
  saveShopProfile({ shopName: '暖居测试门店', phone: '13811112222', wechat: 'nuanju_test' })

  const sample = products.find(p => p.id === 'blackout')
  const model = buildPosterModel({
    product: sample,
    scheme: { room: 1, windowScene: 1, lighting: 1, layerMode: 0, opening: 45 },
    personalMode: true,
    shopProfile: getShopProfile(),
    previewImage: sample.roomCover,
    previewView: 'room',
    now: new Date('2026-12-07T03:00:00Z')
  })
  assert.equal(model.title, '奶咖高精密黑丝遮光帘')
  assert.equal(model.personalMode, true)
  assert.equal(model.priceLabel, '')
  assert.ok(model.tags.includes('95% 全遮光'))
  assert.equal(model.shop.shopName, '暖居测试门店')
  assert.equal(model.pairingLines.length, 4)

  // Canvas 2D 绘制（含图片加载成功与失败兜底）
  const mockCanvas = { width: 0, height: 0 }
  const ctxOk = createMockCtx()
  const resOk = await drawSelectionPoster(mockCanvas, ctxOk, model, {
    loadImage: async () => ({ width: 800, height: 600 })
  })
  assert.equal(resOk.hasImage, true)
  assert.ok(ctxOk.ops.includes('drawImage'))

  const ctxFallback = createMockCtx()
  const resFallback = await drawSelectionPoster(mockCanvas, ctxFallback, model, {
    loadImage: async () => null
  })
  assert.equal(resFallback.hasImage, false)
  assert.ok(ctxFallback.ops.some(op => Array.isArray(op) && op[0] === 'fillText' && op[1].includes('奶咖高精密黑丝遮光帘')))

  // 分享配置（个人记录模式不附带价格）
  const detailShare = buildShareAppMessage({ personalMode: true, product: sample, shopProfile: getShopProfile(), sceneSummary: '飘窗·午后暖阳' })
  assert.match(detailShare.title, /奶咖高精密黑丝遮光帘/)
  assert.ok(!detailShare.title.includes('¥'))
  assert.match(detailShare.path, /^\/pages\/detail\/index\?id=blackout/)
  assert.equal(detailShare.imageUrl, sample.roomCover)

  const catalogShare = buildCatalogShareMessage({ shopProfile: getShopProfile(), totalCount: 4 })
  assert.match(catalogShare.title, /暖居测试门店/)
  assert.equal(catalogShare.path, '/pages/catalog/index')

  // 详情页 onShareAppMessage & 相册拒绝后引导 openSetting 自动重试
  const detail = loadPage('pages/detail/index', { id: 'blackout' })
  const pageShare = detail.onShareAppMessage()
  assert.match(pageShare.path, /^\/pages\/detail\/index\?id=blackout/)

  detail.setData({ posterImagePath: '/tmp/poster.png', posterVisible: true })
  detail.savePosterToAlbum()
  assert.equal(calls.modals.length, 1)
  assert.equal(calls.openSettings, 1)
  assert.equal(calls.savedAlbums.length, 1)
  assert.equal(calls.savedAlbums[0], '/tmp/poster.png')
})
