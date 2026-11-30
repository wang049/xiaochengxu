const { products, categories, selectProducts } = require('../../data/catalog.js')

Page({
  data: { categories, category: '全部', query: '', items: products },
  update(category, query) {
    this.setData({ category, query, items: selectProducts(category, query) })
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
