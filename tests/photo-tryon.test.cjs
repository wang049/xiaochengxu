const { test } = require('node:test')
const assert = require('node:assert/strict')
const { TextureCache } = require('../components/photo-tryon-canvas/texture-cache')
let def
global.Component = config => { def = config }
require('../components/photo-tryon-canvas/index')

function mock({ missing = false, noNode = false, props } = {}) {
  const calls = []
  const ctx = new Proxy({}, { get(target, name) {
    if (name === 'createLinearGradient' || name === 'createRadialGradient') return () => ({ addColorStop() {} })
    if (name === 'createPattern') return () => ({})
    return target[name] || ((...args) => calls.push([name, ...args]))
  } })
  const pending = new Map()
  const images = []
  let frame = 0
  const node = {
    getContext: () => ctx,
    createImage() { const img = { width: 200, height: 120 }; images.push(img); return img },
    requestAnimationFrame(cb) { const id = frame++; pending.set(id, cb); return id },
    cancelAnimationFrame(id) { pending.delete(id) }
  }
  const events = []
  let box = { width: 360, height: 180 }
  global.wx = {
    getAppBaseInfo: () => ({ SDKVersion: missing ? '2.8.0' : '3.8.0' }),
    getWindowInfo: () => ({ pixelRatio: 3.5 }),
    canvasToTempFilePath(o) {
      assert.equal(o.canvas, node)
      assert.equal(o.destHeight, Math.round(o.destWidth * box.height / box.width))
      o.success({ tempFilePath: '/temp/tryon.png' })
    }
  }
  const instance = {
    ...def.methods,
    properties: { ...Object.fromEntries(Object.entries(def.properties).map(([k, v]) => [k, v.value])), ...props },
    data: structuredClone(def.data),
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb() },
    triggerEvent(name, event) { events.push({ name, ...event }) },
    createSelectorQuery() {
      return { select: () => ({ fields: () => ({ exec: cb => cb([{ ...box, node: noNode ? null : node }]) }) }) }
    }
  }
  def.lifetimes.created.call(instance)
  def.lifetimes.ready.call(instance)
  return {
    instance, calls, events, images, node, ctx, pending, setBox: value => { box = value },
    flush() { for (const [id, cb] of [...pending]) { pending.delete(id); cb() } },
    detach() { def.lifetimes.detached.call(instance) }
  }
}

test('DPR, frame batching, textured draw, resizing, export and detach', async () => {
  const m = mock({ props: { fabricTexture: '/cloth.jpg' } })
  const { instance: c, pending, calls, events, node } = m
  assert.equal(node.width, 1080)
  await assert.rejects(c.exportImage(), /CANVAS_NOT_READY/)
  c.setLiveState({ opening: 60, isDragging: true, left: 12 })
  c.setLiveState({ opening: 70, isDragging: true, left: 10 })
  assert.equal(pending.size, 1)
  m.flush()
  assert.equal(events.length, 0)
  m.images[0].onload()
  await Promise.resolve()
  m.flush()
  assert.equal(events[0].name, 'ready')
  assert.ok(calls.some(([name]) => name === 'drawImage'))
  m.setBox({ width: 400, height: 200 })
  c.invalidateSize()
  assert.equal(node.width, 1200)
  c.setViewAngle(18)
  assert.equal(await c.exportImage(), '/temp/tryon.png')
  assert.equal(c._state.currentAngle, 18)
  m.detach()
  assert.equal(pending.size, 0)
})

