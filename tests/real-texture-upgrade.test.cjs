const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const {
  DEFAULT_AUTO_CROP,
  normalizeCropRect,
  cropRectToPixels,
  detectFabricCrop,
  autoDetectCropFromImage
} = require('../data/fabric-crop.js')
const {
  buildRoomPreviewRequest,
  parseRoomPreviewResponse,
  registerAiPreviewAdapter,
  setAiPreviewConfig,
  generateRoomPreview
} = require('../data/ai-room-preview.js')
const { products } = require('../data/catalog.js')
const { TryonRenderer } = require('../components/photo-tryon-canvas/renderer.js')

const root = path.resolve(__dirname, '..')

test('fabric-crop: detects centered curtain fabric and trims surrounding wall/floor background', () => {
  const w = 64
  const h = 64
  const rgba = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4
      const inCurtain = x >= 16 && x < 48 && y >= 10 && y < 52
      if (inCurtain) {
        // Moss green linen with subtle vertical folds
        const fold = (x % 4) * 4
        rgba[idx] = 88 + fold
        rgba[idx + 1] = 108 + fold
        rgba[idx + 2] = 82 + fold
      } else {
        // Off-white wall / bright background
        rgba[idx] = 238
        rgba[idx + 1] = 235
        rgba[idx + 2] = 228
      }
      rgba[idx + 3] = 255
    }
  }
  const detected = detectFabricCrop(rgba, w, h)
  assert.equal(detected.method, 'auto_pixel')
  assert.ok(detected.x >= 0.20 && detected.x <= 0.35, `unexpected x=${detected.x}`)
  assert.ok(detected.y >= 0.12 && detected.y <= 0.25, `unexpected y=${detected.y}`)
  assert.ok(detected.x + detected.w <= 0.80, `right edge leaked into wall: ${detected.x + detected.w}`)
  assert.ok(detected.y + detected.h <= 0.86, `bottom edge leaked into floor: ${detected.y + detected.h}`)
})

test('fabric-crop: normalizeCropRect, cropRectToPixels and offscreen fallback', async () => {
  const clamped = normalizeCropRect({ x: 0.95, y: -0.2, w: 0.05, h: 1.5 })
  assert.equal(clamped.w, 0.15)
  assert.equal(clamped.h, 1)
  assert.equal(clamped.x, 0.85)
  assert.equal(clamped.y, 0)

  const px = cropRectToPixels({ x: 0.25, y: 0.2, w: 0.5, h: 0.6 }, 200, 120)
  assert.deepEqual(px, { sx: 50, sy: 24, sw: 100, sh: 72 })

  const fallback = await autoDetectCropFromImage('/fake.jpg')
  assert.equal(fallback.method, 'default_safe')
  assert.equal(fallback.x, DEFAULT_AUTO_CROP.x)
})

test('TryonRenderer: disables 58% gray tint wash by default and strictly honors fabricCrop', () => {
  const drawImageCalls = []
  const alphaHistory = []
  let currentAlpha = 1
  const ctx = {
    setTransform() {},
    save() {},
    restore() { currentAlpha = 1 },
    clearRect() {},
    fillRect() { alphaHistory.push(currentAlpha) },
    strokeRect() {},
    beginPath() {},
    moveTo() {},
    arcTo() {},
    closePath() {},
    fill() {},
    clip() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
    drawImage(...args) { drawImageCalls.push(args) },
    get globalAlpha() { return currentAlpha },
    set globalAlpha(v) { currentAlpha = v }
  }
  const canvas = { width: 360, height: 180 }
  const renderer = new TryonRenderer(canvas, ctx)
  renderer.resize(360, 180, 2)

  const fakeTex = { source: { id: 'tex' }, width: 200, height: 120 }
  const baseState = {
    room: { wall: '#e9dbc8', floor: '#c6a786' },
    fabric: true,
    sheer: false,
    color: '#d5c1a8',
    pattern: 0,
    left: 22,
    right: 22,
    opening: 36,
    currentAngle: 0,
    isDragging: false,
    animating: false,
    textureEntry: fakeTex,
    fabricCrop: { x: 0.25, y: 0.2, w: 0.5, h: 0.6 },
    tintStrength: 0
  }

  renderer.render(baseState)
  assert.ok(drawImageCalls.length > 0, 'should draw photo curtain strips')
  assert.ok(!alphaHistory.includes(0.58), 'must NOT apply 0.58 gray tint wash by default')
  assert.ok(alphaHistory.every(a => a === 1), 'no globalAlpha tint overlay when tintStrength === 0')
  for (const [, sx, sy, sw, sh] of drawImageCalls) {
    assert.ok(sx >= 50 && sx + sw <= 151, `sx=${sx} sw=${sw} outside [50,150]`)
    assert.equal(sy, 24)
    assert.equal(sh, 72)
  }

  // Explicit tintStrength now applies luminance-preserving composite dyeing (no flat 0.28/0.58 gray globalAlpha wash)
  alphaHistory.length = 0
  renderer.render({ ...baseState, tintStrength: 1 })
  assert.ok(!alphaHistory.includes(0.58), 'must not use legacy 0.58 flat gray wash')
  assert.ok(alphaHistory.every(a => a === 1), 'composite dyeing preserves globalAlpha=1 without gray wash')
})

