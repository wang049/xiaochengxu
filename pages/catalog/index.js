const { kinds, sceneFor } = require('../../data/curtains.js')
const { products, categories, allRooms, roomFilters, selectProducts, groupProducts, withLocal } = require('../../data/catalog.js')
const { readProducts } = require('../../data/local.js')
const PAGE_SIZE = 8

Page({
  data: {
    categories, roomFilters, category: '全部', room: allRooms, query: '', showRooms: false,
    mode: 'gallery', totalCount: products.length, groups: [], galleryItems: products.slice(0, PAGE_SIZE)
  },
  onShow() {
    this.source = withLocal(readProducts())
    this.broken = new Map()
    this.update({}, this.visibleCount)
  },
  onHide() { clearTimeout(this.searchTimer) },
  onUnload() { this.onHide() },
  update(next = {}, visibleCount = PAGE_SIZE) {
    const { category, room, query, mode } = { ...this.data, ...next }
    this.items = selectProducts(category, query, this.source || products, room)
    this.visibleCount = Math.max(PAGE_SIZE, visibleCount)
    const groupRows = items => groupProducts(items).map(g => ({
      ...g, products: g.products.map(({ id, name }) => ({ id, name }))
    }))
    this.setData({ category, room, query, mode, totalCount: this.items.length,
      groups: mode === 'index' ? groupRows(this.items) : [],
      galleryItems: mode === 'gallery' ? this.gallery() : [] })
  },
  gallery() {
    return (this.items || []).slice(0, this.visibleCount).map(item => {
      const cover = item.roomCover || item.image || item.posterPath
      const visibleCover = this.broken && this.broken.get(item.id) === cover ? '' : cover
      const { id, name, category, room, color, description, mediaType, mediaPath, fabricTexture, roomCover } = item
      const scene = !visibleCover ? item.scene || sceneFor({ room: item.roomIndex, layout: category === kinds[2] ? 3 : 0 }) : undefined
      return {
        id, name, category, room, color, description, mediaType,
        isLocal: !!mediaPath, hasRoomCover: !!roomCover,
        hasTryon: !!(fabricTexture || (mediaType === 'image' && mediaPath)),
        cover: visibleCover, scene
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
  onCoverError(e) {
    const { id, src } = e.currentTarget.dataset
    if (!this.data.galleryItems.some(item => item.id === id && item.cover === src)) return
    this.broken.set(id, src)
    this.setData({ galleryItems: this.gallery() })
  },
  clearFilters() {
    clearTimeout(this.searchTimer)
    this.update({ category: '全部', room: allRooms, query: '' })
  }
})
