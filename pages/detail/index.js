const { getProduct, describeProduct, withLocal } = require('../../data/catalog.js')
const { readProducts, getScheme, saveScheme, removeProduct, persistMedia, getRoomCoverOverride, saveRoomCoverOverride } = require('../../data/local.js')
const {
  rooms, WINDOW_SCENE_GROUPS, windowScenes, CUSTOM_WINDOW_PRESETS, normalizeWindowRect,
  lightingModes, defaultWindowSceneForRoom, defaultWindowSceneForProduct,
  mountStyles, spliceModes, spliceColors, parseShadingRate, isRollerMode,
  palette, patterns, layouts, layerModes, sheerTones, sheerStyles, combinations,
  normalizeScheme, sceneFor, pairSceneFor
} = require('../../data/curtains.js')
const { angles, photoSource } = require('../../data/photo-preview.js')
const { normalizeCropRect } = require('../../data/fabric-crop.js')
const { ENHANCE_PRESETS, getEnhancePreset, exportEnhancedImage } = require('../../data/image-enhance.js')
const { PERSONAL_RECORD_MODE, getShopProfile, isOwnerMode, buildServiceConsultText, buildContactCardProps } = require('../../data/store.js')
const { deleteProductFromCloud } = require('../../data/cloud.js')
const { buildPosterModel, drawSelectionPoster, buildShareAppMessage } = require('../../data/poster.js')
const { isWishlisted, toggleWishlist, readWishlistIds } = require('../../data/wishlist.js')
const {
  WIDTH_PRESETS, HEIGHT_PRESETS, WINDOW_COUNT_PRESETS, ESTIMATE_MODES,
  PLEAT_OPTIONS, HARDWARE_OPTIONS, estimateCurtainBudget
} = require('../../data/estimator.js')
const { getAuthRole } = require('../../components/service-bridge.js')

const CUSTOM_WINDOW_INDEX = windowScenes.findIndex(item => item.isCustomPhoto)
const PRACTICAL_SCENES = windowScenes.map((item, idx) => ({ ...item, sceneIndex: idx })).filter(item => item.sceneGroup !== 'business')
const BUSINESS_SCENES = windowScenes.map((item, idx) => ({ ...item, sceneIndex: idx })).filter(item => item.sceneGroup === 'business')

function scenesForGroup(group) {
  return group === 'business' ? BUSINESS_SCENES : PRACTICAL_SCENES
}

function listSheerProducts(allProducts = []) {
  return (Array.isArray(allProducts) ? allProducts : [])
    .filter(p => p && p.category === '纱帘')
    .map(p => ({
      id: p.id,
      name: p.name,
      texture: photoSource(p) || p.fabricTexture || p.roomCover || p.image || ''
    }))
    .filter(p => p.texture)
}

function customRectSliders(rect) {
  const r = normalizeWindowRect(rect)
  return {
    customWindowRect: r,
    cwX: Math.round(r.x * 100),
    cwY: Math.round(r.y * 100),
    cwW: Math.round(r.w * 100),
    cwH: Math.round(r.h * 100)
  }
}

const schemeKey = s => JSON.stringify(normalizeScheme(s))
const openingStatus = (opening, dirty) => ({ openingText: opening, dirty })
const toast = title => wx.showToast && wx.showToast({ title, icon: 'none' })

function resolveRoomCover(product) {
  if (!product) return ''
  return product.roomCover || product.image || product.posterPath || ''
}

function buildPreviewNote({ previewView, enhancingCover, textureError, scene, scheme } = {}) {
  if (previewView === 'room') {
    return enhancingCover
      ? '正在本地优化实景主图质感…'
      : '实景主图本地一键美化 · 切到「交互试搭」可实时拉合与换色搭配'
  }
  if (textureError) return '照片加载失败，已换回示意材质。'
  const sc = scene || {}
  const sm = scheme || {}
  const winLabel = (windowScenes[sm.windowScene] && windowScenes[sm.windowScene].label) || (windowScenes[0] && windowScenes[0].label) || ''
  const lightLabel = (lightingModes[sm.lighting] && lightingModes[sm.lighting].label) || (lightingModes[0] && lightingModes[0].label) || ''
  if (sc.photoActive) {
    const toneLabel = (palette[sm.tone] && palette[sm.tone].label) || ''
    return winLabel + ' · ' + lightLabel + (sc.isOriginalTone ? ' · 原布本色保留' : (' · 保纹真换色：' + toneLabel))
  }
  return winLabel + ' · ' + lightLabel + ' · 效果示意，颜色和透光以实物为准。'
}

