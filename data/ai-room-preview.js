// data/ai-room-preview.js
// AI 实景主图生成接口适配层（含标准请求/响应结构、可插拔 adapter 与无 Key 优雅降级）

const CONFIG_STORAGE_KEY = 'curtain-ai-room-preview-config-v1'
const DEFAULT_TIMEOUT_MS = 30000

const AI_SCENE_TIERS = Object.freeze({
  practical: Object.freeze({
    id: 'practical',
    label: '务实居家',
    styleDefault: '自然真实家庭装修实景',
    promptPreset: 'practical_home_v1',
    lightingTone: '自然日光与温馨居家色温，无过度精修滤镜',
    promptTemplate: '真实中国家庭居住空间实景摄影，自然窗户采光，保留布料真实织物肌理与自然垂感，突出实用遮光效果与温馨日常氛围，无过度棚拍滤镜。',
    negativePrompt: '过度精修, 夸张豪宅样板间, 失真塑料质感, 改变原布料颜色与纹理',
    renderParams: { guidanceScale: 7.2, textureFidelity: 0.92, lightingStyle: 'natural_home' }
  }),
  business: Object.freeze({
    id: 'business',
    label: '商务办公',
    styleDefault: '高层写字楼 / 会议室 / 酒店工程实景',
    promptPreset: 'business_commercial_v1',
    lightingTone: '冷静克制中性色温，防眩光建筑级采光',
    promptTemplate: '现代高层写字楼玻璃幕墙办公室或商务会议室/酒店接待厅实景，克制大气的灰白建筑空间，突出防眩光遮光性能与利落工程垂感，严格保持原面料色彩与质感。',
    negativePrompt: '杂乱居家杂物, 卡通渲染, 过度暖黄滤镜, 扭曲窗框透视',
    renderParams: { guidanceScale: 7.8, textureFidelity: 0.94, lightingStyle: 'architectural_neutral' }
  })
})

const AI_SCENE_TIER_LIST = Object.freeze([
  { id: 'practical', label: '务实居家' },
  { id: 'business', label: '商务办公' }
])

function normalizeSceneTier(raw) {
  return String(raw || '').trim().toLowerCase() === 'business' ? 'business' : 'practical'
}

const DEFAULT_CONFIG = Object.freeze({
  provider: 'custom',
  endpoint: '',
  apiKey: '',
  model: 'curtain-room-v1',
  timeoutMs: DEFAULT_TIMEOUT_MS
})

let customAdapter = null

function sanitizeConfig(input = {}) {
  const src = input && typeof input === 'object' ? input : {}
  const timeoutMs = Number(src.timeoutMs)
  return {
    provider: typeof src.provider === 'string' && src.provider.trim() ? src.provider.trim() : DEFAULT_CONFIG.provider,
    endpoint: typeof src.endpoint === 'string' ? src.endpoint.trim() : '',
    apiKey: typeof src.apiKey === 'string' ? src.apiKey.trim() : '',
    model: typeof src.model === 'string' && src.model.trim() ? src.model.trim() : DEFAULT_CONFIG.model,
    timeoutMs: Number.isFinite(timeoutMs) && timeoutMs >= 1000 ? Math.min(120000, Math.round(timeoutMs)) : DEFAULT_TIMEOUT_MS
  }
}

function getAiPreviewConfig() {
  try {
    if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      const saved = wx.getStorageSync(CONFIG_STORAGE_KEY)
      if (saved && typeof saved === 'object') return sanitizeConfig(saved)
    }
  } catch (_) { /* ignore storage errors */ }
  return { ...DEFAULT_CONFIG }
}

function setAiPreviewConfig(config) {
  const next = sanitizeConfig(config)
  try {
    if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
      wx.setStorageSync(CONFIG_STORAGE_KEY, next)
    }
  } catch (_) { /* ignore storage errors */ }
  return next
}

function registerAiPreviewAdapter(adapterFn) {
  customAdapter = typeof adapterFn === 'function' ? adapterFn : null
}

function buildRoomPreviewRequest({
  product = {},
  fabricImage = '',
  fabricCrop = null,
  room = '客厅',
  style = '',
  sceneTier = 'practical',
  promptPreset = '',
  opening = 36,
  config = null
} = {}) {
  const cfg = sanitizeConfig(config || getAiPreviewConfig())
  const tierId = normalizeSceneTier(sceneTier)
  const tier = AI_SCENE_TIERS[tierId]
  const resolvedStyle = (typeof style === 'string' && style.trim()) ? style.trim() : tier.styleDefault
  const resolvedPreset = (typeof promptPreset === 'string' && promptPreset.trim()) ? promptPreset.trim() : tier.promptPreset
  const safeOpening = Number.isFinite(Number(opening)) ? Number(opening) : 36
  const category = product.category || '遮光帘'
  const shading = product.shadingRate || ''
  const prompt = [
    `空间：${room}（${tier.label}）`,
    `窗帘品类：${category}${shading ? ` · ${shading}` : ''}`,
    `开合状态：开合度 ${safeOpening}%`,
    `视觉要求：${resolvedStyle}；${tier.promptTemplate}`
  ].join('；')

  return {
    version: '1.0',
    model: cfg.model,
    productId: product.id || '',
    productName: product.name || '',
    category,
    scene: {
      room,
      style: resolvedStyle,
      sceneTier: tierId,
      sceneTierLabel: tier.label,
      promptPreset: resolvedPreset,
      opening: safeOpening
    },
    prompt,
    negativePrompt: tier.negativePrompt,
    renderParams: { ...tier.renderParams },
    fabric: {
      sourceImage: fabricImage || product.fabricTexture || product.mediaPath || '',
      crop: fabricCrop || product.fabricCrop || { x: 0, y: 0, w: 1, h: 1 }
    },
    output: {
      aspectRatio: '4:3',
      format: 'jpg',
      quality: 0.9
    }
  }
}

