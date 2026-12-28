const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const {
  PLEAT_RATIOS,
  CRAFT_OPTIONS,
  TRACK_OPTIONS,
  ACCESSORY_OPTIONS,
  validateQuoteInput,
  calculateCurtainQuote,
  formatQuoteClipboardText
} = require('../components/quote-calculator/quote-engine.js')
const {
  isAlbumPermissionDenied,
  buildCommercialPosterModel,
  renderCommercialPoster
} = require('../components/share-poster/poster-engine.js')
const {
  validateBookingForm,
  maskPhone,
  buildReceiptCopyText,
  submitBookingLead
} = require('../components/booking-modal/lead-adapter.js')
const { products } = require('../data/catalog.js')

const ROOT = path.resolve(__dirname, '..')

function createMockCtx() {
  const texts = []
  const ops = []
  return {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    setTransform() { ops.push('setTransform') },
    scale() {},
    save() { ops.push('save') },
    restore() { ops.push('restore') },
    beginPath() {},
    moveTo() {},
    arcTo() {},
    closePath() {},
    clip() { ops.push('clip') },
    fill() { ops.push('fill') },
    stroke() { ops.push('stroke') },
    fillRect() { ops.push('fillRect') },
    drawImage() { ops.push('drawImage') },
    measureText(str) { return { width: String(str || '').length * 16 } },
    fillText(str) { texts.push(String(str || '')) },
    _texts: texts,
    _ops: ops
  }
}

function createComponentInstance(relPath, initialProps = {}) {
  let def = null
  global.Component = d => { def = d }
  const full = path.resolve(ROOT, relPath)
  delete require.cache[full]
  require(full)

  const props = {}
  for (const [k, spec] of Object.entries(def.properties || {})) {
    props[k] = initialProps[k] !== undefined ? initialProps[k] : spec.value
  }
  const events = []
  const inst = {
    properties: props,
    data: JSON.parse(JSON.stringify(def.data || {})),
    setData(patch, cb) {
      Object.assign(this.data, patch || {})
      if (typeof cb === 'function') cb()
    },
    triggerEvent(name, detail) {
      events.push({ name, detail })
    },
    _events: events,
    ...(def.methods || {})
  }
  if (def.lifetimes && typeof def.lifetimes.attached === 'function') {
    def.lifetimes.attached.call(inst)
  }
  return inst
}

function loadPage(relPath, options = {}) {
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
      Object.assign(this.data, patch || {})
      if (typeof cb === 'function') cb()
    },
    selectComponent: () => null
  }
  if (inst.onLoad) inst.onLoad(options)
  if (inst.onShow) inst.onShow()
  return inst
}

test('1. 智能窗帘报价器纯函数：正常算价、工艺/轨道/配件分项与超高损耗', () => {
  assert.deepEqual(PLEAT_RATIOS.map(p => p.value), [1.8, 2.0, 2.5])
  assert.deepEqual(CRAFT_OPTIONS.map(c => c.id), ['korean_pleat', 'grommet', 'snake_wave'])
  assert.ok(TRACK_OPTIONS.length >= 4)
  assert.ok(ACCESSORY_OPTIONS.length >= 4)

  const q1 = calculateCurtainQuote({
    product: { name: '奶咖遮光帘', category: '遮光帘', priceLabel: '¥80/米' },
    width: 3.0,
    height: 2.7,
    pleatRatio: 2.0,
    craftId: 'korean_pleat',
    trackId: 'silent_track',
    accessories: ['sheer', 'tieback']
  })
  assert.equal(q1.valid, true)
  assert.equal(q1.heightFactor, 1.0)
  assert.equal(q1.totalFabricMeters, 6.0)
  assert.equal(q1.fabricCost, 480) // 6m * 80
  assert.equal(q1.craftCost, 108) // 6m * 18
  assert.equal(q1.sheerMeters, 6.0)
  assert.equal(q1.sheerCost, 228) // 6m * 38
  assert.equal(q1.trackCost, Math.round(3.0 * 45 * 1.6)) // 双轨系数 1.6 -> 216
  assert.equal(q1.otherAccessoriesCost, 35) // tieback 35
  assert.equal(q1.totalCost, 480 + 108 + 216 + 228 + 35)
  assert.ok(q1.rangeLabel.startsWith('¥') && q1.rangeLabel.includes('~'))
  assert.equal(q1.breakdown.length, 5)

  // 超高窗（>2.8m）触发 1.25x 损耗系数与提醒；电动轨叠加电机基价；蛇形帘+罗马杆提示兼容警告
  const q2 = calculateCurtainQuote({
    unitPrice: 100,
    width: 4.0,
    height: 3.2,
    pleatRatio: 2.5,
    craftId: 'snake_wave',
    trackId: 'electric_track',
    accessories: ['install']
  })
  assert.equal(q2.valid, true)
  assert.equal(q2.heightFactor, 1.25)
  assert.equal(q2.totalFabricMeters, 12.5) // 4 * 2.5 * 1.25
  assert.equal(q2.fabricCost, 1250)
  assert.equal(q2.craftCost, Math.round(12.5 * 26))
  assert.equal(q2.trackCost, 4.0 * 260 + 580)
  assert.ok(q2.warnings.some(w => w.includes('2.8m')))

  const text = formatQuoteClipboardText(q1, {
    product: { name: '奶咖遮光帘', category: '遮光帘', priceLabel: '¥80/米' },
    shopProfile: { shopName: '木语高定窗帘' }
  })
  assert.ok(text.includes('木语高定窗帘'))
  assert.ok(text.includes('奶咖遮光帘'))
  assert.ok(text.includes('2倍褶'))
  assert.ok(text.includes('韩褶'))
  assert.ok(text.includes(`¥${q1.totalCost}`))
})

