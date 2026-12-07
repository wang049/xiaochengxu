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
  USAGE_MODES,
  normalizeSellingTags,
  resolvePackages,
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
  saveShopProfileToCloud,
  syncAppointmentsFromCloud,
  updateAppointmentStatusInCloud,
  deleteAppointmentFromCloud
} = require('../../data/cloud.js')
const { buildCatalogShareMessage } = require('../../data/poster.js')
const {
  readWishlistIds,
  toggleWishlist,
  removeFromWishlist,
  buildCompareItems
} = require('../../data/wishlist.js')
const {
  readAppointments,
  updateAppointmentStatus,
  deleteAppointment
} = require('../../data/estimator.js')

const PAGE_SIZE = 8
const toast = title => wx.showToast && wx.showToast({ title, icon: 'none' })

Page({
  data: {
    categories,
    roomFilters,
    shadingFilters,
    styleFilters,
    usageModes: USAGE_MODES,
    usageMode: 'all',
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
    savingShop: false,
    wishlistIds: [],
    wishlistCount: 0,
    showWishlistModal: false,
    compareItems: [],
    packages: resolvePackages(products),
    showPackageModal: false,
    activePackage: null,
    appointments: [],
    appointmentCount: 0,
    showAppointmentsModal: false
  },
  onShow() {
    this.source = withLocal(readProducts())
    this.broken = new Map()
    const cloudStatus = getCloudStatus()
    const wishlistIds = readWishlistIds()
    const appointments = readAppointments()
    this.setData({
      shopProfile: getShopProfile(),
      ownerMode: isOwnerMode(),
      cloudMode: cloudStatus.ready ? 'cloud' : 'local',
      wishlistIds,
      wishlistCount: wishlistIds.length,
      compareItems: buildCompareItems(wishlistIds, this.source),
      packages: resolvePackages(this.source, this.data.usageMode),
      appointments,
      appointmentCount: appointments.length
    })
    this.update({}, this.visibleCount)
    if (cloudStatus.ready) {
      this.refreshFromCloud()
    }
  },
  async refreshFromCloud() {
    try {
      const [shopRes, prodRes, aptRes] = await Promise.all([
        syncShopProfileFromCloud(),
        syncProductsFromCloud(),
        syncAppointmentsFromCloud()
      ])
      if (shopRes && shopRes.profile) {
        this.setData({ shopProfile: shopRes.profile })
      }
      if (prodRes && prodRes.ok) {
        this.source = withLocal(prodRes.items)
        this.setData({
          packages: resolvePackages(this.source, this.data.usageMode),
          compareItems: buildCompareItems(this.data.wishlistIds, this.source)
        })
        this.update({}, this.visibleCount)
      }
      if (aptRes && aptRes.ok) {
        this.setData({
          appointments: aptRes.items,
          appointmentCount: aptRes.items.length
        })
      }
    } catch (_) {}
  },
  onHide() { clearTimeout(this.searchTimer) },
  onUnload() { this.onHide() },
  update(next = {}, visibleCount = PAGE_SIZE) {
    const { category, room, shading, style, usageMode, query, mode } = { ...this.data, ...next }
    this.items = selectProducts(category, query, this.source || products, room, { shading, style, usageMode })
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
      usageMode,
      query,
      mode,
      packages: resolvePackages(this.source || products, usageMode),
      totalCount: this.items.length,
      groups: mode === 'index' ? groupRows(this.items) : [],
      galleryItems: mode === 'gallery' ? this.gallery() : []
    })
  },
  gallery() {
    const wishSet = new Set(Array.isArray(this.data.wishlistIds) ? this.data.wishlistIds : [])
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
        wishlisted: wishSet.has(id),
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
  onUsageMode(e) {
    const mode = e.currentTarget.dataset.mode
    if (!['all', 'practical', 'business'].includes(mode)) return
    this.update({ usageMode: mode })
  },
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
    this.update({ usageMode: 'all', category: '全部', room: allRooms, shading: allShading, style: allStyles, query: '' })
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
    this.setData({ ownerMode: false, showShopEditor: false, showAppointmentsModal: false })
    toast(res.message)
  },
  toggleWishlistItem(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    const res = toggleWishlist(id)
    const compareItems = buildCompareItems(res.ids, this.source || products)
    this.setData({
      wishlistIds: res.ids,
      wishlistCount: res.count,
      compareItems
    })
    this.setData({ galleryItems: this.gallery() })
    toast(res.saved ? '已加入心愿单' : '已移出心愿单')
  },
  openWishlistModal() {
    const ids = readWishlistIds()
    this.setData({
      wishlistIds: ids,
      wishlistCount: ids.length,
      compareItems: buildCompareItems(ids, this.source || products),
      showWishlistModal: true
    })
  },
  closeWishlistModal() {
    this.setData({ showWishlistModal: false })
  },
  removeCompareItem(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    const res = removeFromWishlist(id)
    this.setData({
      wishlistIds: res.ids,
      wishlistCount: res.count,
      compareItems: buildCompareItems(res.ids, this.source || products)
    })
    this.setData({ galleryItems: this.gallery() })
  },
  openPackageModal(e) {
    const id = e.currentTarget.dataset.id
    const pkg = (this.data.packages || []).find(item => item.id === id)
    if (!pkg) return
    this.setData({ activePackage: pkg, showPackageModal: true })
  },
  closePackageModal() {
    this.setData({ showPackageModal: false })
  },
  jumpToProduct(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    this.setData({ showWishlistModal: false, showPackageModal: false })
    if (wx.navigateTo) {
      wx.navigateTo({ url: `/pages/detail/index?id=${encodeURIComponent(id)}` })
    }
  },
  openAppointmentsModal() {
    if (!this.data.ownerMode) {
      this.openOwnerEntry()
      return
    }
    const appointments = readAppointments()
    this.setData({
      appointments,
      appointmentCount: appointments.length,
      showAppointmentsModal: true
    })
  },
  closeAppointmentsModal() {
    this.setData({ showAppointmentsModal: false })
  },
  toggleAppointmentDone(e) {
    const { id, status } = e.currentTarget.dataset
    if (!id) return
    const nextStatus = status === 'contacted' ? 'pending' : 'contacted'
    const res = updateAppointmentStatus(id, nextStatus)
    this.setData({ appointments: res.list, appointmentCount: res.list.length })
    Promise.resolve(updateAppointmentStatusInCloud(id, nextStatus)).catch(() => {})
    toast(nextStatus === 'contacted' ? '已标记为已联系' : '已恢复为待联系')
  },
  removeAppointmentItem(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    const res = deleteAppointment(id)
    this.setData({ appointments: res.list, appointmentCount: res.list.length })
    Promise.resolve(deleteAppointmentFromCloud(id)).catch(() => {})
    toast('已删除预约线索')
  },
  copyAppointmentContact(e) {
    const contact = e.currentTarget.dataset.contact
    if (!contact) return
    if (wx.setClipboardData) {
      wx.setClipboardData({
        data: contact,
        success: () => toast('联系方式已复制'),
        fail: () => toast(`联系方式：${contact}`)
      })
    } else {
      toast(`联系方式：${contact}`)
    }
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
