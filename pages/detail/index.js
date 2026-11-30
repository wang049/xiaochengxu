const { getProduct, describeProduct } = require('../../data/catalog.js')
const { readProducts, getScheme, saveScheme, removeProduct } = require('../../data/local.js')
const { rooms, palette, patterns, layouts, layerModes, sheerTones, sheerStyles, combinations, normalizeScheme, pairSceneFor } = require('../../data/curtains.js')
const { angles, photoSource, clothFacets } = require('../../data/photo-preview.js')
const toast = title => wx.showToast({ title, icon: 'none' })

Page({
  data: { product: null, textureError: false, photoAngle: 1, rooms, palette, patterns, layouts, layerModes, sheerTones, sheerStyles, combinations, scheme: normalizeScheme(), scene: pairSceneFor() },
  onLoad(options) {
    this.id = options && options.id
  },
  onShow() {
    const product = getProduct(this.id, readProducts())
    const old = this.data.product
    this.setData({ product: product ? describeProduct(product) : null })
    if (!product) return
    const textureChanged = !old || photoSource(old) !== photoSource(product)
    if (textureChanged && this.data.textureError) this.setData({ textureError: false })
    if (!old || old.roomIndex !== product.roomIndex) {
      this.apply(getScheme(product.id) || this.initial(product))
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
    const leftFacets = photoActive ? clothFacets(scene.left) : []
    const rightFacets = photoActive ? clothFacets(scene.right) : []
    this.setData({ scheme, scene: { ...scene, fabricTexture, photoActive, leftFacets, rightFacets, viewAngle: angles[this.data.photoAngle] } })
  },
  choosePhotoAngle(e) {
    const angle = Number(e.currentTarget.dataset.index)
    if (!this.data.scene.photoActive || !Number.isInteger(angle) || angles[angle] === undefined) return
    this.setData({ photoAngle: angle, scene: { ...this.data.scene, viewAngle: angles[angle] } })
  },
  onTextureError(e) {
    if (!this.data.scene.fabricTexture || e.currentTarget.dataset.src !== this.data.scene.fabricTexture) return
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
  onOpening(e) {
    this.apply({ ...this.data.scheme, opening: Number(e.detail.value) })
  },
  reset() {
    this.apply(this.initial(this.data.product))
  },
  save() {
    try {
      saveScheme(this.id, this.data.scheme)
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