test('2. 智能窗帘报价器边界校验与非法输入兜底', () => {
  const v = validateQuoteInput({
    width: 0.1,
    height: 9.9,
    windowCount: 0,
    pleatRatio: 3.5,
    craftId: 'unknown',
    trackId: 'bad_track',
    accessories: ['sheer', 'sheer', 'invalid_acc']
  })
  assert.equal(v.valid, false)
  assert.ok(v.errors.length >= 5)
  assert.equal(v.normalized.width, 0.5)
  assert.equal(v.normalized.height, 5.0)
  assert.equal(v.normalized.windowCount, 1)
  assert.equal(v.normalized.pleatRatio, 2.0)
  assert.equal(v.normalized.craft.id, 'korean_pleat')
  assert.equal(v.normalized.track.id, 'silent_track')
  assert.deepEqual(v.normalized.accessories, ['sheer'])

  // 蛇形帘搭配罗马杆给出兼容性警告
  const vWarn = validateQuoteInput({ width: 3.0, height: 2.6, pleatRatio: 2.0, craftId: 'snake_wave', trackId: 'roman_rod' })
  assert.equal(vWarn.valid, true)
  assert.ok(vWarn.warnings.some(w => w.includes('蛇形帘')))
})

test('3. 智能报价器组件交互：滑块/工艺/配件切换、复制报价单与带入预约量尺', () => {
  const copied = []
  global.wx = {
    showToast() {},
    setClipboardData(opts) {
      copied.push(opts.data)
      if (opts.success) opts.success()
    }
  }
  const comp = createComponentInstance('components/quote-calculator/index.js', {
    product: products[1],
    shopProfile: { shopName: '木语展厅' },
    expanded: true
  })
  comp.onWidthSlider({ detail: { value: 35 } })
  assert.equal(comp.data.quote.input.width, 3.5)
  comp.selectPleat({ currentTarget: { dataset: { ratio: 2.5 } } })
  assert.equal(comp.data.quote.input.pleatRatio, 2.5)
  comp.selectCraft({ currentTarget: { dataset: { id: 'snake_wave' } } })
  assert.equal(comp.data.quote.input.craftId, 'snake_wave')
  comp.toggleAccessory({ currentTarget: { dataset: { id: 'install' } } })
  assert.equal(comp.data.accessoryMap.install, true)

  comp.copyQuoteSheet()
  assert.equal(copied.length, 1)
  assert.ok(copied[0].includes('蛇形帘'))

  comp.carryToBooking()
  const bookEvt = comp._events.find(e => e.name === 'book')
  assert.ok(bookEvt && bookEvt.detail && bookEvt.detail.rangeLabel.startsWith('¥'))
  assert.ok(bookEvt.detail.summaryText.includes('3.5m'))
})

