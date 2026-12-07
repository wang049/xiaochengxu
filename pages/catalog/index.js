const { kinds, sceneFor } = require('../../data/curtains.js')
const {
  products,
  categories,
  allRooms,
  roomFilters,
  allShading,
  allStyles,
  shadingFilters,
  styleFilters,
  normalizeSellingTags,
  selectProducts,
  groupProducts,
  withLocal
} = require('../../data/catalog.js')
const { readProducts } = require('../../data/local.js')
const {
  getShopProfile,
  isOwnerMode,
  unlockOwnerMode,
  lockOwnerMode
} = require('../../data/store.js')
const {
  getCloudStatus,
  syncProductsFromCloud,
  syncShopProfileFromCloud,
  saveShopProfileToCloud
} = require('../../data/cloud.js')
const { buildCatalogShareMessage } = require('../../data/poster.js')

const PAGE_SIZE = 8
const toast = title => wx.showToast && wx.showToast({ title, icon: 'none' })

Page({
  data: {
    categories,
    roomFilters,
    shadingFilters,
    styleFilters,
    category: '全部',
    room: allRooms,
    shading: allShading,
    style: allStyles,
    query: '',
    showRooms: false,
    mode: 'gallery',
    totalCount: products.length,
    groups: [],
    galleryItems: products.slice(0, PAGE_SIZE),
    shopProfile: getShopProfile(),
    ownerMode: false,
    cloudMode: 'local',
    showPinModal: false,
    pinInput: '',
    showShopEditor: false,
    shopDraft: getShopProfile(),
    savingShop: false
  },
  onShow() {
    this.source = withLocal(readProducts())
    this.broken = new Map()
    const cloudStatus = getCloudStatus()
    this.setData({
      shopProfile: getShopProfile(),
      ownerMode: isOwnerMode(),
      cloudMode: cloudStatus.ready ? 'cloud' : 'local'
    })
    this.update({}, this.visibleCount)
    if (cloudStatus.ready) {
      this.refreshFromCloud()
    }
  },
  async refreshFromCloud() {
    try {
      const [shopRes, prodRes] = await Promise.all([
        syncShopProfileFromCloud(),
        syncProductsFromCloud()
      ])
      if (shopRes && shopRes.profile) {
        this.setData({ shopProfile: shopRes.profile })
      }
      if (prodRes && prodRes.ok) {
        this.source = withLocal(prodRes.items)
        this.update({}, this.visibleCount)
      }
    } catch (_) {}
  },
  onHide() { clearTimeout(this.searchTimer) },
  onUnload() { this.onHide() },
  update(next = {}, visibleCount = PAGE_SIZE) {
    const { category, room, shading, style, query, mode } = { ...this.data, ...next }
    this.items = selectProducts(category, query, this.source || products, room, { shading, style })
    this.visibleCount = Math.max(PAGE_SIZE, visibleCount)
    const groupRows = items => groupProducts(items).map(g => ({
      ...g,
      products: g.products.map(({ id, name, priceLabel, shadingRate }) => ({ id, name, priceLabel, shadingRate }))
    }))
    this.setData({
      category,
      room,
      shading,
      style,
      query,
      mode,
      totalCount: this.items.length,
      groups: mode === 'index' ? groupRows(this.items) : [],
      galleryItems: mode === 'gallery' ? this.gallery() : []
    })
  },
  gallery() {
    return (this.items || []).slice(0, this.visibleCount).map(item => {
      const cover = item.roomCover || item.image || item.posterPath
      const visibleCover = this.broken && this.broken.get(item.id) === cover ? '' : cover
      const tags = normalizeSellingTags(item)
      const { id, name, category, room, color, description, mediaType, mediaPath, fabricTexture, roomCover, cloudSynced } = item
      const scene = !visibleCover ? item.scene || sceneFor({ room: item.roomIndex, layout: category === kinds[2] ? 3 : 0 }) : undefined
      return {
        id, name, category, room, color, description, mediaType,
        shadingRate: tags.shadingRate,
        materialTag: tags.materialTag,
        priceLabel: tags.priceLabel,
        styleTags: tags.styleTags,
        isLocal: !!mediaPath,
        cloudSynced: !!cloudSynced,
        hasRoomCover: !!roomCover,
        hasTryon: !!(fabricTexture || (mediaType === 'image' && mediaPath)),
        cover: visibleCover,
        scene
      }
    })
  },
  onReachBottom() { this.showMore() },
  showMore() {
    if (this.data.mode !== 'gallery' || this.data.galleryItems.length >= this.data.totalCount) return
    this.visibleCount += PAGE_SIZE
    this.setData({ galleryItems: this.gallery() })
  },
  onMode(e) {
    const { mode } = e.currentTarget.dataset
    if (mode === 'gallery' || mode === 'index') this.update({ mode }, this.visibleCount)
  },
  onSearch(e) {
    const query = e.detail.value
    this.setData({ query })
    clearTimeout(this.searchTimer)
    this.searchTimer = setTimeout(() => this.update(), 150)
  },
  clearSearch() { clearTimeout(this.searchTimer); this.update({ query: '' }) },
  onCategory(e) { this.update({ category: e.currentTarget.dataset.category }) },
  toggleRooms() { this.setData({ showRooms: !this.data.showRooms }) },
  onRoom(e) { this.update({ room: e.currentTarget.dataset.room }) },
  onShading(e) { this.update({ shading: e.currentTarget.dataset.shading }) },
  onStyle(e) { this.update({ style: e.currentTarget.dataset.style }) },
  onCoverError(e) {
    const { id, src } = e.currentTarget.dataset
    if (!this.data.galleryItems.some(item => item.id === id && item.cover === src)) return
    this.broken.set(id, src)
    this.setData({ galleryItems: this.gallery() })
  },
  clearFilters() {
    clearTimeout(this.searchTimer)
    this.update({ category: '全部', room: allRooms, shading: allShading, style: allStyles, query: '' })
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
    if (!wechat) { toast('暂未设置门店微信号'); return }
    if (wx.setClipboardData) {
      wx.setClipboardData({
        data: wechat,
        success: () => toast('微信号已复制，可去微信添加咨询'),
        fail: () => toast('复制失败，请手动记录微信号')
      })
    } else {
      toast(`门店微信：${wechat}`)
    }
  },
  openOwnerEntry() {
    if (this.data.ownerMode) {
      this.openShopEditor()
      return
    }
    this.setData({ showPinModal: true, pinInput: '' })
  },
  closePinModal() {
    this.setData({ showPinModal: false, pinInput: '' })
  },
  noop() {},
  onPinInput(e) {
    this.setData({ pinInput: e.detail.value })
  },
  submitOwnerPin() {
    const res = unlockOwnerMode(this.data.pinInput)
    if (!res.ok) {
      toast(res.message)
      return
    }
    this.setData({ ownerMode: true, showPinModal: false, pinInput: '' })
    toast(res.message)
  },
  exitOwnerMode() {
    const res = lockOwnerMode()
    this.setData({ ownerMode: false, showShopEditor: false })
    toast(res.message)
  },
  openShopEditor() {
    if (!this.data.ownerMode) {
      this.openOwnerEntry()
      return
    }
    this.setData({ showShopEditor: true, shopDraft: { ...this.data.shopProfile } })
  },
  closeShopEditor() {
    this.setData({ showShopEditor: false })
  },
  onShopField(e) {
    const field = e.currentTarget.dataset.field
    if (!field) return
    this.setData({ [`shopDraft.${field}`]: e.detail.value })
  },
  async saveShopEditor() {
    if (this.data.savingShop) return
    this.setData({ savingShop: true })
    try {
      const res = await saveShopProfileToCloud(this.data.shopDraft)
      this.setData({
        shopProfile: res.profile,
        showShopEditor: false
      })
      toast(res.ok ? '门店名片已同步云端' : '门店名片已保存到本机')
    } catch (_) {
      toast('保存门店名片失败')
    } finally {
      this.setData({ savingShop: false })
    }
  },
  onShareAppMessage() {
    return buildCatalogShareMessage({
      shopProfile: this.data.shopProfile,
      totalCount: this.data.totalCount
    })
  },
  onShareTimeline() {
    const msg = buildCatalogShareMessage({
      shopProfile: this.data.shopProfile,
      totalCount: this.data.totalCount
    })
    return { title: msg.title }
  }
})
