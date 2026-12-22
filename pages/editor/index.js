const { kinds, rooms, positions, classify } = require('../../data/curtains.js')
const {
  MAX_CASE_PHOTOS,
  SHADING_OPTIONS,
  MATERIAL_OPTIONS,
  STYLE_OPTIONS,
  PRICE_PRESETS,
  normalizeSellingTags,
  normalizeCasePhotos
} = require('../../data/catalog.js')
const { readProducts, persistMedia, discardMedia, upsert } = require('../../data/local.js')
const { DEFAULT_AUTO_CROP, CROP_PRESETS, normalizeCropRect, autoDetectCropFromImage } = require('../../data/fabric-crop.js')
const { analyzeCurtainImage } = require('../../data/image-analyzer.js')
const { getCloudStatus, uploadMediaIfCloud, saveProductToCloud } = require('../../data/cloud.js')
const { PERSONAL_RECORD_MODE, isOwnerMode } = require('../../data/store.js')

const toast = title => wx.showToast({ title, icon: 'none' })

function cropViewStyle(rect) {
  const c = normalizeCropRect(rect)
  return {
    cropBoxStyle: `left:${(c.x * 100).toFixed(1)}%;top:${(c.y * 100).toFixed(1)}%;width:${(c.w * 100).toFixed(1)}%;height:${(c.h * 100).toFixed(1)}%;`,
    cropX: Math.round(c.x * 100),
    cropY: Math.round(c.y * 100),
    cropW: Math.round(c.w * 100),
    cropH: Math.round(c.h * 100)
  }
}

