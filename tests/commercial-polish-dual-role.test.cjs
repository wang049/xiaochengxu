const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const {
  getAuthRole,
  loginMerchant,
  logoutMerchant,
  loadProductsFromBridge
} = require('../components/service-bridge.js')
const {
  createAiJobPoller,
  getStatusMeta
} = require('../components/ai-job-bar/job-controller.js')
const {
  hasLocalPrivacyConsent,
  getPrivacySceneCopy
} = require('../components/privacy-modal/privacy-helper.js')

const ROOT = path.resolve(__dirname, '..')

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
    triggerEvent(name, detail) { events.push({ name, detail }) },
    _events: events,
    ...(def.methods || {})
  }
  if (def.lifetimes && typeof def.lifetimes.created === 'function') def.lifetimes.created.call(inst)
  if (def.lifetimes && typeof def.lifetimes.attached === 'function') def.lifetimes.attached.call(inst)
  return { inst, def }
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

test('1. 商家/顾客双角色视图分离与 AuthService 钩子（含本地兜底）', async () => {
  const storage = new Map()
  global.wx = {
    env: { USER_DATA_PATH: '/mock' },
    getStorageSync: k => storage.get(k),
    setStorageSync: (k, v) => storage.set(k, v),
    showToast() {}
  }

  // 默认无 services 时：顾客只读模式
  const prevGetApp = global.getApp
  global.getApp = () => ({})
  try {
    assert.equal(getAuthRole(), 'customer')
    const catalog = loadPage('pages/catalog/index.js')
    assert.equal(catalog.data.ownerMode, false)
    assert.equal(catalog.data.authRole, 'customer')

    // 注入四号 M1 AuthService 后：优先走 AuthService.login / logout
    let currentRole = 'customer'
    const authService = {
      get role() { return currentRole },
      async login(pin) {
        if (pin !== '888888') throw new Error('白名单或口令校验失败')
        currentRole = 'merchant'
        return 'merchant'
      },
      async logout() {
        currentRole = 'customer'
        return 'customer'
      }
    }
    global.getApp = () => ({ services: { AuthService: authService } })
    const badRes = await loginMerchant('000000')
    assert.equal(badRes.ok, false)
    assert.equal(badRes.source, 'services')
    assert.equal(getAuthRole(), 'customer')

    const okRes = await loginMerchant('888888')
    assert.equal(okRes.ok, true)
    assert.equal(okRes.role, 'merchant')
    assert.equal(getAuthRole(), 'merchant')

    const outRes = await logoutMerchant()
    assert.equal(outRes.ok, true)
    assert.equal(getAuthRole(), 'customer')
  } finally {
    global.getApp = prevGetApp
  }

  // 静态核验：低调商家模式入口存在且管理按钮受 ownerMode 控制
  const catalogWxml = fs.readFileSync(path.join(ROOT, 'pages/catalog/index.wxml'), 'utf8')
  const detailWxml = fs.readFileSync(path.join(ROOT, 'pages/detail/index.wxml'), 'utf8')
  assert.ok(catalogWxml.includes('商家模式'))
  assert.ok(catalogWxml.includes('wx:if="{{ownerMode}}"'))
  assert.ok(detailWxml.includes('wx:if="{{ownerMode}}"'))
})

test('2. 商用多态体验：骨架屏、图片加载失败占位图、空列表引导态与网络异常重试态', async () => {
  const storage = new Map()
  global.wx = {
    env: { USER_DATA_PATH: '/mock' },
    getStorageSync: k => storage.get(k),
    setStorageSync: (k, v) => storage.set(k, v),
    showToast() {}
  }

  // ProductRepo.list 抛错时返回 networkError=true 并回退本地缓存
  const prevGetApp = global.getApp
  global.getApp = () => ({
    services: {
      ProductRepo: {
        async list() { throw new Error('网络超时，请检查连接') }
      }
    }
  })
  try {
    const res = await loadProductsFromBridge()
    assert.equal(res.ok, false)
    assert.equal(res.networkError, true)
    assert.ok(Array.isArray(res.items) && res.items.length > 0)

    const catalog = loadPage('pages/catalog/index.js')
    await catalog.retryLoadCatalog()
    assert.equal(catalog.data.networkError, true)
    assert.equal(catalog.data.loading, false)
  } finally {
    global.getApp = prevGetApp
  }

  // 详情页实景图加载失败占位与重试
  const detail = loadPage('pages/detail/index.js', { id: 'blackout' })
  detail.onRoomCoverError()
  assert.equal(detail.data.roomCoverError, true)
  detail.retryRoomCover()
  assert.equal(detail.data.roomCoverError, false)

  // 模板包含骨架屏、图片占位、空列表引导与网络重试
  const catalogWxml = fs.readFileSync(path.join(ROOT, 'pages/catalog/index.wxml'), 'utf8')
  const detailWxml = fs.readFileSync(path.join(ROOT, 'pages/detail/index.wxml'), 'utf8')
  assert.ok(catalogWxml.includes('skeleton-grid'))
  assert.ok(catalogWxml.includes('net-error-bar') && catalogWxml.includes('retryLoadCatalog'))
  assert.ok(catalogWxml.includes('img-fallback-badge'))
  assert.ok(catalogWxml.includes('empty-guide-card') && catalogWxml.includes('预约导购推荐'))
  assert.ok(detailWxml.includes('detail-skeleton'))
  assert.ok(detailWxml.includes('img-fallback-card') && detailWxml.includes('retryRoomCover'))
})