test('4. Canvas 2D 离屏分享海报合成、相册权限拒绝兜底与微信转发/朋友圈配置', async () => {
  const product = products[1]
  const quote = calculateCurtainQuote({ product, width: 3.0, height: 2.7, pleatRatio: 2.0 })
  const model = buildCommercialPosterModel({
    product,
    quote,
    shopProfile: { shopName: '雅韵窗帘馆', phone: '13800138000', wechat: 'yayun_curtain', address: '红星美凯龙 3F' },
    sceneSummary: '落地窗 · 日间柔和光'
  })
  assert.equal(model.shopName, '雅韵窗帘馆')
  assert.ok(model.priceLabel.length > 0)
  assert.ok(model.fabricTags.length > 0)
  assert.ok(model.contactLine.includes('13800138000'))
  assert.ok(model.quoteBadge.includes(quote.rangeLabel))

  const ctx = createMockCtx()
  const canvas = { width: 0, height: 0 }
  const renderRes = await renderCommercialPoster(canvas, ctx, model, {
    width: 750,
    height: 1220,
    dpr: 2,
    loadImage: async () => ({ width: 800, height: 600 })
  })
  assert.equal(renderRes.hasCoverImage, true)
  assert.equal(renderRes.hasQrImage, false)
  assert.equal(canvas.width, 1500)
  assert.equal(canvas.height, 2440)
  assert.ok(ctx._texts.some(t => t.includes('雅韵窗帘馆')))
  assert.ok(ctx._texts.some(t => t.includes('小程序码')))
  assert.ok(ctx._ops.includes('drawImage'))

  assert.equal(isAlbumPermissionDenied({ errMsg: 'saveImageToPhotosAlbum:fail auth deny' }), true)
  assert.equal(isAlbumPermissionDenied({ errMsg: 'saveImageToPhotosAlbum:fail cancel' }), false)

  // 组件层保存相册拒绝权限 → 触发 openSetting 引导模态框与兜底提示
  let modalOpened = false
  let openSettingCalled = false
  let saveAttempts = 0
  global.wx = {
    showToast() {},
    showModal(opts) {
      modalOpened = true
      if (opts.success) opts.success({ confirm: true })
    },
    openSetting(opts) {
      openSettingCalled = true
      if (opts.success) opts.success({ authSetting: { 'scope.writePhotosAlbum': true } })
    },
    saveImageToPhotosAlbum(opts) {
      saveAttempts++
      if (saveAttempts === 1) {
        opts.fail && opts.fail({ errMsg: 'saveImageToPhotosAlbum:fail auth deny' })
      } else {
        opts.success && opts.success()
      }
    }
  }
  const posterComp = createComponentInstance('components/share-poster/index.js', { visible: true, product })
  posterComp.setData({ posterImagePath: '/tmp/poster.png' })
  posterComp.saveToAlbum()
  assert.equal(modalOpened, true)
  assert.equal(openSettingCalled, true)
  assert.equal(saveAttempts, 2)

  // 详情页与展厅页转发与朋友圈配置 + showShareMenu
  const shareMenuCalls = []
  global.wx = {
    env: { USER_DATA_PATH: '/mock' },
    getStorageSync: () => undefined,
    setStorageSync() {},
    showToast() {},
    showShareMenu(opts) { shareMenuCalls.push(opts) }
  }
  const detail = loadPage('pages/detail/index.js', { id: 'blackout' })
  const blackout = products.find(p => p.id === 'blackout')
  const detailShare = detail.onShareAppMessage()
  const detailTimeline = detail.onShareTimeline()
  assert.ok(detailShare.title.includes(blackout.name))
  assert.ok(detailShare.path.includes('id=blackout'))
  assert.ok(detailTimeline.query.includes('id=blackout'))

  const catalog = loadPage('pages/catalog/index.js')
  const catShare = catalog.onShareAppMessage()
  const catTimeline = catalog.onShareTimeline()
  assert.equal(catShare.path, '/pages/catalog/index')
  assert.ok(catTimeline.title.length > 0)
  assert.ok(shareMenuCalls.length >= 2)
  assert.deepEqual(shareMenuCalls[0].menus, ['shareAppMessage', 'shareTimeline'])
})