test('ai-room-preview: builds contract, degrades cleanly without endpoint, and supports custom adapter', async () => {
  registerAiPreviewAdapter(null)
  setAiPreviewConfig({ endpoint: '', apiKey: '' })

  const req = buildRoomPreviewRequest({
    product: products[0],
    room: '客厅',
    opening: 40
  })
  assert.equal(req.version, '1.0')
  assert.equal(req.productId, products[0].id)
  assert.equal(req.scene.room, '客厅')
  assert.equal(req.output.aspectRatio, '4:3')

  const degraded = await generateRoomPreview({ product: products[0] })
  assert.equal(degraded.ok, true)
  assert.equal(degraded.degraded, true)
  assert.equal(degraded.reason, 'AI_ENDPOINT_NOT_CONFIGURED')
  assert.equal(degraded.imageUrl, products[0].roomCover)

  registerAiPreviewAdapter(async payload => ({
    imageUrl: 'https://cdn.example.com/ai-room.jpg',
    requestId: 'req-123',
    provider: 'test-ai',
    echoProduct: payload.productId
  }))
  const okRes = await generateRoomPreview({ product: products[0] })
  assert.equal(okRes.ok, true)
  assert.equal(okRes.degraded, false)
  assert.equal(okRes.source, 'ai')
  assert.equal(okRes.imageUrl, 'https://cdn.example.com/ai-room.jpg')
  assert.equal(okRes.requestId, 'req-123')

  registerAiPreviewAdapter(async () => { throw new Error('TIMEOUT') })
  const errFallback = await generateRoomPreview({ product: products[0] })
  assert.equal(errFallback.ok, true)
  assert.equal(errFallback.degraded, true)
  assert.equal(errFallback.reason, 'REQUEST_FAILED')
  assert.equal(errFallback.imageUrl, products[0].roomCover)

  assert.equal(parseRoomPreviewResponse(null, '/fb.jpg').imageUrl, '/fb.jpg')
  registerAiPreviewAdapter(null)
})

test('built-in catalog samples: all products have valid real-room covers and pure fabric textures on disk', () => {
  assert.ok(products.length >= 4)
  let totalBytes = 0
  for (const p of products) {
    assert.ok(p.roomCover && p.roomCover.startsWith('/assets/samples/'), `missing roomCover for ${p.id}`)
    assert.ok(p.fabricTexture && p.fabricTexture.startsWith('/assets/samples/'), `missing fabricTexture for ${p.id}`)
    const roomFile = path.join(root, p.roomCover.slice(1))
    const fabricFile = path.join(root, p.fabricTexture.slice(1))
    assert.ok(fs.existsSync(roomFile) && fs.statSync(roomFile).size > 4000, `roomCover missing/too small: ${roomFile}`)
    assert.ok(fs.existsSync(fabricFile) && fs.statSync(fabricFile).size > 4000, `fabricTexture missing/too small: ${fabricFile}`)
    totalBytes += fs.statSync(roomFile).size + fs.statSync(fabricFile).size
  }
  assert.ok(totalBytes < 600 * 1024, `sample assets should stay lightweight (<600KB), got ${totalBytes}`)
})
