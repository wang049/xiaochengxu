const { TryonRenderer, DIRTY_BG, DIRTY_SCENE, DIRTY_ALL } = require('./renderer.js')
const { TextureCache } = require('./texture-cache.js')
const { easeOutCubic, computeGestureOpening } = require('./geometry.js')
const { clothFacets } = require('../../data/photo-preview.js')
const { sceneFor } = require('../../data/curtains.js')

function compareVersion(v1 = '0.0.0', v2 = '2.9.0') {
  const a = String(v1).split('.').map(Number)
  const b = String(v2).split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) - (b[i] || 0)
  }
  return 0
}

Component({
  properties: {
    room: { type: Object, value: { wall: '#e9dbc8', floor: '#c6a786' } },
    windowScene: { type: Object, value: null },
    lighting: { type: Object, value: null },
    fabric: { type: Boolean, value: true },
    sheer: { type: Boolean, value: true },
    color: { type: String, value: '#ded2bc' },
    pattern: { type: Number, value: 0 },
    left: { type: Number, value: 21.76 },
    right: { type: Number, value: 21.76 },
    opening: { type: Number, value: 36 },
    sheerColor: { type: String, value: 'rgba(255,251,245,.71)' },
    sheerTexture: { type: String, value: 'plain' },
    sheerProductTexture: { type: String, value: '' },
    fabricTexture: { type: String, value: '' },
    fabricCrop: { type: Object, value: null },
    tintStrength: { type: Number, value: 0 },
    mountStyle: { type: String, value: 'hidden_track' },
    isRoller: { type: Boolean, value: false },
    shadingRatio: { type: Number, value: 0.85 },
    spliceMode: { type: String, value: 'solid' },
    spliceColor: { type: String, value: '#6b5040' },
    layout: { type: Number, value: 0 },
    customBgImage: { type: String, value: '' },
    customWindowRect: { type: Object, value: null },
    photoClosed: { type: String, value: '' },
    photoOpen: { type: String, value: '' },
    viewAngle: { type: Number, value: 0 },
    forceFallback: { type: Boolean, value: false }
  },
  data: {
    renderMode: 'canvas2d',
    fallbackScene: {},
    usePhotoPair: false,
    photoOpenOpacity: 1
  },
  observers: {
    'photoClosed, photoOpen, customBgImage, forceFallback, opening': function (photoClosed, photoOpen, customBgImage, forceFallback, opening) {
      const nextUse = Boolean(photoClosed && photoOpen && !customBgImage && !forceFallback)
      const nextOpacity = Number(opening || 0) > 20 ? 1 : 0
      const prevUse = this.data.usePhotoPair
      if (nextUse !== prevUse || nextOpacity !== this.data.photoOpenOpacity) {
        this.setData({ usePhotoPair: nextUse, photoOpenOpacity: nextOpacity }, () => {
          if (this._destroyed || !this._ready) return
          if (prevUse && !nextUse) this._tryInit()
          else if (!prevUse && nextUse) this._releaseCanvas()
        })
      }
    },
    'room, windowScene, lighting': function (room, windowScene, lighting) {
      this._syncState({ room, windowScene, lighting }, DIRTY_BG | DIRTY_SCENE)
      this._loadBgPhoto(this._resolveEffectiveBgSrc(this.properties.customBgImage, windowScene))
    },
    'customWindowRect': function (customWindowRect) {
      this._syncState({ customWindowRect }, DIRTY_BG | DIRTY_SCENE)
    },
    'customBgImage': function (src) {
      this._loadBgPhoto(this._resolveEffectiveBgSrc(src, this.properties.windowScene))
    },
    'fabric, sheer, color, pattern, left, right, opening, sheerColor, sheerTexture, fabricCrop, tintStrength, mountStyle, isRoller, shadingRatio, spliceMode, spliceColor, layout': function (
      fabric, sheer, color, pattern, left, right, opening, sheerColor, sheerTexture, fabricCrop, tintStrength, mountStyle, isRoller, shadingRatio, spliceMode, spliceColor, layout
    ) {
      this._syncState({
        fabric, sheer, color, pattern, left, right, opening, sheerColor, sheerTexture,
        fabricCrop, tintStrength, mountStyle, isRoller, shadingRatio, spliceMode, spliceColor, layout
      }, DIRTY_SCENE)
    },
    'sheerProductTexture': function (src) {
      this._loadSheerTexture(src)
    },
    'viewAngle': function (angle) {
      this.setViewAngle(angle)
    },
    'fabricTexture': function (src) {
      this._loadTexture(src)
    },
    'forceFallback': function (flag) {
      if (this._destroyed || !this._ready) return
      if (flag) this._enterFallback('force_fallback')
      else if (this._fallbackReason === 'force_fallback') {
        this._cache = new TextureCache(8)
        this._bgCache = new TextureCache(4)
        this._sheerCache = new TextureCache(4)
        this._fallbackReason = null
        this.setData({ renderMode: 'canvas2d', fallbackScene: {} }, () => this._tryInit())
      }
    }
  },
  lifetimes: {
    created() {
      this._state = {
        room: null,
        windowScene: null,
        lighting: null,
        fabric: true, sheer: true, color: '#ded2bc', pattern: 0,
        left: 21.76, right: 21.76, opening: 36,
        sheerColor: 'rgba(255,251,245,.71)', sheerTexture: 'plain',
        sheerProductTexture: '', sheerTextureEntry: null,
        fabricCrop: null, tintStrength: 0,
        mountStyle: 'hidden_track', isRoller: false,
        shadingRatio: 0.85, spliceMode: 'solid', spliceColor: '#6b5040', layout: 0,
        customBgImage: '', customWindowRect: null, bgPhotoEntry: null,
        currentAngle: 0, targetAngle: 0,
        isDragging: false, animating: false,
        textureEntry: null
      }
      this._dirtyFlags = DIRTY_ALL
      this._rafId = null
      this._angleAnim = null
      this._openingAnim = null
      this._gesture = null
      this._renderer = null
      this._cache = new TextureCache(8)
      this._bgCache = new TextureCache(4)
      this._sheerCache = new TextureCache(4)
      this._destroyed = false
    },
    ready() {
      this._ready = true
      const {
        room, windowScene, lighting, fabric, sheer, color, pattern, left, right, opening,
        sheerColor, sheerTexture, sheerProductTexture, fabricTexture, fabricCrop, tintStrength,
        mountStyle, isRoller, shadingRatio, spliceMode, spliceColor, layout,
        customBgImage, customWindowRect, viewAngle
      } = this.properties
      Object.assign(this._state, {
        room, windowScene, lighting, fabric, sheer, color, pattern, left, right, opening,
        sheerColor, sheerTexture, sheerProductTexture, fabricTexture, fabricCrop, tintStrength,
        mountStyle, isRoller, shadingRatio, spliceMode, spliceColor, layout,
        customBgImage, customWindowRect, currentAngle: viewAngle, targetAngle: viewAngle, animating: false
      })
      this._angleAnim = null
      const usePhotoPair = Boolean(
        this.properties.photoClosed && this.properties.photoOpen && !customBgImage && !this.properties.forceFallback
      )
      const photoOpenOpacity = Number(opening || 0) > 20 ? 1 : 0
      if (usePhotoPair) {
        this.setData({ usePhotoPair: true, photoOpenOpacity })
        this.triggerEvent('ready', { mode: 'photo-pair' })
        return
      }
      this._tryInit()
    },
    detached() {
      this._destroyed = true
      this._releaseCanvas()
    }
  },
  methods: {
    // 热路径公开方法：滑块拖动时由页面直接调用，0 setData
    setLiveState(patch) {
      if (!this._state || this._destroyed) return
      Object.assign(this._state, patch)
      if (this.data.renderMode === 'fallback') {
        if (!patch.isDragging || Date.now() - (this._lastFallbackFrame || 0) >= 50) {
          this._lastFallbackFrame = Date.now()
          this._syncFallback()
        }
        return
      }
      this._scheduleRender(DIRTY_SCENE)
    },

    setViewAngle(angle) {
      if (!this._state || this._destroyed) return
      const target = Number(angle) || 0
      if (this.data.renderMode === 'fallback') {
        this._state.currentAngle = this._state.targetAngle = target
        this._syncFallback()
        return
      }
      if (this._state.targetAngle === target && !this._angleAnim) return
      this._state.targetAngle = target
      this._angleAnim = {
        from: this._state.currentAngle,
        to: target,
        start: Date.now(),
        duration: 220
      }
      this._state.animating = true
      this._scheduleRender(DIRTY_ALL)
    },

    invalidateSize() {
      if (this.data.renderMode !== 'canvas2d' || !this._renderer) return
      this.createSelectorQuery().select('#tryon-canvas').fields({ size: true }).exec(res => {
        const box = res && res[0]
        if (!box || !box.width || !box.height || this._destroyed || !this._renderer) return
        if (Math.abs(box.width - this._width) < 1 && Math.abs(box.height - this._height) < 1) return
        this._width = box.width
        this._height = box.height
        this._renderer.resize(box.width, box.height, this._dpr)
        this._scheduleRender(DIRTY_ALL)
      })
    },

    exportImage(options = {}) {
      if (this.data.usePhotoPair) {
        const src = Number(this.properties.opening || 0) > 20 ? this.properties.photoOpen : this.properties.photoClosed
        return Promise.resolve(src)
      }
      const { fileType = 'png', quality = 0.92, destWidth = 1080 } = options
      return new Promise((resolve, reject) => {
        if (this.data.renderMode !== 'canvas2d' || !this._canvas || !this._readySent || (this._state.fabric && this._state.fabricTexture && !this._state.textureEntry)) {
          reject(new Error('CANVAS_NOT_READY'))
          return
        }
        this._state.isDragging = false
        this._state.currentAngle = this._state.targetAngle
        this._state.animating = false
        this._angleAnim = null
        this._renderer.render(this._state, DIRTY_ALL)
        const ratio = this._height / Math.max(1, this._width)
        wx.canvasToTempFilePath({
          canvas: this._canvas,
          fileType,
          quality,
          destWidth,
          destHeight: Math.round(destWidth * ratio),
          success: res => resolve(res.tempFilePath),
          fail: reject
        }, this)
      })
    },

    _supportsCanvas2D() {
      try {
        const base = typeof wx.getAppBaseInfo === 'function' ? wx.getAppBaseInfo() : wx.getSystemInfoSync()
        return compareVersion(base && base.SDKVersion, '2.9.0') >= 0
      } catch (_) {
        return true
      }
    },

    _tryInit() {
      if (this._destroyed) return
      if (this.properties.forceFallback) return this._enterFallback('force_fallback')
      if (!this._supportsCanvas2D()) return this._enterFallback('sdk_unsupported')
      this._initCanvas()
    },

    _initCanvas() {
      const token = this._initToken = (this._initToken || 0) + 1
      this._readySent = false
      this._initTimer = setTimeout(() => {
        if (!this._renderer && !this._destroyed) this._enterFallback('init_timeout')
      }, 1500)

      this.createSelectorQuery().select('#tryon-canvas').fields({ node: true, size: true }).exec(res => {
        if (this._destroyed || token !== this._initToken) return
        if (this._initTimer) { clearTimeout(this._initTimer); this._initTimer = null }
        if (this._destroyed) return
        const target = res && res[0]
        const canvas = target && target.node
        try {
          const ctx = canvas && canvas.getContext && canvas.getContext('2d')
          if (!canvas || !ctx || !target.width || !target.height || !canvas.requestAnimationFrame || !canvas.cancelAnimationFrame) {
            this._enterFallback('context_unavailable')
            return
          }
          const win = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync()
          this._dpr = Math.min(Math.max((win && win.pixelRatio) || 2, 1), 3)
          this._width = target.width
          this._height = target.height
          this._canvas = canvas
          this._renderer = new TryonRenderer(canvas, ctx)
          this._renderer.resize(this._width, this._height, this._dpr)

          this._loadTexture(this.properties.fabricTexture)
          this._loadBgPhoto(this._resolveEffectiveBgSrc(this.properties.customBgImage, this.properties.windowScene))
          this._loadSheerTexture(this.properties.sheerProductTexture)
          this._scheduleRender(DIRTY_ALL)
        } catch (_) { this._enterFallback('context_unavailable') }
      })
    },

    _resolveEffectiveBgSrc(customSrc, windowScene) {
      const custom = typeof customSrc === 'string' ? customSrc.trim() : ''
      if (custom) return custom
      if (windowScene && typeof windowScene === 'object' && !windowScene.isCustomPhoto && windowScene.bgImage) {
        return String(windowScene.bgImage).trim()
      }
      return ''
    },

    _loadBgPhoto(src) {
      if (!this._state || this._destroyed) return
      const clean = typeof src === 'string' ? src.trim() : ''
      this._state.customBgImage = clean
      if (!clean) {
        this._state.bgPhotoEntry = null
        if (this.data.renderMode === 'fallback') return this._syncFallback()
        this._scheduleRender(DIRTY_BG | DIRTY_SCENE)
        return
      }
      if (this.data.renderMode === 'fallback') return this._syncFallback()
      if (!this._canvas) return
      this._state.bgPhotoEntry = null
      this._scheduleRender(DIRTY_BG | DIRTY_SCENE)
      const bgCache = this._bgCache
      bgCache.load(this._canvas, clean).then(({ entry, stale }) => {
        if (stale || this._destroyed || !this._renderer || this._bgCache !== bgCache || this._state.customBgImage !== clean) return
        this._state.bgPhotoEntry = entry
        this._scheduleRender(DIRTY_BG | DIRTY_SCENE)
      }).catch(() => {
        if (this._destroyed || !this._renderer || this._bgCache !== bgCache || this._state.customBgImage !== clean) return
        this._state.bgPhotoEntry = null
        this._scheduleRender(DIRTY_BG | DIRTY_SCENE)
      })
    },

    _loadSheerTexture(src) {
      if (!this._state || this._destroyed) return
      const clean = typeof src === 'string' ? src.trim() : ''
      this._state.sheerProductTexture = clean
      if (!clean) {
        this._state.sheerTextureEntry = null
        if (this.data.renderMode === 'fallback') return this._syncFallback()
        this._scheduleRender(DIRTY_SCENE)
        return
      }
      if (this.data.renderMode === 'fallback') return this._syncFallback()
      if (!this._canvas) return
      this._state.sheerTextureEntry = null
      this._scheduleRender(DIRTY_SCENE)
      const cache = this._sheerCache
      cache.load(this._canvas, clean).then(({ entry, stale }) => {
        if (stale || this._destroyed || !this._renderer || this._sheerCache !== cache || this._state.sheerProductTexture !== clean) return
        this._state.sheerTextureEntry = entry
        this._scheduleRender(DIRTY_SCENE)
      }).catch(() => {
        if (this._destroyed || !this._renderer || this._sheerCache !== cache || this._state.sheerProductTexture !== clean) return
        this._state.sheerTextureEntry = null
        this._scheduleRender(DIRTY_SCENE)
      })
    },

    onCanvasTouchStart(e) {
      if (!this._state || this._destroyed || !this._state.fabric) return
      const touch = (e && e.touches && e.touches[0]) || (e && e.changedTouches && e.changedTouches[0])
      if (!touch) return
      const x = Number.isFinite(Number(touch.x)) ? Number(touch.x) : Number(touch.clientX || 0)
      const y = Number.isFinite(Number(touch.y)) ? Number(touch.y) : Number(touch.clientY || 0)
      this._gesture = {
        startX: x,
        startY: y,
        startOpening: Number.isFinite(Number(this._state.opening)) ? Number(this._state.opening) : 36,
        moved: false
      }
      this._openingAnim = null
      this._state.isDragging = true
    },

    onCanvasTouchMove(e) {
      if (!this._gesture || !this._state || this._destroyed) return
      const touch = (e && e.touches && e.touches[0]) || (e && e.changedTouches && e.changedTouches[0])
      if (!touch) return
      const x = Number.isFinite(Number(touch.x)) ? Number(touch.x) : Number(touch.clientX || 0)
      const y = Number.isFinite(Number(touch.y)) ? Number(touch.y) : Number(touch.clientY || 0)
      const deltaX = x - this._gesture.startX
      const deltaY = y - this._gesture.startY
      if (Math.abs(deltaX) < 2 && Math.abs(deltaY) < 2) return
      this._gesture.moved = true

      const nextOpening = computeGestureOpening({
        startOpening: this._gesture.startOpening,
        deltaX,
        deltaY,
        width: this._width || 360,
        height: this._height || 220,
        isRoller: !!this._state.isRoller,
        layout: this._state.layout || 0,
        startX: this._gesture.startX
      })
      if (nextOpening === this._state.opening) return
      this._state.opening = nextOpening
      if (!this._state.isRoller) {
        const { left, right } = sceneFor({ layout: this._state.layout || 0, opening: nextOpening })
        this._state.left = left
        this._state.right = right
      }
      this._scheduleRender(DIRTY_SCENE)
      const now = Date.now()
      if (now - (this._lastGestureEmit || 0) >= 60) {
        this._lastGestureEmit = now
        this.triggerEvent('openingchanging', { opening: nextOpening })
      }
    },

    onCanvasTouchEnd() {
      if (!this._gesture || !this._state || this._destroyed) return
      const moved = this._gesture.moved
      this._gesture = null
      this._state.isDragging = false
      this._scheduleRender(DIRTY_SCENE)
      if (moved) {
        this.triggerEvent('openingchange', { opening: this._state.opening })
      }
    },

    onCanvasTouchCancel() {
      this.onCanvasTouchEnd()
    },

    animateOpeningTo(targetOpening, duration = 200) {
      if (!this._state || this._destroyed) return
      const target = Math.max(0, Math.min(100, Number(targetOpening) || 0))
      if (this.data.renderMode === 'fallback' || !this._renderer || !this._canvas) {
        this._state.opening = target
        if (!this._state.isRoller) {
          const { left, right } = sceneFor({ layout: this._state.layout || 0, opening: target })
          this._state.left = left
          this._state.right = right
        }
        if (this.data.renderMode === 'fallback') this._syncFallback()
        return
      }
      this._openingAnim = {
        from: Number(this._state.opening) || 0,
        to: target,
        start: Date.now(),
        duration: Math.max(60, Number(duration) || 200)
      }
      this._scheduleRender(DIRTY_SCENE)
    },

    _loadTexture(src) {
      if (!this._state || this._destroyed) return
      this._state.fabricTexture = src
      if (this.data.renderMode === 'fallback') return this._syncFallback()
      if (!this._canvas) return
      this._state.textureEntry = null
      this._scheduleRender(DIRTY_SCENE)
      const cache = this._cache
      cache.load(this._canvas, src).then(({ entry, stale }) => {
        if (stale || this._destroyed || !this._renderer || this._cache !== cache || this._state.fabricTexture !== src) return
        this._state.textureEntry = entry
        this._scheduleRender(DIRTY_SCENE)
      }).catch(() => {
        if (this._destroyed || !this._renderer || this._cache !== cache || this._state.fabricTexture !== src) return
        this.triggerEvent('textureerror', { src })
      })
    },

    _syncState(patch, flag) {
      if (!this._state || this._destroyed) return
      Object.assign(this._state, patch)
      if (this.data.renderMode === 'fallback') return this._syncFallback()
      this._scheduleRender(flag)
    },

    _scheduleRender(flag) {
      this._dirtyFlags |= flag
      if (!this._renderer || !this._canvas || this._rafId !== null) return
      this._rafId = this._canvas.requestAnimationFrame(() => this._tick())
    },

    _tick() {
      this._rafId = null
      if (this._destroyed || !this._renderer) return

      let needNextFrame = false
      if (this._angleAnim) {
        const t = (Date.now() - this._angleAnim.start) / this._angleAnim.duration
        if (t >= 1) {
          this._state.currentAngle = this._angleAnim.to
          this._angleAnim = null
          this._state.animating = false
          this._dirtyFlags |= DIRTY_ALL
        } else {
          this._state.currentAngle = this._angleAnim.from + (this._angleAnim.to - this._angleAnim.from) * easeOutCubic(t)
          this._dirtyFlags |= DIRTY_ALL
          needNextFrame = true
        }
      }

      if (this._openingAnim) {
        const t = (Date.now() - this._openingAnim.start) / this._openingAnim.duration
        const nextVal = t >= 1
          ? this._openingAnim.to
          : Math.round(this._openingAnim.from + (this._openingAnim.to - this._openingAnim.from) * easeOutCubic(t))
        this._state.opening = nextVal
        if (!this._state.isRoller) {
          const { left, right } = sceneFor({ layout: this._state.layout || 0, opening: nextVal })
          this._state.left = left
          this._state.right = right
        }
        this._dirtyFlags |= DIRTY_SCENE
        if (t >= 1) {
          this._openingAnim = null
        } else {
          needNextFrame = true
        }
      }

      if (this._dirtyFlags) {
        const flags = this._dirtyFlags
        this._dirtyFlags = 0
        try { this._renderer.render(this._state, flags) }
        catch (_) { this._enterFallback('draw_failed'); return }
        if (!this._readySent && (!this._state.fabricTexture || !this._state.fabric || this._state.textureEntry)) {
          this._readySent = true
          this.triggerEvent('ready', { mode: 'canvas2d', dpr: this._dpr, width: this._width, height: this._height })
        }
      }

      if (needNextFrame) {
        this._rafId = this._canvas.requestAnimationFrame(() => this._tick())
      }
    },

    _releaseCanvas() {
      this._initToken = (this._initToken || 0) + 1
      clearTimeout(this._initTimer)
      if (this._canvas && this._rafId !== null) this._canvas.cancelAnimationFrame(this._rafId)
      this._rafId = null
      this._angleAnim = null
      this._openingAnim = null
      if (this._renderer) this._renderer.dispose()
      this._renderer = this._canvas = null
      if (this._cache) this._cache.dispose()
      if (this._bgCache) this._bgCache.dispose()
      if (this._sheerCache) this._sheerCache.dispose()
      if (this._state) {
        this._state.textureEntry = null
        this._state.bgPhotoEntry = null
        this._state.sheerTextureEntry = null
        this._state.currentAngle = this._state.targetAngle
        this._state.animating = false
      }
    },

    _enterFallback(reason) {
      if (this._destroyed || this.data.renderMode === 'fallback') return
      this._fallbackReason = reason
      this._releaseCanvas()
      this.setData({ renderMode: 'fallback', fallbackScene: this._fallbackScene() })
      this.triggerEvent('fallback', { reason })
    },

    _fallbackScene() {
      const { room, fabric, sheer, color, pattern, left, right, sheerColor, sheerTexture, fabricTexture, tintStrength, targetAngle } = this._state
      const photoActive = !!(fabricTexture && fabric)
      return { room, fabric, sheer, color, pattern, left, right, sheerColor, sheerTexture, fabricTexture,
        tintStrength: Number(tintStrength) > 0 ? Math.min(0.28, Number(tintStrength)) : 0,
        photoActive, viewAngle: photoActive ? targetAngle : 0,
        leftFacets: photoActive ? clothFacets(left) : [], rightFacets: photoActive ? clothFacets(right) : [] }
    },

    _syncFallback() {
      this.setData({ fallbackScene: this._fallbackScene() })
    },

    onTextureError(e) {
      const src = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.src
      this.triggerEvent('textureerror', { src: src || '' })
    }
  }
})
