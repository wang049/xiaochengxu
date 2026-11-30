const { products, categories, selectProducts, groupProducts, withLocal } = require('../../data/catalog.js')
const { readProducts } = require('../../data/local.js')

Page({
  data: { categories, category: '全部', query: '', items: products, groups: groupProducts(products), mode: 'gallery' },
  onShow() {
    this.update(this.data.category, this.data.query)
  },
  update(category, query) {
    const items = selectProducts(category, query, withLocal(readProducts()))
    this.setData({ category, query, items, groups: groupProducts(items) })
  },
  onMode(event) {
    const { mode } = event.currentTarget.dataset
    if (mode === 'gallery' || mode === 'index') this.setData({ mode })
  },
  onSearch(event) {
    this.update(this.data.category, event.detail.value)
  },
  onCategory(event) {
    this.update(event.currentTarget.dataset.category, this.data.query)
  },
  clearFilters() {
    this.update('全部', '')
  }
})
