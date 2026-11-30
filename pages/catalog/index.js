const { products, categories, allRooms, roomFilters, selectProducts, groupProducts, withLocal } = require('../../data/catalog.js')
const { readProducts } = require('../../data/local.js')

Page({
  data: { categories, roomFilters, category: '全部', room: allRooms, query: '', items: products, groups: groupProducts(products), mode: 'gallery' },
  onShow() {
    this.update()
  },
  update(next = {}) {
    const { category, room, query } = { ...this.data, ...next }
    const items = selectProducts(category, query, withLocal(readProducts()), room)
    this.setData({ category, room, query, items, groups: groupProducts(items) })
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
  onRoom(event) {
    this.update({ room: event.currentTarget.dataset.room })
  },
  clearFilters() {
    this.update({ category: '全部', room: allRooms, query: '' })
  }
})