function isAlbumPermissionDenied(err) {
  const msg = String((err && (err.errMsg || err.message)) || '').toLowerCase()
  return /auth deny|authorize|permission|denied/.test(msg)
}

Page({
  data: {
    loading: false,
    authRole: 'customer',
    product: null, mediaError: false, tab: 'tryon', previewView: 'tryon',
    roomCoverUrl: '', roomCoverRawUrl: '', roomCoverSource: 'room', roomCoverError: false,
    enhancePresets: ENHANCE_PRESETS,
    enhancePreset: 'original',
    enhancingCover: false,
    roomCoverDirty: false,
    ownerMode: false,
    personalMode: PERSONAL_RECORD_MODE,
    shopProfile: getShopProfile(),
    posterGenerating: false,
    posterVisible: false,
    posterImagePath: '',
    posterSaving: false,
    sharePosterVisible: false,
    sharePosterPreview: '',
    latestQuote: null,
    bookingModalVisible: false,
    bookingQuoteSummary: '',
    bookingBudgetRange: '',
    showBack: false, forceFallback: false, activePreset: -1, ...openingStatus(36, false),
    textureError: false, photoAngle: 1,
    rooms, windowScenes, windowSceneGroups: WINDOW_SCENE_GROUPS,
    windowSceneGroup: 'practical',
    groupWindowScenes: PRACTICAL_SCENES,
    practicalWindowScenes: PRACTICAL_SCENES,
    businessWindowScenes: BUSINESS_SCENES,
    lightingModes, mountStyles, spliceModes, spliceColors,
    sheerProducts: [],
    palette, patterns, layouts, layerModes, sheerTones, sheerStyles, combinations,
    customBgImage: '',
    customWindowPresets: CUSTOM_WINDOW_PRESETS,
    customWindowPreset: 'floor',
    showCustomTune: false,
    ...customRectSliders(CUSTOM_WINDOW_PRESETS[0].rect),
    wishlisted: false,
    wishlistCount: 0,
    estimateModes: ESTIMATE_MODES,
    estMode: 'practical',
    widthPresets: WIDTH_PRESETS,
    heightPresets: HEIGHT_PRESETS,
    windowCountPresets: WINDOW_COUNT_PRESETS,
    pleatOptions: PLEAT_OPTIONS,
    hardwareOptions: HARDWARE_OPTIONS,
    estWidth: 3.0,
    estHeight: 2.8,
    estWindowCount: 2,
    estWidthSlider: 30,
    estPleat: 2.0,
    estIncludeSheer: true,
    estHardwareId: 'track',
    budget: estimateCurtainBudget({ width: 3.0, pleatRatio: 2.0, includeSheer: true, hardwareId: 'track' }),
    showServiceModal: false,
    showEstimator: false,
    isCurtainOpen: true,
    contactCard: buildContactCardProps(),
    consultSummary: '',
    previewNote: '实景主图本地一键美化 · 切到「交互试搭」可实时拉合与换色搭配',
    activeSpliceColor: 1,
    activeSpliceColorLabel: (spliceColors[1] && spliceColors[1].label) || '',
    scheme: normalizeScheme(), scene: pairSceneFor()
  },
  onLoad(options) {
    this.id = options && options.id
    this.setData({ showBack: typeof getCurrentPages !== 'function' || getCurrentPages().length <= 1 })
    if (typeof wx !== 'undefined' && wx && typeof wx.showShareMenu === 'function') {
      wx.showShareMenu({ withShareTicket: true, menus: ['shareAppMessage', 'shareTimeline'] })
    }
    if (this.id) {
      try {
        this._syncDetailOnEnter()
      } catch (err) {
        console.error('[detail] onLoad sync failed:', err)
      }
    }
  },
  onResize() {
    const canvas = this.selectComponent && this.selectComponent('#photo-tryon')
    if (canvas) canvas.invalidateSize()
  },
  onTab(e) {
    const tab = e.currentTarget.dataset.tab
    if (tab === 'tryon' || tab === 'product') this.setData({ tab })
  },
  toggleEstimator() {
    this.setData({ showEstimator: !this.data.showEstimator })
  },
  setCurtainState(e) {
    const target = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.state) || 'open')
    const opening = target === 'closed' ? 0 : 66
    const current = this.data.scheme || normalizeScheme()
    this.apply({ ...current, opening })
  },
  onPreviewView(e) {
    const view = e.currentTarget.dataset.view
    if (view !== 'room' && view !== 'tryon') return
    const previewNote = buildPreviewNote({
      previewView: view,
      enhancingCover: this.data.enhancingCover,
      textureError: this.data.textureError,
      scene: this.data.scene,
      scheme: this.data.scheme
    })
    this.setData({ previewView: view, previewNote }, () => {
      if (view === 'tryon') {
        const canvas = this.selectComponent && this.selectComponent('#photo-tryon')
        if (canvas) canvas.invalidateSize()
      }
    })
  },
  onRoomCoverError() {
    this.setData({ roomCoverError: true })
  },
  retryRoomCover() {
    if (!this.data.roomCoverUrl) return
    this.setData({ roomCoverError: false })
  },
  onAiJobApply(e) {
    const resultUrl = e && e.detail && e.detail.resultUrl
    if (!resultUrl) return
    this.setData({
      previewView: 'room',
      roomCoverUrl: resultUrl,
      roomCoverError: false,
      roomCoverDirty: true
    })
    toast('已应用云端实景图，点击保存可持久化')
  },
  _queryEnhanceCanvas() {
    return new Promise((resolve, reject) => {
      if (typeof wx === 'undefined' || !wx || typeof wx.createSelectorQuery !== 'function') {
        reject(new Error('SelectorQuery unavailable'))
        return
      }
      const query = wx.createSelectorQuery().in(this)
      query.select('#room-enhance-canvas').fields({ node: true, size: true }).exec(res => {
        const node = res && res[0] && res[0].node
        if (!node) {
          reject(new Error('Enhance canvas node not found'))
          return
        }
        resolve(node)
      })
    })
  },
  async selectEnhancePreset(e) {
    const presetId = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.preset) || 'original')
    const preset = getEnhancePreset(presetId)
    const rawUrl = this.data.roomCoverRawUrl || resolveRoomCover(this.data.product)
    if (!rawUrl) {
      toast('请先上传或选择实景主图')
      return
    }
    if (preset.id === 'original') {
      this.setData({
        enhancePreset: 'original',
        roomCoverUrl: rawUrl,
        roomCoverError: false,
        roomCoverDirty: this.data.roomCoverSource === 'uploaded'
      })
      return
    }
    if (this.data.enhancingCover) return
    this.setData({ enhancingCover: true, enhancePreset: preset.id })
    try {
      const canvas = await this._queryEnhanceCanvas()
      const ctx = canvas.getContext('2d')
      const res = await exportEnhancedImage({
        canvas,
        ctx,
        imagePath: rawUrl,
        presetId: preset.id,
        maxSize: 960,
        quality: 0.92
      })
      if (res && res.tempFilePath) {
        this.setData({
          roomCoverUrl: res.tempFilePath,
          roomCoverError: false,
          roomCoverDirty: true
        })
      }
    } catch (_) {
      toast(`已选「${preset.label}」效果（真机预览实时生效）`)
    } finally {
      this.setData({ enhancingCover: false })
    }
  },
  uploadRoomCover() {
    const onPicked = tempFilePath => {
      if (!tempFilePath) { toast('未选取实景主图'); return }
      this.setData({
        previewView: 'room',
        roomCoverRawUrl: tempFilePath,
        roomCoverUrl: tempFilePath,
        roomCoverSource: 'uploaded',
        roomCoverError: false,
        enhancePreset: 'original',
        roomCoverDirty: true
      })
      toast('已替换实景主图，可一键美化并保存应用')
    }
    if (wx.chooseMedia) {
      wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['album', 'camera'],
        sizeType: ['compressed'],
        success: res => {
          const file = res && res.tempFiles && res.tempFiles[0]
          onPicked(file && file.tempFilePath)
        },
        fail: err => {
          if (!/cancel/i.test((err && err.errMsg) || '')) toast('无法选择照片，请检查相册/相机权限')
        }
      })
      return
    }
    if (wx.chooseImage) {
      wx.chooseImage({
        count: 1,
        sourceType: ['album', 'camera'],
        sizeType: ['compressed'],
        success: res => {
          const path = res && res.tempFilePaths && res.tempFilePaths[0]
          onPicked(path)
        },
        fail: err => {
          if (!/cancel/i.test((err && err.errMsg) || '')) toast('无法选择照片，请检查相册/相机权限')
        }
      })
      return
    }
    toast('当前环境暂不支持选择本地照片')
  },
  async applyEnhancedRoomCover() {
    const product = this.data.product
    const currentUrl = this.data.roomCoverUrl
    if (!product || !product.id || !currentUrl) return
    let finalPath = currentUrl
    try {
      if (!currentUrl.startsWith('/assets/') && !currentUrl.startsWith('cloud://') && typeof wx !== 'undefined' && wx.getFileSystemManager && wx.env && wx.env.USER_DATA_PATH) {
        if (!currentUrl.startsWith(wx.env.USER_DATA_PATH)) {
          finalPath = await persistMedia(currentUrl)
        }
      }
      saveRoomCoverOverride(product.id, finalPath, this.data.enhancePreset)
      this.setData({
        roomCoverUrl: finalPath,
        roomCoverRawUrl: this.data.enhancePreset === 'original' ? finalPath : this.data.roomCoverRawUrl,
        roomCoverSource: this.data.enhancePreset !== 'original' ? 'enhanced' : 'uploaded',
        roomCoverDirty: false
      })
      toast('已保存应用为商品实景主图')
    } catch (_) {
      toast('保存实景主图失败，请稍后重试')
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
    try {
      this._syncDetailOnEnter()
    } catch (err) {
      console.error('[detail] onShow sync failed:', err)
      toast('商品详情加载异常，请返回重试')
    }
  },
  _syncDetailOnEnter() {
    const localList = readProducts()
    const allProducts = withLocal(localList)
    const product = getProduct(this.id, localList)
    const old = this.data.product
    let forceFallback = false
    try { forceFallback = wx.getStorageSync('curtain-tryon-force-fallback') === true } catch (_) {}
    if (!old || !product || old.mediaPath !== product.mediaPath) this.setData({ mediaError: false })
    const savedCover = product ? getRoomCoverOverride(product.id) : null
    const baseCoverUrl = resolveRoomCover(product)
    const roomCoverUrl = (savedCover && savedCover.path) || baseCoverUrl
    const wishIds = readWishlistIds()
    const described = product ? describeProduct(product) : null
    const isBusinessProduct = !!(described && (described.usageMode === 'business' || (described.usageMode === 'both' && /卷帘|百叶/.test(described.category || ''))))
    const shopProfile = getShopProfile()
    const authRole = getAuthRole()
    const nextPatch = {
      loading: false,
      authRole,
      forceFallback,
      ownerMode: authRole === 'merchant',
      shopProfile,
      product: described,
      sheerProducts: listSheerProducts(allProducts),
      wishlisted: !!(product && isWishlisted(product.id, wishIds)),
      wishlistCount: wishIds.length,
      contactCard: buildContactCardProps({ product: described, shopProfile, roomCoverUrl })
    }
    if (!old || !product || old.id !== product.id) {
      nextPatch.roomCoverUrl = roomCoverUrl
      nextPatch.roomCoverRawUrl = roomCoverUrl
      nextPatch.roomCoverSource = savedCover ? (savedCover.presetId && savedCover.presetId !== 'original' ? 'enhanced' : 'uploaded') : (product && product.roomCover ? 'room' : 'local')
      nextPatch.enhancePreset = (savedCover && savedCover.presetId) || 'original'
      nextPatch.roomCoverDirty = false
      nextPatch.roomCoverError = false
      nextPatch.previewView = roomCoverUrl ? 'room' : 'tryon'
      const defaultIncludeSheer = !(described && described.category === '纱帘')
      const defaultEstMode = isBusinessProduct ? 'business' : 'practical'
      nextPatch.estIncludeSheer = defaultIncludeSheer
      nextPatch.estMode = defaultEstMode
      nextPatch.budget = estimateCurtainBudget({
        product: described,
        estimateMode: defaultEstMode,
        width: this.data.estWidth,
        height: this.data.estHeight,
        windowCount: this.data.estWindowCount,
        pleatRatio: this.data.estPleat,
        includeSheer: defaultIncludeSheer,
        hardwareId: this.data.estHardwareId
      })
    } else if (roomCoverUrl && !this.data.roomCoverUrl) {
      nextPatch.roomCoverUrl = roomCoverUrl
      nextPatch.roomCoverRawUrl = roomCoverUrl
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
    const winIdx = defaultWindowSceneForProduct(product)
    const hasPhoto = !!photoSource(product)
    const base = {
      room: product.roomIndex,
      windowScene: winIdx,
      lighting: 0,
      tone: hasPhoto ? 0 : (Number.isInteger(product.tone) ? product.tone : 1),
      layout: product.layout
    }
    if (/卷帘|百叶/.test(String(product.category || ''))) {
      base.mountStyle = 2
    }
    return base
  },
  apply(value) {
    const scheme = normalizeScheme(value)
    const product = this.data.product
    const fabricTexture = this.data.textureError ? '' : photoSource(product)
    const fabricCrop = product && product.fabricCrop ? normalizeCropRect(product.fabricCrop) : null
    const scene = pairSceneFor(scheme)
    const rollerActive = isRollerMode({ category: product && product.category, mountStyle: scheme.mountStyle || 0 })
    const shadingRatio = parseShadingRate(product && product.shadingRate, product && product.category)
    const sheerItem = scheme.sheerProductId
      ? (this.data.sheerProducts || []).find(item => item.id === scheme.sheerProductId)
      : null
    const sheerProductTexture = sheerItem ? sheerItem.texture : ''
    const winObj = windowScenes[scheme.windowScene] || windowScenes[0]
    const winGroup = winObj && winObj.sceneGroup === 'business' ? 'business' : 'practical'
    const photoActive = !!(fabricTexture && scene.fabric)
    // 核心修复：点击任意色板颜色或推荐搭配（tone > 0）立即自动开启保纹真换色；选「原布本色」(tone === 0) 一键还原
    const tintStrength = photoActive && !scene.isOriginalTone ? 1 : 0
    const key = schemeKey(scheme)
    const activePreset = combinations.findIndex(preset => Object.keys(preset).every(field => field === 'label' || scheme[field] === preset[field]) && scheme.layerMode === 0)
    const activeSpliceColor = Number.isInteger(scheme.spliceColor) ? scheme.spliceColor : 1
    const activeSpliceColorLabel = (spliceColors[activeSpliceColor] && spliceColors[activeSpliceColor].label) || ''
    const nextScene = {
      ...scene,
      isRoller: rollerActive,
      shadingRatio,
      sheerProductTexture,
      sheerProductName: sheerItem ? sheerItem.name : '',
      fabricTexture: scene.fabric ? fabricTexture : '',
      fabricCrop,
      tintStrength,
      photoActive,
      viewAngle: photoActive ? angles[this.data.photoAngle] : 0
    }
    const previewNote = buildPreviewNote({
      previewView: this.data.previewView,
      enhancingCover: this.data.enhancingCover,
      textureError: this.data.textureError,
      scene: nextScene,
      scheme
    })
    this.setData({
      scheme,
      isCurtainOpen: Number(scheme.opening || 0) > 20,
      activePreset,
      activeSpliceColor,
      activeSpliceColorLabel,
      previewNote,
      windowSceneGroup: winGroup,
      groupWindowScenes: scenesForGroup(winGroup),
      ...openingStatus(scheme.opening, key !== this.savedKey),
      scene: nextScene
    })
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
  chooseWindowSceneGroup(e) {
    const group = e.currentTarget.dataset.group
    if (group !== 'practical' && group !== 'business') return
    const list = scenesForGroup(group)
    const current = windowScenes[this.data.scheme.windowScene]
    if (current && current.sceneGroup === group) {
      this.setData({ windowSceneGroup: group, groupWindowScenes: list })
      return
    }
    const first = list[0]
    if (first) {
      this.apply({ ...this.data.scheme, windowScene: first.sceneIndex, room: first.roomIndex })
    }
  },
  chooseSheerProduct(e) {
    const id = String((e.currentTarget.dataset && e.currentTarget.dataset.id) || '').trim()
    const next = { ...this.data.scheme }
    if (id) next.sheerProductId = id
    else delete next.sheerProductId
    this.apply(next)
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
    if (['lighting', 'tone', 'pattern', 'layout', 'layerMode', 'sheerTone', 'sheerStyle', 'mountStyle', 'spliceMode', 'spliceColor'].includes(field)) {
      this.apply({ ...this.data.scheme, [field]: idx })
    }
  },
  chooseCustomWindowPhoto() {
    const onPicked = tempFilePath => {
      if (!tempFilePath) { toast('未选取窗户照片'); return }
      const nextSceneIndex = CUSTOM_WINDOW_INDEX >= 0 ? CUSTOM_WINDOW_INDEX : this.data.scheme.windowScene
      this.setData({ customBgImage: tempFilePath, previewView: 'tryon' })
      if (this.data.scheme.windowScene !== nextSceneIndex) {
        this.apply({ ...this.data.scheme, windowScene: nextSceneIndex })
      }
      toast('已套用自家窗户底图，可微调窗洞位置')
    }
    if (wx.chooseMedia) {
      wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['album', 'camera'],
        sizeType: ['compressed'],
        success: res => {
          const file = res && res.tempFiles && res.tempFiles[0]
          onPicked(file && file.tempFilePath)
        },
        fail: err => {
          if (!/cancel/i.test((err && err.errMsg) || '')) toast('无法选择照片，请检查相册/相机权限')
        }
      })
      return
    }
    if (wx.chooseImage) {
      wx.chooseImage({
        count: 1,
        sourceType: ['album', 'camera'],
        sizeType: ['compressed'],
        success: res => {
          const path = res && res.tempFilePaths && res.tempFilePaths[0]
          onPicked(path)
        },
        fail: err => {
          if (!/cancel/i.test((err && err.errMsg) || '')) toast('无法选择照片，请检查相册/相机权限')
        }
      })
      return
    }
    toast('当前环境暂不支持选择本地照片')
  },
  clearCustomWindowPhoto() {
    this.setData({ customBgImage: '', showCustomTune: false })
    toast('已清除自家窗户照片')
  },
  chooseCustomWindowPreset(e) {
    const key = e.currentTarget.dataset.key
    const preset = CUSTOM_WINDOW_PRESETS.find(item => item.key === key)
    if (!preset) return
    this.setData({
      customWindowPreset: preset.key,
      ...customRectSliders(preset.rect)
    })
  },
  toggleCustomWindowTune() {
    this.setData({ showCustomTune: !this.data.showCustomTune })
  },
  onCustomWindowSlider(e) {
    const field = e.currentTarget.dataset.field
    const val = Number(e.detail.value)
    if (!['x', 'y', 'w', 'h'].includes(field) || !Number.isFinite(val)) return
    const next = normalizeWindowRect({ ...this.data.customWindowRect, [field]: val / 100 })
    this.setData({
      customWindowPreset: 'custom',
      ...customRectSliders(next)
    })
  },
  toggleWishlist() {
    const product = this.data.product
    if (!product || !product.id) return
    const res = toggleWishlist(product.id)
    this.setData({ wishlisted: res.saved, wishlistCount: res.count })
    toast(res.saved ? '已加入心愿单，可在首页同屏对比' : '已移出心愿单')
  },
  _recalcBudget(patch = {}) {
    const next = {
      estMode: patch.estMode !== undefined ? patch.estMode : this.data.estMode,
      estWidth: patch.estWidth !== undefined ? patch.estWidth : this.data.estWidth,
      estHeight: patch.estHeight !== undefined ? patch.estHeight : this.data.estHeight,
      estWindowCount: patch.estWindowCount !== undefined ? patch.estWindowCount : this.data.estWindowCount,
      estPleat: patch.estPleat !== undefined ? patch.estPleat : this.data.estPleat,
      estIncludeSheer: patch.estIncludeSheer !== undefined ? patch.estIncludeSheer : this.data.estIncludeSheer,
      estHardwareId: patch.estHardwareId !== undefined ? patch.estHardwareId : this.data.estHardwareId
    }
    const budget = estimateCurtainBudget({
      product: this.data.product,
      estimateMode: next.estMode,
      width: next.estWidth,
      height: next.estHeight,
      windowCount: next.estWindowCount,
      pleatRatio: next.estPleat,
      includeSheer: next.estIncludeSheer,
      hardwareId: next.estHardwareId
    })
    this.setData({
      ...next,
      estWidthSlider: Math.round(budget.width * 10),
      budget
    })
  },
  pickEstMode(e) {
    const mode = e.currentTarget.dataset.mode
    if (mode !== 'practical' && mode !== 'business') return
    this._recalcBudget({ estMode: mode })
  },
  pickEstHeight(e) {
    const height = Number(e.currentTarget.dataset.height)
    if (!Number.isFinite(height)) return
    this._recalcBudget({ estHeight: height })
  },
  pickEstWindowCount(e) {
    const count = Number(e.currentTarget.dataset.count)
    if (!Number.isFinite(count)) return
    this._recalcBudget({ estWindowCount: count })
  },
  pickEstWidth(e) {
    const width = Number(e.currentTarget.dataset.width)
    if (!Number.isFinite(width)) return
    this._recalcBudget({ estWidth: width })
  },
  onEstWidthSlider(e) {
    const val = Number(e.detail.value)
    if (!Number.isFinite(val)) return
    this._recalcBudget({ estWidth: Number((val / 10).toFixed(1)) })
  },
  pickEstPleat(e) {
    const val = Number(e.currentTarget.dataset.pleat)
    if (!Number.isFinite(val)) return
    this._recalcBudget({ estPleat: val })
  },
  toggleEstSheer() {
    this._recalcBudget({ estIncludeSheer: !this.data.estIncludeSheer })
  },
  pickEstHardware(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    this._recalcBudget({ estHardwareId: id })
  },
  _buildConsultSummary() {
    return buildServiceConsultText({
      product: this.data.product,
      scheme: this.data.scheme,
      scene: this.data.scene,
      budget: this.data.budget,
      shopProfile: this.data.shopProfile || getShopProfile(),
      palette,
      windowScenes,
      lightingModes,
      mountStyles,
      spliceModes,
      spliceColors,
      sheerTones
    })
  },
  openServiceModal() {
    const shopProfile = getShopProfile()
    this.setData({
      shopProfile,
      contactCard: buildContactCardProps({
        product: this.data.product,
        shopProfile,
        roomCoverUrl: this.data.roomCoverUrl
      }),
      consultSummary: this._buildConsultSummary(),
      showServiceModal: true
    })
  },
  closeServiceModal() {
    this.setData({ showServiceModal: false })
  },
  copyConsultList() {
    const text = this._buildConsultSummary()
    this.setData({ consultSummary: text })
    if (wx.setClipboardData) {
      wx.setClipboardData({
        data: text,
        success: () => toast('选款与预算清单已复制，可直接发给客服'),
        fail: () => toast('复制失败，请稍后重试')
      })
    } else {
      toast('已生成选款与预算清单')
    }
  },
  callShop() {
    const phone = this.data.shopProfile && this.data.shopProfile.phone
    if (!phone) { toast('暂未设置门店电话'); return }
    if (wx.makePhoneCall) {
      wx.makePhoneCall({ phoneNumber: phone, fail: () => {} })
    } else {
      toast(`门店电话：${phone}`)
    }
  },
  copyWechat() {
    const wechat = this.data.shopProfile && this.data.shopProfile.wechat
    if (!wechat) { toast('暂未设置客服微信号'); return }
    if (wx.setClipboardData) {
      wx.setClipboardData({
        data: wechat,
        success: () => toast('客服微信号已复制，可去微信添加咨询'),
        fail: () => toast('复制失败，请手动记录微信号')
      })
    } else {
      toast(`客服微信：${wechat}`)
    }
  },
  previewCasePhoto(e) {
    const url = e.currentTarget.dataset.url
    const urls = (this.data.product && Array.isArray(this.data.product.casePhotos)) ? this.data.product.casePhotos : []
    if (!urls.length || !wx.previewImage) return
    wx.previewImage({
      current: url || urls[0],
      urls,
      fail: () => toast('无法打开实拍大图')
    })
  },
  useCombination(e) {
    const preset = combinations[Number(e.currentTarget.dataset.index)]
    if (preset) this.apply({ ...this.data.scheme, ...preset, layerMode: 0 })
  },
  nextTone() {
    this.apply({ ...this.data.scheme, tone: (this.data.scheme.tone + 1) % palette.length })
  },
  onCanvasOpeningChanging(e) {
    const opening = Number(e && e.detail && e.detail.opening)
    if (!Number.isFinite(opening)) return
    this.setData({ openingText: opening })
  },
  onCanvasOpeningChange(e) {
    const opening = Number(e && e.detail && e.detail.opening)
    if (!Number.isFinite(opening)) return
    this.apply({ ...this.data.scheme, opening })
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
    wx.showModal({
      title: this.data.personalMode ? '删除这条记录？' : '删除商品？',
      content: this.data.personalMode ? '将从个人图鉴中移除该条记录及其素材。' : '将从门店展厅移除该商品及其素材。',
      success: result => {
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
  onQuoteChange(e) {
    const quote = e && e.detail && e.detail.quote
    if (!quote) return
    this.setData({ latestQuote: quote })
  },
  onQuoteBook(e) {
    const detail = (e && e.detail) || {}
    const quote = detail.quote || this.data.latestQuote
    this.setData({
      latestQuote: quote || this.data.latestQuote,
      bookingQuoteSummary: detail.summaryText || (quote && quote.summaryText) || '',
      bookingBudgetRange: detail.rangeLabel || (quote && quote.rangeLabel) || '',
      bookingModalVisible: true
    })
  },
  openBookingModal() {
    const quote = this.data.latestQuote
    this.setData({
      bookingQuoteSummary: (quote && quote.summaryText) || (this.data.budget && this.data.budget.summaryText) || '',
      bookingBudgetRange: (quote && quote.rangeLabel) || (this.data.budget && this.data.budget.rangeLabel) || '',
      bookingModalVisible: true
    })
  },
  closeBookingModal() {
    this.setData({ bookingModalVisible: false })
  },
  onBookingSubmitted() {},
  async openSharePoster() {
    const product = this.data.product
    if (!product) return
    let previewImage = this.data.roomCoverUrl || resolveRoomCover(product)
    if (this.data.previewView === 'tryon') {
      const tryonCanvas = this.selectComponent && this.selectComponent('#photo-tryon')
      if (tryonCanvas && typeof tryonCanvas.exportImage === 'function') {
        try {
          const exported = await tryonCanvas.exportImage()
          if (exported) previewImage = exported
        } catch (_) {}
      }
    }
    this.setData({
      sharePosterPreview: previewImage,
      sharePosterVisible: true
    })
  },
  closeSharePoster() {
    this.setData({ sharePosterVisible: false })
  },
  onShareAppMessage() {
    const product = this.data.product
    const win = windowScenes[this.data.scheme.windowScene]
    const light = lightingModes[this.data.scheme.lighting]
    const sceneSummary = win && light ? `${win.label}·${light.label}` : ''
    const msg = buildShareAppMessage({
      product,
      shopProfile: this.data.shopProfile || getShopProfile(),
      sceneSummary,
      personalMode: false
    })
    return {
      ...msg,
      imageUrl: this.data.roomCoverUrl || msg.imageUrl || (product && (product.roomCover || product.image)) || undefined
    }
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
