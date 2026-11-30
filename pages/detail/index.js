const { getProduct } = require('../../data/catalog.js')

Page({
  data: { product: null },
  goBack() {
    if (getCurrentPages().length > 1) {
      wx.navigateBack()
    } else {
      wx.reLaunch({ url: '/pages/catalog/index' })
    }
  },
  onLoad(options) {
    this.setData({ product: getProduct(options && options.id) })
  }
})
