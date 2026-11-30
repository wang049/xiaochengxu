const { kinds, rooms, positions, classify } = require('../../data/curtains.js')
const { readProducts, persistMedia, discardMedia, upsert } = require('../../data/local.js')
const toast = title => wx.showToast({ title, icon: 'none' })

Page({
  data: {
    name: '', description: '', kind: 4, room: 0, position: 0, kinds, rooms: rooms.map(r => r.label),
    positions, mediaType: '', preview: '', fabricTexture: '', editing: false, saving: false, picking: false
  },
  onLoad({ id } = {}) {
    this.overrides = {}
    if (!id) return
    this.existing = readProducts().find(item => item.id === id)
    if (!this.existing) { toast('未找到本机商品'); wx.navigateBack(); return }
    const { name, kind, roomIndex, position, mediaType, mediaPath } = this.existing
    this.overrides = { kind: true, room: true }
    this.setData({ name, description: this.existing.description || '', kind, room: roomIndex, position, mediaType, preview: mediaPath, fabricTexture: this.existing.fabricTexture || '', editing: true })
  },
  onName(e) {
    const name = e.detail.value
    const suggested = classify(name)
    const patch = { name }
    for (const field of ['kind', 'room']) if (!this.overrides[field]) patch[field] = suggested[field]
    this.setData(patch)
  },
  onDescription(e) {
    this.setData({ description: e.detail.value })
  },
  onPicker(e) {
    const field = e.currentTarget.dataset.field
    if (!['kind', 'room', 'position'].includes(field)) return
    this.overrides[field] = true
    this.setData({ [field]: Number(e.detail.value) })
  },
  resetSuggestions() {
    this.overrides = {}
    this.setData(classify(this.data.name))
  },
  pickMedia(e) {
    if (this.data.picking || this.data.saving) return
    const { type, slot } = e.currentTarget.dataset
    const texture = slot === 'texture'
    if (!['image', 'video'].includes(type) || (texture && type !== 'image')) return
    if (!wx.chooseMedia) { toast('请更新微信后再选择素材'); return }
    this.setData({ picking: true })
    wx.chooseMedia({
      count: 1, mediaType: [type], sourceType: ['album', 'camera'], maxDuration: 30, sizeType: ['compressed'],
      success: res => {
        const file = res.tempFiles && res.tempFiles[0]
        if (!file || !file.tempFilePath) { toast('未取得素材'); return }
        if (file.size > 20 * 1024 * 1024) { toast('请选择小于 20 MB 的素材'); return }
        if (texture) {
          this.textureTemp = file.tempFilePath
          this.setData({ fabricTexture: this.textureTemp })
        } else {
          this.temp = file.tempFilePath
          this.setData({ preview: this.temp, mediaType: type })
        }
      },
      fail: err => { if (!/cancel/i.test(err.errMsg || '')) toast('无法选择素材，请检查权限') },
      complete: () => this.setData({ picking: false })
    })
  },
  clearTexture() {
    if (this.data.picking || this.data.saving) return
    this.textureTemp = undefined
    this.setData({ fabricTexture: '' })
  },
  async save() {
    const form = this.data
    if (form.saving || form.picking || this.saved) return
    if (!form.name.trim()) { toast('请填写窗帘名称'); return }
    if (!form.preview) { toast('请先选择照片或视频'); return }
    this.setData({ saving: true })
    let newPath
    let newTexture
    let product
    try {
      newPath = this.temp ? await persistMedia(this.temp) : undefined
      newTexture = this.textureTemp ? await persistMedia(this.textureTemp) : undefined
      product = upsert(form, this.existing, newPath || form.preview, newTexture || form.fabricTexture)
    } catch (_) {
      discardMedia(newPath)
      discardMedia(newTexture)
      toast('保存失败，请检查本机存储空间')
      this.setData({ saving: false })
      return
    }
    if (newPath && this.existing) discardMedia(this.existing.mediaPath)
    if (this.existing && this.existing.fabricTexture !== product.fabricTexture) discardMedia(this.existing.fabricTexture)
    this.saved = true
    const url = '/pages/detail/index?id=' + product.id
    if (this.existing) wx.navigateBack()
    else wx.redirectTo({ url, fail: () => wx.reLaunch({ url: '/pages/catalog/index' }) })
  }
})
