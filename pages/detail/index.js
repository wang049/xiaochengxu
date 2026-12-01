const { getProduct, describeProduct } = require('../../data/catalog.js')
const { readProducts, getScheme, saveScheme, removeProduct } = require('../../data/local.js')
const { rooms, palette, patterns, layouts, layerModes, sheerTones, sheerStyles, combinations, normalizeScheme, sceneFor, pairSceneFor } = require('../../data/curtains.js')
const { angles, photoSource } = require('../../data/photo-preview.js')
const schemeKey = s => JSON.stringify(normalizeScheme(s))
const openingStatus = (opening, dirty) => ({ openingText: opening, dirty })
const toast = title => wx.showToast({ title, icon: 'none' })

Page({
  data: { product: null, mediaError: false, tab: 'tryon', showBack: false, forceFallback: false, activePreset: -1, ...openingStatus(36, false), textureError: false, photoAngle: 1, rooms, palette, patterns, layouts, layerModes, sheerTones, sheerStyles, combinations, scheme: normalizeScheme(), scene: pairSceneFor() },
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
  onShow() {
    const product = getProduct(this.id, readProducts())
    const old = this.data.product
    let forceFallback = false
    try { forceFallback = wx.getStorageSync('curtain-tryon-force-fallback') === true } catch (_) {}
    if (!old || !product || old.mediaPath !== product.mediaPath) this.setData({ mediaError: false })
    this.setData({ forceFallback, product: product ? describeProduct(product) : null })
    if (!product) return
    const textureChanged = !old || photoSource(old) !== photoSource(product)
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
    return { room: product.roomIndex, tone: product.tone, layout: product.layout }
  },
  apply(value) {
    const scheme = normalizeScheme(value)
    const product = this.data.product
    const fabricTexture = this.data.textureError ? '' : photoSource(product)
    const scene = pairSceneFor(scheme)
    const photoActive = !!(fabricTexture && scene.fabric)
    const key = schemeKey(scheme)
    const activePreset = combinations.findIndex(preset => Object.keys(preset).every(field => field === 'label' || scheme[field] === preset[field]) && scheme.layerMode === 0)
    this.setData({ scheme, activePreset, ...openingStatus(scheme.opening, key !== this.savedKey),
      scene: { ...scene, fabricTexture: scene.fabric ? fabricTexture : '', photoActive, viewAngle: photoActive ? angles[this.data.photoAngle] : 0 } })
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
    if (['room', 'tone', 'pattern', 'layout', 'layerMode', 'sheerTone', 'sheerStyle'].includes(field)) this.apply({ ...this.data.scheme, [field]: Number(index) })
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
    wx.showModal({ title: '删除本机商品？', content: '将从本机展厅移除商品及其素材。', success: result => {
      if (!result.confirm) return
      try { removeProduct(product) } catch (_) { toast('删除失败'); return }
      this.goBack()
    } })
  },
  goBack() {
    if (getCurrentPages().length > 1) wx.navigateBack()
    else wx.reLaunch({ url: '/pages/catalog/index' })
  }
})