Page({
  data: {
    personalMode: PERSONAL_RECORD_MODE,
    name: '',
    description: '',
    shadingRate: '',
    materialTag: '',
    priceLabel: '',
    styleTags: [],
    customStyleInput: '',
    isHot: false,
    dominantColor: '#e2d6ca',
    aiAnalyzing: false,
    aiSummary: '',
    showAdvancedCrop: false,
    shadingOptions: SHADING_OPTIONS,
    materialOptions: MATERIAL_OPTIONS,
    styleOptions: STYLE_OPTIONS,
    pricePresets: PRICE_PRESETS,
    kind: 4,
    room: 0,
    position: 0,
    kinds,
    rooms: rooms.map(r => r.label),
    positions,
    mediaType: '',
    preview: '',
    fabricTexture: '',
    posterPath: '',
    casePhotos: [],
    maxCasePhotos: MAX_CASE_PHOTOS,
    fabricCrop: { ...DEFAULT_AUTO_CROP },
    cropPresets: CROP_PRESETS,
    cropPreset: 'auto',
    cropDetecting: false,
    ...cropViewStyle(DEFAULT_AUTO_CROP),
    cloudReady: false,
    missing: false,
    editing: false,
    saving: false,
    picking: false
  },
  onLoad({ id } = {}) {
    if (!isOwnerMode()) { this.setData({ missing: true }); toast('请先进入管理模式'); wx.reLaunch({ url: '/pages/catalog/index' }); return }
    this.overrides = {}
    const cloudStatus = getCloudStatus()
    this.setData({ cloudReady: !!cloudStatus.ready })
    if (!id) return
    this.existing = readProducts().find(item => item.id === id)
    if (!this.existing) {
      this.setData({ missing: true })
      toast('未找到本机商品')
      this.backTimer = setTimeout(() => wx.navigateBack({ fail: () => wx.reLaunch({ url: '/pages/catalog/index' }) }), 1200)
      return
    }
    const { name, kind, roomIndex, position, mediaType, mediaPath } = this.existing
    const crop = normalizeCropRect(this.existing.fabricCrop || DEFAULT_AUTO_CROP)
    const tags = normalizeSellingTags(this.existing)
    this.overrides = { kind: true, room: true }
    this.setData({
      name,
      description: this.existing.description || '',
      shadingRate: tags.shadingRate,
      materialTag: tags.materialTag,
      priceLabel: tags.priceLabel,
      styleTags: tags.styleTags,
      isHot: !!this.existing.isHot,
      dominantColor: this.existing.color || '#e2d6ca',
      kind,
      room: roomIndex,
      position,
      mediaType,
      preview: mediaPath,
      posterPath: this.existing.posterPath || '',
      fabricTexture: this.existing.fabricTexture || '',
      casePhotos: normalizeCasePhotos(this.existing.casePhotos),
      fabricCrop: crop,
      cropPreset: 'custom',
      ...cropViewStyle(crop),
      editing: true
    })
  },
  onUnload() { clearTimeout(this.backTimer) },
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
  onTagInput(e) {
    const field = e.currentTarget.dataset.field
    if (!['shadingRate', 'materialTag', 'priceLabel'].includes(field)) return
    this.setData({ [field]: e.detail.value })
  },
  pickTagPreset(e) {
    const { field, value } = e.currentTarget.dataset
    if (!['shadingRate', 'materialTag', 'priceLabel'].includes(field)) return
    const next = this.data[field] === value ? '' : value
    this.setData({ [field]: next })
  },
  toggleStyleTag(e) {
    const { value } = e.currentTarget.dataset
    if (!value) return
    const current = Array.isArray(this.data.styleTags) ? [...this.data.styleTags] : []
    const idx = current.indexOf(value)
    if (idx >= 0) {
      current.splice(idx, 1)
    } else {
      if (current.length >= 4) {
        toast('最多选择 4 个风格标签')
        return
      }
      current.push(value)
    }
    this.setData({ styleTags: current })
  },
  onCustomStyleInput(e) {
    this.setData({ customStyleInput: e.detail.value })
  },
  addCustomStyle() {
    const val = String(this.data.customStyleInput || '').trim().slice(0, 12)
    if (!val) return
    const current = Array.isArray(this.data.styleTags) ? [...this.data.styleTags] : []
    if (current.includes(val)) {
      this.setData({ customStyleInput: '' })
      return
    }
    if (current.length >= 4) {
      toast('最多保留 4 个风格标签，可先点掉一个')
      return
    }
    current.push(val)
    this.setData({ styleTags: current, customStyleInput: '' })
  },
  toggleHot() {
    this.setData({ isHot: !this.data.isHot })
  },
  toggleAdvancedCrop() {
    this.setData({ showAdvancedCrop: !this.data.showAdvancedCrop })
  },
  async _runAiAnalysis(src, { force = false } = {}) {
    if (!src) return null
    this.setData({ aiAnalyzing: true })
    try {
      const ai = await analyzeCurtainImage(src)
      if (!ai) return null
      const cur = this.data
      const patch = {
        aiSummary: ai.aiSummary || '',
        dominantColor: ai.dominantColor || cur.dominantColor || '#e2d6ca'
      }
      const hadManualName = Boolean(String(cur.name || '').trim())
      if (force || !hadManualName) patch.name = ai.name
      if (force || (!this.overrides.kind && !hadManualName)) patch.kind = ai.kind
      if (force || (!this.overrides.room && !hadManualName)) patch.room = ai.room
      if (force || !cur.shadingRate) patch.shadingRate = ai.shadingRate
      if (force || !cur.materialTag) patch.materialTag = ai.materialTag
      if (force || !cur.priceLabel) patch.priceLabel = ai.priceLabel
      if (force || !Array.isArray(cur.styleTags) || !cur.styleTags.length) patch.styleTags = ai.styleTags
      if (force || !String(cur.description || '').trim()) patch.description = ai.description
      this.setData(patch)
      return ai
    } finally {
      this.setData({ aiAnalyzing: false })
    }
  },
  onReanalyzeImage() {
    if (!this.data.preview || this.data.mediaType !== 'image') {
      toast('请先选择商品照片')
      return
    }
    if (!isOwnerMode()) { this.setData({ missing: true }); toast('请先进入管理模式'); wx.reLaunch({ url: '/pages/catalog/index' }); return }
    this.overrides = {}
    this._runAiAnalysis(this.data.preview, { force: true })
  },
  onPicker(e) {
    const field = e.currentTarget.dataset.field
    if (!['kind', 'room', 'position'].includes(field)) return
    this.overrides[field] = true
    this.setData({ [field]: Number(e.detail.value) })
  },
  resetSuggestions() {
    if (!isOwnerMode()) { this.setData({ missing: true }); toast('请先进入管理模式'); wx.reLaunch({ url: '/pages/catalog/index' }); return }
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
          this._runAutoCrop(this.textureTemp)
        } else {
          this.temp = file.tempFilePath
          this.posterTemp = type === 'video' ? file.thumbTempFilePath : ''
          this.setData({ preview: this.temp, mediaType: type, posterPath: this.posterTemp || '' })
          if (type === 'image') {
            if (!this.data.fabricTexture) this._runAutoCrop(this.temp)
            if (!this.existing) this._runAiAnalysis(this.temp, { force: false })
          }
        }
      },
      fail: err => { if (!/cancel/i.test((err && err.errMsg) || '')) toast('无法选择素材，请检查权限') },
      complete: () => this.setData({ picking: false })
    })
  },
  _cropSource() {
    return this.data.fabricTexture || (this.data.mediaType === 'image' ? this.data.preview : '')
  },
  async _runAutoCrop(src) {
    const target = src || this._cropSource()
    if (!target) return
    this.setData({ cropDetecting: true })
    try {
      const detected = await autoDetectCropFromImage(target)
      const rect = normalizeCropRect(detected)
      this.setData({ fabricCrop: rect, cropPreset: 'auto', ...cropViewStyle(rect) })
    } finally {
      this.setData({ cropDetecting: false })
    }
  },
  onAutoCrop() {
    if (!this._cropSource()) { toast('请先选择商品照片或布料图'); return }
    this._runAutoCrop()
  },
  onCropPreset(e) {
    const key = e.currentTarget.dataset.key
    const preset = CROP_PRESETS.find(item => item.key === key)
    if (!preset) return
    if (key === 'auto') {
      this._runAutoCrop()
      return
    }
    const rect = normalizeCropRect(preset.rect)
    this.setData({ fabricCrop: rect, cropPreset: key, ...cropViewStyle(rect) })
  },
  onCropSlider(e) {
    const field = e.currentTarget.dataset.field
    const val = Number(e.detail.value)
    if (!['x', 'y', 'w', 'h'].includes(field) || !Number.isFinite(val)) return
    const next = normalizeCropRect({ ...this.data.fabricCrop, [field]: val / 100 })
    this.setData({ fabricCrop: next, cropPreset: 'custom', ...cropViewStyle(next) })
  },
  clearTexture() {
    if (this.data.picking || this.data.saving) return
    this.textureTemp = undefined
    this.setData({ fabricTexture: '' })
  },
  pickCasePhotos() {
    if (this.data.picking || this.data.saving) return
    const current = Array.isArray(this.data.casePhotos) ? [...this.data.casePhotos] : []
    const remain = MAX_CASE_PHOTOS - current.length
    if (remain <= 0) {
      toast(`最多添加 ${MAX_CASE_PHOTOS} 张客户安装实拍图`)
      return
    }
    if (!wx.chooseMedia) { toast('请更新微信后再选择照片'); return }
    this.setData({ picking: true })
    wx.chooseMedia({
      count: remain,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: res => {
        const files = Array.isArray(res && res.tempFiles) ? res.tempFiles : []
        const added = []
        for (const f of files) {
          if (!f || !f.tempFilePath) continue
          if (f.size > 20 * 1024 * 1024) continue
          added.push(f.tempFilePath)
        }
        if (!added.length) { toast('未取得可用照片'); return }
        if (!this.caseTemps) this.caseTemps = new Set()
        for (const p of added) this.caseTemps.add(p)
        this.setData({ casePhotos: normalizeCasePhotos([...current, ...added]) })
      },
      fail: err => { if (!/cancel/i.test((err && err.errMsg) || '')) toast('无法选择照片，请检查权限') },
      complete: () => this.setData({ picking: false })
    })
  },
  removeCasePhoto(e) {
    if (this.data.picking || this.data.saving) return
    const idx = Number(e.currentTarget.dataset.index)
    const current = Array.isArray(this.data.casePhotos) ? [...this.data.casePhotos] : []
    if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) return
    const [removed] = current.splice(idx, 1)
    if (this.caseTemps) this.caseTemps.delete(removed)
    this.setData({ casePhotos: current })
  },
  async save() {
    if (!isOwnerMode()) return toast('请重新解锁')
    let form = this.data
    if (form.missing || form.saving || form.picking || this.saved) return
    // 已选照片但老板未手动填名称时，自动按 AI 分析结论补齐全部信息实现一键上架
    if (!form.name.trim() && form.preview && form.mediaType === 'image') {
      await this._runAiAnalysis(form.preview, { force: false })
      form = this.data
    }
    if (!form.name.trim()) { toast('请填写窗帘名称'); return }
    if (!form.preview) { toast('请先选择照片或视频'); return }
    this.setData({ saving: true })
    const cloudReady = getCloudStatus().ready
    if (wx.showLoading) wx.showLoading({ title: cloudReady ? '正在同步到云端…' : '正在保存素材…', mask: true })
    let newPoster
    let newPath
    let newTexture
    const newCasePaths = []
    let product
    try {
      newPath = this.temp ? await persistMedia(this.temp) : undefined
      newTexture = this.textureTemp ? await persistMedia(this.textureTemp) : undefined
      if (this.posterTemp) {
        try { newPoster = await persistMedia(this.posterTemp) } catch (_) { /* Video remains playable without a poster. */ }
      }
      const rawCases = normalizeCasePhotos(form.casePhotos)
      const persistedCases = []
      for (const src of rawCases) {
        if (this.caseTemps && this.caseTemps.has(src)) {
          const savedCase = await persistMedia(src)
          newCasePaths.push(savedCase)
          persistedCases.push(savedCase)
        } else {
          persistedCases.push(src)
        }
      }
      let finalMediaPath = newPath || form.preview
      let finalTexturePath = newTexture || form.fabricTexture
      let finalPosterPath = this.temp ? (newPoster || '') : form.posterPath
      let finalCasePhotos = persistedCases
      let cloudSynced = false

      if (cloudReady) {
        const upMedia = await uploadMediaIfCloud(finalMediaPath, 'curtains/media')
        const upTexture = finalTexturePath ? await uploadMediaIfCloud(finalTexturePath, 'curtains/textures') : { path: '', uploaded: false }
        const upPoster = finalPosterPath ? await uploadMediaIfCloud(finalPosterPath, 'curtains/posters') : { path: '', uploaded: false }
        const uploadedCases = []
        for (const cp of finalCasePhotos) {
          const upCase = await uploadMediaIfCloud(cp, 'curtains/cases')
          uploadedCases.push(upCase.path)
        }
        finalMediaPath = upMedia.path
        finalTexturePath = upTexture.path
        finalPosterPath = upPoster.path
        finalCasePhotos = uploadedCases
      }

      product = upsert({ ...form, casePhotos: finalCasePhotos, cloudSynced }, this.existing, finalMediaPath, finalTexturePath, finalPosterPath, form.fabricCrop)

      if (cloudReady && [finalMediaPath, finalTexturePath, finalPosterPath, ...finalCasePhotos].filter(Boolean).every(path => path.startsWith('cloud://'))) {
        const syncRes = await saveProductToCloud(product)
        if (syncRes && syncRes.ok) {
          product = upsert({ ...form, casePhotos: finalCasePhotos, cloudSynced: true }, product, finalMediaPath, finalTexturePath, finalPosterPath, form.fabricCrop)
        }
      }
    } catch (_) {
      if (product) { this.setData({ saving: false }); return toast('本机已保存，请核对同步状态') }
      discardMedia(newPoster)
      discardMedia(newPath)
      discardMedia(newTexture)
      for (const p of newCasePaths) discardMedia(p)
      toast('保存失败，请检查本机存储空间')
      this.setData({ saving: false })
      return
    } finally {
      if (wx.hideLoading) wx.hideLoading()
    }
    const paths = p => [p.mediaPath, p.fabricTexture, p.posterPath, ...(Array.isArray(p.casePhotos) ? p.casePhotos : [])]
    if (this.existing) {
      const keep = new Set(paths(product))
      for (const path of new Set(paths(this.existing))) if (!keep.has(path)) discardMedia(path)
    }
    this.saved = true
    toast(product.cloudSynced ? '已同步到云端' : '仅保存到本机')
    const url = '/pages/detail/index?id=' + product.id
    if (this.existing) wx.navigateBack()
    else wx.redirectTo({ url, fail: () => wx.reLaunch({ url: '/pages/catalog/index' }) })
  }
})
