const { initCloud, syncProductsFromCloud, syncShopProfileFromCloud } = require('./data/cloud.js')

App({
  globalData: {
    cloudStatus: {
      ready: false,
      mode: 'local',
      envId: '',
      reason: ''
    }
  },
  onLaunch() {
    const status = initCloud()
    this.globalData.cloudStatus = status
    if (status.ready) {
      Promise.resolve(syncShopProfileFromCloud()).catch(() => {})
      Promise.resolve(syncProductsFromCloud()).catch(() => {})
    }
  }
})
