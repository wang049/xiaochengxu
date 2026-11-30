const { getProduct } = require('../../data/catalog.js')

Page({
  data: { product: null },
  onLoad(options) {
    this.setData({ product: getProduct(options && options.id) })
  }
})