test('unsupported SDK, missing node, and draw failure preserve current fallback state', async () => {
  for (const [opts, reason] of [[{ missing: true }, 'sdk_unsupported'], [{ noNode: true }, 'context_unavailable'], [{}, 'draw_failed']]) {
    const m = mock(opts)
    if (reason === 'draw_failed') {
      m.ctx.clearRect = () => { throw new Error('render failure') }
      m.flush()
    }
    const c = m.instance
    assert.equal(m.events[0].reason, reason)
    assert.equal(c.data.renderMode, 'fallback')
    c._loadTexture('/cloth.jpg')
    c.setViewAngle(-18)
    c.setLiveState({ left: 34, right: 0, isDragging: false })
    assert.equal(c.data.fallbackScene.viewAngle, -18)
    assert.equal(c.data.fallbackScene.leftFacets.length, 12)
    assert.deepEqual(c.data.fallbackScene.rightFacets, [])
    await assert.rejects(c.exportImage(), /CANVAS_NOT_READY/)
    m.detach()
  }
})

test('texture replacement, LRU eviction, decoding failure and disposal', async () => {
  const images = []
  const canvas = { createImage() { const img = { width: 10, height: 10 }; images.push(img); return img } }
  const cache = new TextureCache(1)
  const old = cache.load(canvas, 'old')
  const current = cache.load(canvas, 'current')
  assert.equal(images[0].onload, null)
  assert.equal((await old).stale, true)
  images[1].onload()
  assert.equal((await current).entry.source, images[1])
  assert.equal((await cache.load(canvas, 'current')).entry.source, images[1])
  const fail = cache.load(canvas, 'broken')
  images[2].onerror()
  await assert.rejects(fail, /IMAGE_LOAD_FAILED/)
  const next = cache.load(canvas, 'next')
  images[3].onload()
  await next
  assert.equal(cache.get('current'), null)
  const abandoned = cache.load(canvas, 'abandoned')
  cache.dispose()
  assert.equal((await abandoned).stale, true)
  assert.equal(cache.cache.size, 0)
})

test('projection preserves sensible flat boundaries, finite strips, and depth ordering', () => {
  const { computeCurtainStrips } = require('../components/photo-tryon-canvas/geometry')
  const config = { canvasW: 360, canvasH: 180, side: 'left' }
  assert.deepEqual(computeCurtainStrips({ ...config, widthPct: 0 }), [])
  for (const viewAngle of [-18, 0, 18]) {
    for (const side of ['left', 'right']) {
      for (const highQuality of [true, false]) {
        const strips = computeCurtainStrips({ ...config, side, viewAngle, highQuality, widthPct: 34 })
        assert.ok(strips.length > 0 && strips.length <= (highQuality ? 72 : 36))
        assert.ok(strips.every((s, i) => s.dw > 0 && s.dh > 0 && (!viewAngle || i === 0 || s.depth >= strips[i - 1].depth)))
        if (!viewAngle) assert.ok(strips.every(s => s.dx >= 360 * 0.15 && s.dx + s.dw <= 360 * 0.85))
      }
    }
  }
})

test('dragging reuses the offscreen background and forced rollback can return to Canvas', () => {
  const m = mock()
  let backgrounds = 0
  wx.createOffscreenCanvas = () => ({ getContext: () => ({
    setTransform() {}, clearRect() { backgrounds++ }, save() {}, restore() {}, fillRect() {},
    createRadialGradient: () => ({ addColorStop() {} }), createLinearGradient: () => ({ addColorStop() {} }),
    strokeRect() {}, beginPath() {}, moveTo() {}, arcTo() {}, closePath() {}, fill() {}
  }) })
  const c = m.instance
  m.setBox({ width: 370, height: 180 })
  c.invalidateSize()
  m.flush()
  assert.equal(backgrounds, 1)
  c.setLiveState({ opening: 50, isDragging: true })
  m.flush()
  assert.equal(backgrounds, 1)
  assert.equal(m.pending.size, 0)
  c.properties.forceFallback = true
  def.observers.forceFallback.call(c, true)
  assert.equal(c.data.renderMode, 'fallback')
  c.properties.forceFallback = false
  def.observers.forceFallback.call(c, false)
  m.flush()
  assert.equal(c.data.renderMode, 'canvas2d')
  assert.equal(m.events.at(-1).name, 'ready')
  m.detach()
})
