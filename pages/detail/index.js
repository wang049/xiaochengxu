const { getProduct, describeProduct } = require('../../data/catalog.js')
const { readProducts, getScheme, saveScheme, removeProduct } = require('../../data/local.js')
const { rooms, windowScenes, lightingModes, defaultWindowSceneForRoom, palette, patterns, layouts, layerModes, sheerTones, sheerStyles, combinations, normalizeScheme, sceneFor, pairSceneFor } = require('../../data/curtains.js')
const { angles, photoSource } = require('../../data/photo-preview.js')
const { normalizeCropRect } = require('../../data/fabric-crop.js')
const { generateRoomPreview } = require('../../data/ai-room-preview.js')
const { getShopProfile, isOwnerMode } = require('../../data/store.js')
const { deleteProductFromCloud } = require('../../data/cloud.js')
const { buildPosterModel, drawSelectionPoster, buildShareAppMessage } = require('../../data/poster.js')

const schemeKey = s => JSON.stringify(normalizeScheme(s))
const openingStatus = (opening, dirty) => ({ openingText: opening, dirty })
const toast = title => wx.showToast && wx.showToast({ title, icon: 'none' })

function resolveRoomCover(product) {
  if (!product) return ''
  return product.roomCover || product.image || product.posterPath || ''
}

function isAlbumPermissionDenied(err) {
  const msg = String((err && (err.errMsg || err.message)) || '').toLowerCase()
  return /auth deny|authorize|permission|denied/.test(msg)
}

