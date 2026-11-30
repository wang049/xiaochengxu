const { products, categories, allRooms, roomFilters, selectProducts, groupProducts, withLocal } = require('../../data/catalog.js')
const { readProducts } = require('../../data/local.js')

const GALLERY_PAGE_SIZE = 8

Page({
  data: { categories, roomFilters, category: '全部', room: allRooms, query: '', items: products, groups: groupProducts(products), mode: 'gallery', showRooms: false, galleryItems: products.slice(0, GALLERY_PAGE_SIZE) },
  onShow() {
    this.update({}, this.data.galleryItems.length)
  },
  update(next = {}, visibleCount = GALLERY_PAGE_SIZE) {
    const { category, room, query } = { ...this.data, ...next }
    const items = selectProducts(category, query, withLocal(readProducts()), room)
    this.setData({ category, room, query, items, groups: groupProducts(items), galleryItems: items.slice(0, Math.max(GALLERY_PAGE_SIZE, visibleCount)) })
  },
  onReachBottom() {
    this.showMore()
  },
  showMore() {
    const { mode, items, galleryItems } = this.data
    if (mode !== 'gallery' || galleryItems.length >= items.length) return
    this.setData({ galleryItems: items.slice(0, galleryItems.length + GALLERY_PAGE_SIZE) })
  },
  onMode(event) {
    const { mode } = event.currentTarget.dataset
    if (mode === 'gallery' || mode === 'index') this.setData({ mode })
  },
  onSearch(event) {
    this.update({ query: event.detail.value })
  },
  onCategory(event) {
    this.update({ category: event.currentTarget.dataset.category })
  },
  toggleRooms() {
    this.setData({ showRooms: !this.data.showRooms })
  },
  onRoom(event) {
    this.update({ room: event.currentTarget.dataset.room })
  },
  clearFilters() {
    this.update({ category: '全部', room: allRooms, query: '' })
  }
})