test('5. 预约上门量尺表单校验、统一 LeadRepo 契约优先调用、本地兜底与导购动作栏', async () => {
  // 表单校验
  assert.equal(validateBookingForm({}).field, 'customerName')
  assert.equal(validateBookingForm({ customerName: '林女士', phone: '12345' }).field, 'phone')
  assert.equal(validateBookingForm({ customerName: '林女士', phone: '13800138000', address: '' }).field, 'address')
  assert.equal(validateBookingForm({ customerName: '林女士', phone: '13800138000', address: '万科金色家园', consent: false }).field, 'consent')

  const validInput = {
    customerName: '林女士',
    phone: '138-0013-8000',
    address: '万科金色家园 3 栋',
    preferredTime: '周末上午',
    productId: 'blackout',
    productName: '奶咖高精密黑丝遮光帘',
    budgetRange: '¥980 ~ ¥1180',
    quoteSummary: '窗宽3m×窗高2.7m · 2倍韩褶',
    consent: true
  }
  const checked = validateBookingForm(validInput)
  assert.equal(checked.ok, true)
  assert.equal(checked.value.phone, '13800138000')
  assert.equal(maskPhone('13800138000'), '138****8000')

  // 优先调用四号 M1 契约 getApp().services.LeadRepo.create
  const remotePayloads = []
  const cloudRes = await submitBookingLead(validInput, {
    services: {
      LeadRepo: {
        async create(payload) {
          remotePayloads.push(payload)
          return { ...payload, id: 'lead-cloud-001' }
        }
      }
    }
  })
  assert.equal(cloudRes.ok, true)
  assert.equal(cloudRes.source, 'services')
  assert.equal(remotePayloads.length, 1)
  assert.equal(remotePayloads[0].contact, '13800138000')
  assert.equal(remotePayloads[0].consent, true)
  assert.equal(cloudRes.receipt.leadId, 'lead-cloud-001')
  assert.equal(cloudRes.receipt.phoneMasked, '138****8000')
  assert.ok(buildReceiptCopyText(cloudRes.receipt).includes('lead-cloud-001'))

  // 无 getApp().services 时自动降级本地兜底 adapter
  const storage = new Map()
  global.wx = {
    getStorageSync: k => storage.get(k),
    setStorageSync: (k, v) => storage.set(k, v),
    showToast() {}
  }
  const prevGetApp = global.getApp
  global.getApp = () => ({})
  try {
    const localRes = await submitBookingLead(validInput)
    assert.equal(localRes.ok, true)
    assert.equal(localRes.source, 'local')
    assert.ok(typeof localRes.receipt.leadId === 'string' && localRes.receipt.leadId.length > 0)
    assert.ok(localRes.receipt.sourceLabel.includes('本机'))
  } finally {
    global.getApp = prevGetApp
  }

  // 详情页报价带入预约量尺闭环 + 模板导购动作栏核验
  const detail = loadPage('pages/detail/index.js', { id: 'blackout' })
  detail.onQuoteBook({
    detail: {
      summaryText: '窗宽3.5m×窗高2.7m · 2.5倍蛇形帘',
      rangeLabel: '¥1480 ~ ¥1720'
    }
  })
  assert.equal(detail.data.bookingModalVisible, true)
  assert.equal(detail.data.bookingBudgetRange, '¥1480 ~ ¥1720')

  const detailWxml = fs.readFileSync(path.join(ROOT, 'pages/detail/index.wxml'), 'utf8')
  const catalogWxml = fs.readFileSync(path.join(ROOT, 'pages/catalog/index.wxml'), 'utf8')
  assert.ok(detailWxml.includes('<quote-calculator'))
  assert.ok(detailWxml.includes('<share-poster'))
  assert.ok(detailWxml.includes('<booking-modal'))
  assert.ok(detailWxml.includes('联系客服') && detailWxml.includes('一键拨号') && detailWxml.includes('预约量尺'))
  assert.ok(catalogWxml.includes('<booking-modal'))
  assert.ok(catalogWxml.includes('联系客服') && catalogWxml.includes('一键拨号') && catalogWxml.includes('预约量尺'))
})