Page({
  data: {
    product: null, mediaError: false, tab: 'tryon', previewView: 'tryon',
    roomCoverUrl: '', roomCoverSource: 'room', roomCoverError: false,
    aiGenerating: false, aiStatusText: '', tintEnabled: false,
    ownerMode: false,
    shopProfile: getShopProfile(),
    posterGenerating: false,
    posterVisible: false,
    posterImagePath: '',
    posterSaving: false,
    showBack: false, forceFallback: false, activePreset: -1, ...openingStatus(36, false),
    textureError: false, photoAngle: 1, rooms, windowScenes, lightingModes, palette, patterns, layouts, layerModes, sheerTones, sheerStyles, combinations,
    scheme: normalizeScheme(), scene: pairSceneFor()
  },
  onLoad(options) {
    this.id = options && options.id
    this.setData({ showBack: typeof getCurrentPages !== 'function' || getCurrentPages().length <= 1 })
  },
  onResize() {
    const canvas = this.selectComponent && this.selectComponent('#photo-tryon')
    if (canvas) canvas.invalidateSize()
  },
  onTab(e) {
    const tab = e.currentTarget.dataset.tab
    if (tab === 'tryon' || tab === 'product') this.setData({ tab })
  },
  onPreviewView(e) {
    const view = e.currentTarget.dataset.view
    if (view !== 'room' && view !== 'tryon') return
    this.setData({ previewView: view }, () => {
      if (view === 'tryon') {
        const canvas = this.selectComponent && this.selectComponent('#photo-tryon')
        if (canvas) canvas.invalidateSize()
      }
    })
  },
  onRoomCoverError() {
    this.setData({ roomCoverError: true })
  },
  toggleTint() {
    this.setData({ tintEnabled: !this.data.tintEnabled })
    this.apply(this.data.scheme)
  },
  async generateAiRoomCover() {
    const product = this.data.product
    if (!product || this.data.aiGenerating) return
    this.setData({ aiGenerating: true, aiStatusText: '正在请求 AI 实景主图…' })
    try {
      const result = await generateRoomPreview({
        product,
        fabricImage: photoSource(product),
        fabricCrop: product.fabricCrop,
        room: rooms[this.data.scheme.room].label,
        opening: this.data.scheme.opening,
        fallbackCover: resolveRoomCover(product)
      })
      this.setData({
        roomCoverUrl: result.imageUrl || resolveRoomCover(product),
        roomCoverSource: result.source === 'ai' ? 'ai' : (product.roomCover ? 'room' : 'local'),
        roomCoverError: false,
        aiStatusText: result.message || ''
      })
      if (result.message) toast(result.message)
    } finally {
      this.setData({ aiGenerating: false })
    }
  },
  onMediaError(e) {
    if (this.data.product && e.currentTarget.dataset.src === this.data.product.mediaPath) this.setData({ mediaError: true })
  },
  async exportPreview() {
    const canvas = this.selectComponent && this.selectComponent('#photo-tryon')
    if (!canvas || this.exporting) return
    this.exporting = true
    try {
      const path = await canvas.exportImage()
      wx.previewImage({ urls: [path], fail: () => toast('无法打开效果图') })
    } catch (_) { toast('当前预览无法导出，请稍后重试') }
    finally { this.exporting = false }
  },
  _queryPosterCanvas() {
    return new Promise((resolve, reject) => {
      if (typeof wx === 'undefined' || !wx || typeof wx.createSelectorQuery !== 'function') {
        reject(new Error('SelectorQuery unavailable'))
        return
      }
      const query = wx.createSelectorQuery().in(this)
      query.select('#selection-poster-canvas').fields({ node: true, size: true }).exec(res => {
        const node = res && res[0] && res[0].node
        if (!node) {
          reject(new Error('Poster canvas node not found'))
          return
        }
        resolve(node)
      })
    })
  },
  async generateSelectionPoster() {
    const product = this.data.product
    if (!product || this.data.posterGenerating) return
    this.setData({ posterGenerating: true })
    if (wx.showLoading) wx.showLoading({ title: '正在生成选款海报…', mask: true })
    try {
      let previewImage = this.data.roomCoverUrl || resolveRoomCover(product)
      if (this.data.previewView === 'tryon') {
        const tryonCanvas = this.selectComponent && this.selectComponent('#photo-tryon')
        if (tryonCanvas && typeof tryonCanvas.exportImage === 'function') {
          try {
            const exported = await tryonCanvas.exportImage()
            if (exported) previewImage = exported
          } catch (_) { /* 降级使用实景主图或示意画布 */ }
        }
      }
      const model = buildPosterModel({
        product,
        scheme: this.data.scheme,
        shopProfile: this.data.shopProfile || getShopProfile(),
        previewImage,
        previewView: this.data.previewView
      })
      const canvas = await this._queryPosterCanvas()
      const ctx = canvas.getContext('2d')
      const winInfo = (wx.getWindowInfo && wx.getWindowInfo()) || (wx.getSystemInfoSync && wx.getSystemInfoSync()) || {}
      const dpr = Math.min(2, Math.max(1, Number(winInfo.pixelRatio) || 2))
      await drawSelectionPoster(canvas, ctx, model, { width: 750, height: 1180, dpr })
      const tempFilePath = await new Promise((resolve, reject) => {
        wx.canvasToTempFilePath({
          canvas,
          width: 750,
          height: 1180,
          destWidth: 750 * dpr,
          destHeight: 1180 * dpr,
          fileType: 'png',
          success: res => resolve(res.tempFilePath),
          fail: reject
        })
      })
      this.setData({ posterImagePath: tempFilePath, posterVisible: true })
    } catch (_) {
      toast('选款海报生成失败，请稍后重试')
    } finally {
      if (wx.hideLoading) wx.hideLoading()
      this.setData({ posterGenerating: false })
    }
  },
  closePosterModal() {
    this.setData({ posterVisible: false })
  },
  noop() {},
  previewPosterFull() {
    if (!this.data.posterImagePath || !wx.previewImage) return
    wx.previewImage({ urls: [this.data.posterImagePath], fail: () => toast('无法预览海报') })
  },
  savePosterToAlbum() {
    const filePath = this.data.posterImagePath
    if (!filePath || this.data.posterSaving) return
    if (!wx.saveImageToPhotosAlbum) {
      toast('当前环境不支持直接保存到相册，可点大图长按保存')
      return
    }
    this.setData({ posterSaving: true })
    wx.saveImageToPhotosAlbum({
      filePath,
      success: () => {
        this.setData({ posterSaving: false })
        toast('选款海报已保存到手机相册')
      },
      fail: err => {
        this.setData({ posterSaving: false })
        if (isAlbumPermissionDenied(err)) {
          wx.showModal({
            title: '需要相册保存权限',
            content: '请在设置中开启「保存到相册」权限，开启后即可一键保存选款海报。',
            confirmText: '去设置',
            success: res => {
              if (res.confirm && wx.openSetting) {
                wx.openSetting({
                  success: settingRes => {
                    if (settingRes && settingRes.authSetting && settingRes.authSetting['scope.writePhotosAlbum']) {
                      this.savePosterToAlbum()
                    }
                  }
                })
              }
            }
          })
        } else if (!/cancel/i.test((err && err.errMsg) || '')) {
          toast('保存相册失败，可点击大图长按保存')
        }
      },
      complete: () => {
        if (this.data.posterSaving) this.setData({ posterSaving: false })
      }
    })
  },
  onShow() {
    const product = getProduct(this.id, readProducts())
    const old = this.data.product
    let forceFallback = false
    try { forceFallback = wx.getStorageSync('curtain-tryon-force-fallback') === true } catch (_) {}
    if (!old || !product || old.mediaPath !== product.mediaPath) this.setData({ mediaError: false })
    const roomCoverUrl = resolveRoomCover(product)
    const nextPatch = {
      forceFallback,
      ownerMode: isOwnerMode(),
      shopProfile: getShopProfile(),
      product: product ? describeProduct(product) : null
    }
    if (!old || !product || old.id !== product.id) {
      nextPatch.roomCoverUrl = roomCoverUrl
      nextPatch.roomCoverSource = product && product.roomCover ? 'room' : 'local'
      nextPatch.roomCoverError = false
      nextPatch.aiStatusText = ''
      nextPatch.previewView = product && product.roomCover ? 'room' : 'tryon'
    } else if (roomCoverUrl && !this.data.roomCoverUrl) {
      nextPatch.roomCoverUrl = roomCoverUrl
    }
    this.setData(nextPatch)
    if (!product) return
    const textureChanged = !old || photoSource(old) !== photoSource(product) ||
      JSON.stringify(old.fabricCrop || null) !== JSON.stringify(product.fabricCrop || null)
    if (textureChanged && this.data.textureError) this.setData({ textureError: false })
    if (!old || old.roomIndex !== product.roomIndex) {
      const saved = getScheme(product.id)
      this.savedKey = saved ? schemeKey(saved) : null
      this.apply(saved || this.initial(product))
    } else if (textureChanged) {
      this.apply(this.data.scheme)
    }
  },
  initial(product) {
    return {
      room: product.roomIndex,
      windowScene: defaultWindowSceneForRoom(product.roomIndex),
      lighting: 0,
      tone: product.tone,
      layout: product.layout
    }
  },
  apply(value) {
    const scheme = normalizeScheme(value)
    const product = this.data.product
    const fabricTexture = this.data.textureError ? '' : photoSource(product)
    const fabricCrop = product && product.fabricCrop ? normalizeCropRect(product.fabricCrop) : null
    const scene = pairSceneFor(scheme)
    const photoActive = !!(fabricTexture && scene.fabric)
    const tintStrength = photoActive && this.data.tintEnabled ? 0.22 : 0
    const key = schemeKey(scheme)
    const activePreset = combinations.findIndex(preset => Object.keys(preset).every(field => field === 'label' || scheme[field] === preset[field]) && scheme.layerMode === 0)
    this.setData({ scheme, activePreset, ...openingStatus(scheme.opening, key !== this.savedKey),
      scene: { ...scene, fabricTexture: scene.fabric ? fabricTexture : '', fabricCrop, tintStrength, photoActive, viewAngle: photoActive ? angles[this.data.photoAngle] : 0 } })
  },
  choosePhotoAngle(e) {
    const angle = Number(e.currentTarget.dataset.index)
    if (!this.data.scene.photoActive || !Number.isInteger(angle) || angles[angle] === undefined) return
    this.setData({ photoAngle: angle, 'scene.viewAngle': angles[angle] })
  },
  onTextureError(e) {
    const src = e.detail && e.detail.src || e.currentTarget && e.currentTarget.dataset.src
    if (!src || src !== this.data.scene.fabricTexture) return
    this.setData({ textureError: true })
    this.apply(this.data.scheme)
  },
  choose(e) {
    const { field, index } = e.currentTarget.dataset
    const idx = Number(index)
    if (field === 'windowScene' && windowScenes[idx]) {
      this.apply({ ...this.data.scheme, windowScene: idx, room: windowScenes[idx].roomIndex })
      return
    }
    if (field === 'room' && rooms[idx]) {
      this.apply({ ...this.data.scheme, room: idx, windowScene: defaultWindowSceneForRoom(idx) })
      return
    }
    if (['lighting', 'tone', 'pattern', 'layout', 'layerMode', 'sheerTone', 'sheerStyle'].includes(field)) {
      this.apply({ ...this.data.scheme, [field]: idx })
    }
  },
  useCombination(e) {
    const preset = combinations[Number(e.currentTarget.dataset.index)]
    if (preset) this.apply({ ...this.data.scheme, ...preset, layerMode: 0 })
  },
  nextTone() {
    this.apply({ ...this.data.scheme, tone: (this.data.scheme.tone + 1) % palette.length })
  },
  onOpeningChanging(e) {
    const opening = Number(e.detail.value)
    if (!Number.isFinite(opening)) return
    if (this.data.previewView !== 'tryon') this.setData({ previewView: 'tryon' })
    const { left, right } = sceneFor({ ...this.data.scheme, opening })
    const canvas = this.selectComponent && this.selectComponent('#photo-tryon')
    if (canvas) canvas.setLiveState({ left, right, opening, isDragging: true })
    const now = Date.now()
    if (now - (this.lastOpeningLabel || 0) >= 85) {
      this.lastOpeningLabel = now
      this.setData({ openingText: opening })
    }
  },
  onOpening(e) {
    const opening = Number(e.detail.value)
    if (!Number.isFinite(opening)) return
    if (this.data.previewView !== 'tryon') this.setData({ previewView: 'tryon' })
    const { left, right } = sceneFor({ ...this.data.scheme, opening })
    const canvas = this.selectComponent && this.selectComponent('#photo-tryon')
    if (canvas) canvas.setLiveState({ left, right, opening, isDragging: false })
    this.apply({ ...this.data.scheme, opening })
  },
  reset() {
    this.apply(this.initial(this.data.product))
  },
  save() {
    try {
      saveScheme(this.id, this.data.scheme)
      this.savedKey = schemeKey(this.data.scheme)
      this.setData({ dirty: false })
      toast('搭配已保存到本机')
    } catch (_) { toast('保存失败，请检查本机存储空间') }
  },
  remove() {
    const product = this.data.product
    if (!product || !product.mediaPath) return
    wx.showModal({ title: '删除商品？', content: '将从门店展厅移除该商品及其素材。', success: result => {
      if (!result.confirm) return
      try { removeProduct(product) } catch (_) { toast('删除失败'); return }
      Promise.resolve(deleteProductFromCloud(product.id)).catch(() => {})
      this.goBack()
    } })
  },
  goBack() {
    if (getCurrentPages().length > 1) wx.navigateBack()
    else wx.reLaunch({ url: '/pages/catalog/index' })
  },
  onShareAppMessage() {
    const product = this.data.product
    const win = windowScenes[this.data.scheme.windowScene]
    const light = lightingModes[this.data.scheme.lighting]
    const sceneSummary = win && light ? `${win.label}·${light.label}` : ''
    return buildShareAppMessage({
      product,
      shopProfile: this.data.shopProfile || getShopProfile(),
      sceneSummary
    })
  },
  onShareTimeline() {
    const msg = this.onShareAppMessage()
    return {
      title: msg.title,
      query: this.id ? `id=${encodeURIComponent(this.id)}` : '',
      ...(msg.imageUrl ? { imageUrl: msg.imageUrl } : {})
    }
  }
})