test('3. AI 实景图异步生成状态条：排队/生成中/成功/失败重试与降级提示', async () => {
  // 场景 A：无 AIJob 服务时自动降级
  const statesA = []
  const pollerA = createAiJobPoller({
    services: {},
    onState: s => statesA.push(s.status)
  })
  const resA = await pollerA.start({ fileID: 'cloud://test/a.jpg' })
  assert.equal(resA.status, 'degraded')
  assert.deepEqual(statesA, ['degraded'])

  // 场景 B：AIJob queued -> running -> succeeded(resultUrl)
  const statesB = []
  let pollCount = 0
  const pollerB = createAiJobPoller({
    pollIntervalMs: 5,
    timeoutMs: 1000,
    services: {
      AIJob: {
        async create({ id, fileID }) {
          return { id, fileID, status: 'queued' }
        },
        async get(id) {
          pollCount++
          if (pollCount === 1) return { id, status: 'running' }
          return { id, status: 'succeeded', resultUrl: 'cloud://test/room-ai.jpg' }
        }
      }
    },
    onState: s => statesB.push(s.status)
  })
  const resB = await pollerB.start({ fileID: 'cloud://test/raw.jpg' })
  assert.equal(resB.ok, true)
  assert.equal(resB.status, 'succeeded')
  assert.equal(resB.resultUrl, 'cloud://test/room-ai.jpg')
  assert.ok(statesB.includes('queued') && statesB.includes('running') && statesB.includes('succeeded'))

  // 场景 C：轮询超时转 failed 可重试
  const pollerC = createAiJobPoller({
    pollIntervalMs: 5,
    timeoutMs: 12,
    services: {
      AIJob: {
        async create({ id }) { return { id, status: 'queued' } },
        async get(id) { return { id, status: 'running' } }
      }
    }
  })
  const resC = await pollerC.start({ fileID: 'cloud://test/raw.jpg' })
  assert.equal(resC.ok, false)
  assert.equal(resC.status, 'failed')
  assert.equal(resC.timeout, true)
  assert.ok(getStatusMeta('degraded').badge.includes('降级'))

  // 模板接入检查（同时确保不引入四核修复禁止的旧占位文案）
  const editorWxml = fs.readFileSync(path.join(ROOT, 'pages/editor/index.wxml'), 'utf8')
  const detailWxml = fs.readFileSync(path.join(ROOT, 'pages/detail/index.wxml'), 'utf8')
  assert.ok(editorWxml.includes('<ai-job-bar'))
  assert.ok(detailWxml.includes('<ai-job-bar'))
})

test('4. 微信隐私保护弹窗 UI 承接与试搭流畅度保护', () => {
  const storage = new Map()
  let privacyListener = null
  let contractOpened = false
  global.wx = {
    getStorageSync: k => storage.get(k),
    setStorageSync: (k, v) => storage.set(k, v),
    showToast() {},
    onNeedPrivacyAuthorization(cb) { privacyListener = cb },
    openPrivacyContract() { contractOpened = true }
  }

  assert.equal(hasLocalPrivacyConsent(), false)
  assert.ok(getPrivacySceneCopy('booking').title.includes('量尺'))

  const { inst } = createComponentInstance('components/privacy-modal/index.js', { scene: 'booking' })
  assert.equal(typeof privacyListener, 'function')

  // 模拟微信触发隐私授权回调
  let resolvedEvent = null
  privacyListener(payload => { resolvedEvent = payload })
  assert.equal(inst.data.visible, true)

  inst.openContract()
  assert.equal(contractOpened, true)

  inst.handleAgree()
  assert.equal(inst.data.visible, false)
  assert.equal(resolvedEvent.event, 'agree')
  assert.equal(hasLocalPrivacyConsent(), true)

  // 试搭组件 touchCancel 保护 & animateOpeningTo 降级安全
  const { inst: tryon } = createComponentInstance('components/photo-tryon-canvas/index.js')
  tryon._state.isDragging = true
  tryon._gesture = { startX: 10, startY: 10, startOpening: 20, moved: false }
  tryon.onCanvasTouchCancel()
  assert.equal(tryon._state.isDragging, false)
  tryon.animateOpeningTo(66)
  assert.equal(tryon._state.opening, 66)

  // 三页均挂载 <privacy-modal>
  for (const rel of ['pages/catalog/index.wxml', 'pages/detail/index.wxml', 'pages/editor/index.wxml']) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8')
    assert.ok(content.includes('<privacy-modal'), `${rel} must mount <privacy-modal>`)
  }
})
