const { createServices } = require("./services/index.js")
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
    this.services = createServices({env: status.envId})
    if (status.ready) require("./data/cloud.js").bindServices(this.services)
    if (status.ready) {
      Promise.resolve(syncShopProfileFromCloud()).catch(() => console.warn("M1 startup sync failed"))
      Promise.resolve(syncProductsFromCloud()).catch(() => console.warn("M1 startup sync failed"))
    }
  }
})
