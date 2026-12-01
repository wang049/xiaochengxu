// components/photo-tryon-canvas/texture-cache.js
class TextureCache {
  constructor(maxSize = 8) {
    this.maxSize = maxSize
    this.cache = new Map()
    this.token = 0
    this.destroyed = false
    this.cancelPending = null
  }

  get(src) {
    if (!src || !this.cache.has(src)) return null
    const entry = this.cache.get(src)
    this.cache.delete(src)
    this.cache.set(src, entry) // 移至队尾（最新使用）
    return entry
  }

  load(canvas, src) {
    if (this.cancelPending) this.cancelPending()
    const currentToken = ++this.token
    if (this.destroyed) return Promise.resolve({ entry: null, stale: true })
    if (!src || !canvas) {
      return Promise.resolve({ entry: null, stale: false })
    }
    const cached = this.get(src)
    if (cached) {
      return Promise.resolve({ entry: cached, stale: false })
    }

    return new Promise((resolve, reject) => {
      const img = canvas.createImage()
      const clear = () => {
        clearTimeout(timer)
        img.onload = img.onerror = null
        this.cancelPending = null
      }
      const fail = err => {
        clear()
        reject(err || new Error('IMAGE_LOAD_FAILED'))
      }
      const timer = setTimeout(() => fail(new Error('IMAGE_TIMEOUT')), 5000)
      this.cancelPending = () => {
        clear()
        resolve({ entry: null, stale: true })
      }
      img.onload = () => {
        if (this.destroyed || currentToken !== this.token) return
        if (!(img.width > 0 && img.height > 0)) return fail(new Error('INVALID_IMAGE_SIZE'))
        clear()
        const entry = this._maybeDownsample(img)
        this._put(src, entry)
        resolve({ entry, stale: false })
      }
      img.onerror = fail
      try { img.src = src } catch (err) { fail(err) }
    })
  }

  _maybeDownsample(img) {
    const maxDim = 960
    const w = img.width || 0
    const h = img.height || 0
    if (w <= maxDim && h <= maxDim) {
      return { source: img, width: w, height: h }
    }
    if (typeof wx !== 'undefined' && typeof wx.createOffscreenCanvas === 'function') {
      try {
        const scale = maxDim / Math.max(w, h)
        const tw = Math.max(1, Math.round(w * scale))
        const th = Math.max(1, Math.round(h * scale))
        const off = wx.createOffscreenCanvas({ type: '2d', width: tw, height: th })
        const octx = off.getContext('2d')
        if (octx) {
          octx.drawImage(img, 0, 0, tw, th)
          return { source: off, width: tw, height: th }
        }
      } catch (_) { /* 降级直接使用原图 */ }
    }
    return { source: img, width: w, height: h }
  }

  _put(src, entry) {
    if (this.cache.has(src)) this.cache.delete(src)
    this.cache.set(src, entry)
    while (this.cache.size > this.maxSize) {
      const oldestKey = this.cache.keys().next().value
      this.cache.delete(oldestKey)
    }
  }

  dispose() {
    if (this.cancelPending) this.cancelPending()
    this.destroyed = true
    this.token++
    this.cache.clear()
  }
}

module.exports = { TextureCache }