function parseRoomPreviewResponse(raw, fallbackCover = '') {
  if (!raw || typeof raw !== 'object') {
    return {
      ok: true,
      degraded: true,
      source: 'fallback',
      reason: 'INVALID_RESPONSE',
      imageUrl: fallbackCover,
      message: 'AI 响应格式异常，已回退至实景/实拍封面'
    }
  }
  const imageUrl = raw.imageUrl || raw.image_url || (raw.data && (raw.data.imageUrl || raw.data.url)) || ''
  if (!imageUrl || typeof imageUrl !== 'string') {
    return {
      ok: true,
      degraded: true,
      source: 'fallback',
      reason: 'EMPTY_IMAGE_URL',
      imageUrl: fallbackCover,
      message: 'AI 未返回有效实景图，已回退至实景/实拍封面'
    }
  }
  return {
    ok: true,
    degraded: false,
    source: 'ai',
    reason: 'OK',
    imageUrl,
    requestId: raw.requestId || raw.request_id || '',
    provider: raw.provider || 'custom',
    latencyMs: Number(raw.latencyMs || 0) || 0,
    message: 'AI 实景主图已生成'
  }
}

function defaultHttpAdapter(requestPayload, config) {
  return new Promise((resolve, reject) => {
    if (typeof wx === 'undefined' || typeof wx.request !== 'function') {
      reject(new Error('WX_REQUEST_UNAVAILABLE'))
      return
    }
    const header = { 'content-type': 'application/json' }
    if (config.apiKey) header.Authorization = `Bearer ${config.apiKey}`
    wx.request({
      url: config.endpoint,
      method: 'POST',
      data: requestPayload,
      header,
      timeout: config.timeoutMs,
      success(res) {
        if (res && res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data)
        } else {
          reject(new Error(`HTTP_${res ? res.statusCode : 'UNKNOWN'}`))
        }
      },
      fail(err) {
        reject(new Error((err && err.errMsg) || 'NETWORK_ERROR'))
      }
    })
  })
}

async function generateRoomPreview(params = {}) {
  const { product = {}, fallbackCover = '', config: overrideConfig = null } = params
  const resolvedFallback = fallbackCover || product.roomCover || product.image || product.posterPath || ''
  const config = sanitizeConfig(overrideConfig || getAiPreviewConfig())
  const requestPayload = buildRoomPreviewRequest({ ...params, config })

  // 未配置自定义 adapter 且未配置后端 endpoint 时，优雅降级到本地实景/实拍封面
  if (!customAdapter && !config.endpoint) {
    return {
      ok: true,
      degraded: true,
      source: 'fallback',
      reason: 'AI_ENDPOINT_NOT_CONFIGURED',
      sceneTier: requestPayload.scene.sceneTier,
      sceneTierLabel: requestPayload.scene.sceneTierLabel,
      imageUrl: resolvedFallback,
      request: requestPayload,
      message: `未配置 AI 生图接口，已展示本地实景封面（已就绪「${requestPayload.scene.sceneTierLabel}」模板）`
    }
  }

  const startedAt = Date.now()
  try {
    const adapter = customAdapter || defaultHttpAdapter
    const raw = await adapter(requestPayload, config)
    const parsed = parseRoomPreviewResponse(raw, resolvedFallback)
    if (!parsed.latencyMs) parsed.latencyMs = Date.now() - startedAt
    parsed.request = requestPayload
    return parsed
  } catch (err) {
    return {
      ok: true,
      degraded: true,
      source: 'fallback',
      reason: 'REQUEST_FAILED',
      error: err && err.message ? err.message : String(err || 'UNKNOWN'),
      imageUrl: resolvedFallback,
      request: requestPayload,
      message: 'AI 实景生成暂时不可用，已回退至实景/实拍封面'
    }
  }
}

module.exports = {
  CONFIG_STORAGE_KEY,
  DEFAULT_CONFIG,
  AI_SCENE_TIERS,
  AI_SCENE_TIER_LIST,
  normalizeSceneTier,
  getAiPreviewConfig,
  setAiPreviewConfig,
  registerAiPreviewAdapter,
  buildRoomPreviewRequest,
  parseRoomPreviewResponse,
  generateRoomPreview
}
