const { kinds, sceneFor } = require('../../data/curtains.js')
const {
  products,
  categories,
  HOT_CATEGORY,
  CATEGORY_SHOWCASE,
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
const { readProducts, readRoomCoverOverrides } = require('../../data/local.js')
const {
  PERSONAL_RECORD_MODE,
  getShopProfile,
  isOwnerMode,
  unlockOwnerMode,
  lockOwnerMode,
  buildServiceConsultText,
  buildContactCardProps
} = require('../../data/store.js')
const {
  getCloudStatus,
  syncProductsFromCloud,
  syncShopProfileFromCloud,
  saveShopProfileToCloud
} = require('../../data/cloud.js')
const { buildCatalogShareMessage } = require('../../data/poster.js')
const {
  readWishlistIds,
  toggleWishlist,
  removeFromWishlist,
  buildCompareItems
} = require('../../data/wishlist.js')
const {
  getAppServices,
  getAuthRole,
  loginMerchant,
  logoutMerchant,
  loadProductsFromBridge,
  loadStoreFromBridge,
  saveStoreViaBridge
} = require('../../components/service-bridge.js')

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
    showHomeShowcase: true,
    hotItems: products.filter(p => p.isHot),
    categoryTiles: CATEGORY_SHOWCASE.map(tile => ({
      ...tile,
      count: products.filter(p => p.category === tile.category).length
    })),
    shopProfile: getShopProfile(),
    personalMode: PERSONAL_RECORD_MODE,
    authRole: 'customer',
    ownerMode: false,
    loading: false,
    networkError: false,
    networkErrorMsg: '',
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
    showServiceModal: false,
    bookingModalVisible: false,
    contactCard: buildContactCardProps(),
    consultSummary: ''
  },
  onLoad() {
    if (typeof wx !== 'undefined' && wx && typeof wx.showShareMenu === 'function') {
      wx.showShareMenu({ withShareTicket: true, menus: ['shareAppMessage', 'shareTimeline'] })
    }
  },
  onShow() {
    this.source = withLocal(readProducts())
    this.coverOverrides = readRoomCoverOverrides()
    this.broken = new Map()
    const cloudStatus = getCloudStatus()
    const wishlistIds = readWishlistIds()
    const shopProfile = getShopProfile()
    const authRole = getAuthRole()
    this.setData({
      shopProfile,
      authRole,
      ownerMode: authRole === 'merchant',
      cloudMode: cloudStatus.ready ? 'cloud' : 'local',
      wishlistIds,
      wishlistCount: wishlistIds.length,
      compareItems: buildCompareItems(wishlistIds, this.source),
      packages: resolvePackages(this.source, this.data.usageMode),
      contactCard: buildContactCardProps({ shopProfile })
    })
    this.update({}, this.visibleCount)
    const services = getAppServices()
    if (cloudStatus.ready || (services && services.ProductRepo)) {
      this.refreshFromCloud()
    }
  },
  async refreshFromCloud() {
    this.setData({ loading: true, networkError: false, networkErrorMsg: '' })
    try {
      const services = getAppServices()
      if (services && services.ProductRepo) {
        const [storeRes, prodRes] = await Promise.all([
          loadStoreFromBridge(),
          loadProductsFromBridge()
        ])
        if (storeRes && storeRes.profile) {
          this.setData({
            shopProfile: storeRes.profile,
            contactCard: buildContactCardProps({ shopProfile: storeRes.profile })
          })
        }
        if (prodRes && prodRes.items) {
          this.source = prodRes.items
          this.setData({
            packages: resolvePackages(this.source, this.data.usageMode),
            compareItems: buildCompareItems(this.data.wishlistIds, this.source),
            networkError: !!prodRes.networkError,
            networkErrorMsg: prodRes.message || ''
          })
          this.update({}, this.visibleCount)
        }
        return
      }
      const [shopRes, prodRes] = await Promise.all([
        syncShopProfileFromCloud(),
        syncProductsFromCloud()
      ])
      if (shopRes && shopRes.profile) {
        this.setData({
          shopProfile: shopRes.profile,
          contactCard: buildContactCardProps({ shopProfile: shopRes.profile })
        })
      }
      if (prodRes && prodRes.ok) {
        this.source = withLocal(prodRes.items)
        this.setData({
          packages: resolvePackages(this.source, this.data.usageMode),
          compareItems: buildCompareItems(this.data.wishlistIds, this.source)
        })
        this.update({}, this.visibleCount)
      }
    } catch (err) {
      this.setData({
        networkError: true,
        networkErrorMsg: (err && err.message) || '网络同步异常，已展示本地缓存'
      })
    } finally {
      this.setData({ loading: false })
    }
  },
  retryLoadCatalog() {
    return this.refreshFromCloud()
  },
  onHide() { clearTimeout(this.searchTimer) },
  onUnload() { this.onHide() },
  update(next = {}, visibleCount = PAGE_SIZE) {
    const { category, room, shading, style, usageMode, query, mode } = { ...this.data, ...next }
    const allSource = this.source || products
    this.items = selectProducts(category, query, allSource, room, { shading, style, usageMode })
    this.visibleCount = Math.max(PAGE_SIZE, visibleCount)
    const showHomeShowcase = mode === 'gallery' && category === '全部' && !String(query || '').trim() &&
      room === allRooms && shading === allShading && style === allStyles && usageMode === 'all'
    const overrides = this.coverOverrides || {}
    const hotItems = showHomeShowcase
      ? allSource.filter(p => p.isHot).map(item => ({
          id: item.id,
          name: item.name,
          category: item.category,
          priceLabel: item.priceLabel || '到店定制',
          shadingRate: item.shadingRate || '',
          materialTag: item.materialTag || '',
          cover: (overrides[item.id] && overrides[item.id].path) || item.roomCover || item.image || ''
        }))
      : []
    const categoryTiles = CATEGORY_SHOWCASE.map(tile => ({
      ...tile,
      count: allSource.filter(p => p.category === tile.category).length
    }))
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
      showHomeShowcase,
      hotItems,
      categoryTiles,
      packages: resolvePackages(allSource, usageMode),
      totalCount: this.items.length,
      groups: mode === 'index' ? groupRows(this.items) : [],
      galleryItems: mode === 'gallery' ? this.gallery() : []
    })
  },
  gallery() {
    const wishSet = new Set(Array.isArray(this.data.wishlistIds) ? this.data.wishlistIds : [])
    const overrides = this.coverOverrides || {}
    return (this.items || []).slice(0, this.visibleCount).map(item => {
      const overrideCover = overrides[item.id] && overrides[item.id].path
      const cover = overrideCover || item.roomCover || item.image || item.posterPath
      const coverBroken = !!(this.broken && this.broken.get(item.id) === cover)
      const visibleCover = coverBroken ? '' : cover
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
        isHot: !!item.isHot,
        cloudSynced: !!cloudSynced,
        hasRoomCover: !!roomCover,
        hasTryon: !!(fabricTexture || (mediaType === 'image' && mediaPath)),
        cover: visibleCover,
        coverBroken,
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
  copyAddress() {
    const address = this.data.shopProfile && this.data.shopProfile.address
    if (!address) { toast('暂未设置门店地址'); return }
    if (wx.setClipboardData) {
      wx.setClipboardData({
        data: address,
        success: () => toast('门店地址已复制，可粘贴到地图导航')
      })
    } else {
      toast('门店地址：' + address)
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
  onBrandTap() {
    if (this.data.ownerMode) return
    const now = Date.now()
    if (!this._brandTapAt || now - this._brandTapAt > 1800) {
      this._brandTapCount = 1
    } else {
      this._brandTapCount = (this._brandTapCount || 0) + 1
    }
    this._brandTapAt = now
    if (this._brandTapCount >= 5) {
      this._brandTapCount = 0
      this._brandTapAt = 0
      this.openOwnerEntry()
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
    const services = getAppServices()
    if (services && services.AuthService && typeof services.AuthService.login === 'function') {
      return loginMerchant(this.data.pinInput).then(res => {
        if (!res.ok) {
          toast(res.message)
          return res
        }
        this.setData({ authRole: 'merchant', ownerMode: true, showPinModal: false, pinInput: '' })
        toast(res.message)
        return res
      })
    }
    const res = unlockOwnerMode(this.data.pinInput)
    if (!res.ok) {
      toast(res.message)
      return
    }
    this.setData({ authRole: 'merchant', ownerMode: true, showPinModal: false, pinInput: '' })
    toast(res.message)
  },
  exitOwnerMode() {
    const services = getAppServices()
    if (services && services.AuthService && typeof services.AuthService.logout === 'function') {
      return logoutMerchant().then(res => {
        this.setData({ authRole: 'customer', ownerMode: false, showShopEditor: false })
        toast(res.message)
        return res
      })
    }
    const res = lockOwnerMode()
    this.setData({ authRole: 'customer', ownerMode: false, showShopEditor: false })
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
  openServiceModal() {
    const shopProfile = getShopProfile()
    this.setData({
      shopProfile,
      contactCard: buildContactCardProps({ shopProfile }),
      consultSummary: buildServiceConsultText({ shopProfile }),
      showServiceModal: true
    })
  },
  closeServiceModal() {
    this.setData({ showServiceModal: false })
  },
  copyConsultInfo() {
    const text = buildServiceConsultText({ shopProfile: this.data.shopProfile || getShopProfile() })
    this.setData({ consultSummary: text })
    if (wx.setClipboardData) {
      wx.setClipboardData({
        data: text,
        success: () => toast('咨询信息已复制，可直接发给客服'),
        fail: () => toast('复制失败，请稍后重试')
      })
    } else {
      toast('已生成门店咨询信息')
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
      const res = await saveStoreViaBridge(this.data.shopDraft)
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
  openBookingModal() {
    this.setData({ bookingModalVisible: true })
  },
  closeBookingModal() {
    this.setData({ bookingModalVisible: false })
  },
  onBookingSubmitted() {},
  onShareAppMessage() {
    const msg = buildCatalogShareMessage({
      shopProfile: this.data.shopProfile,
      totalCount: this.data.totalCount
    })
    const firstItem = (this.data.hotItems && this.data.hotItems[0]) || (this.data.galleryItems && this.data.galleryItems[0])
    const imageUrl = (firstItem && firstItem.cover) || undefined
    return {
      ...msg,
      ...(imageUrl ? { imageUrl } : {})
    }
  },
  onShareTimeline() {
    const msg = this.onShareAppMessage()
    return {
      title: msg.title,
      query: 'from=timeline',
      ...(msg.imageUrl ? { imageUrl: msg.imageUrl } : {})
    }
  }
})
