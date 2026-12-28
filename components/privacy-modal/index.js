const {
  hasLocalPrivacyConsent,
  saveLocalPrivacyConsent,
  getPrivacySceneCopy
} = require('./privacy-helper.js')

const toast = title => wx && wx.showToast && wx.showToast({ title, icon: 'none' })

Component({
  properties: {
    scene: {
      type: String,
      value: 'default'
    },
    autoListen: {
      type: Boolean,
      value: true
    }
  },
  data: {
    visible: false,
    title: getPrivacySceneCopy('default').title,
    purpose: getPrivacySceneCopy('default').purpose,
    retention: getPrivacySceneCopy('default').retention,
    contractName: '《小程序隐私保护指引》'
  },
  lifetimes: {
    attached() {
      this._pendingResolvers = []
      this._applyCopy(this.properties.scene)
      if (this.properties.autoListen && typeof wx !== 'undefined' && wx && typeof wx.onNeedPrivacyAuthorization === 'function') {
        wx.onNeedPrivacyAuthorization(resolve => {
          this._pendingResolvers.push(resolve)
          this.setData({ visible: true })
        })
      }
    },
    detached() {
      this._pendingResolvers = []
    }
  },
  observers: {
    scene(nextScene) {
      this._applyCopy(nextScene)
    }
  },
  methods: {
    noop() {},
    _applyCopy(scene) {
      const copy = getPrivacySceneCopy(scene)
      this.setData({
        title: copy.title,
        purpose: copy.purpose,
        retention: copy.retention
      })
    },
    open(scene) {
      if (scene) this._applyCopy(scene)
      this.setData({ visible: true })
    },
    ensureConsent(scene = 'default') {
      if (hasLocalPrivacyConsent()) {
        return Promise.resolve(true)
      }
      this._applyCopy(scene)
      this.setData({ visible: true })
      return new Promise(resolve => {
        this._manualResolve = resolve
      })
    },
    openContract() {
      if (typeof wx !== 'undefined' && wx && typeof wx.openPrivacyContract === 'function') {
        wx.openPrivacyContract({
          fail: () => toast('请在小程序设置中查看隐私保护指引')
        })
      } else {
        toast('已展示隐私用途、留存期限与删除渠道说明')
      }
    },
    handleAgree() {
      saveLocalPrivacyConsent(true)
      this.setData({ visible: false })
      const resolvers = this._pendingResolvers || []
      this._pendingResolvers = []
      for (const fn of resolvers) {
        try { fn({ buttonId: 'agree-privacy-btn', event: 'agree' }) } catch (_) {}
      }
      if (typeof this._manualResolve === 'function') {
        const done = this._manualResolve
        this._manualResolve = null
        done(true)
      }
      this.triggerEvent('agree')
    },
    handleDisagree() {
      this.setData({ visible: false })
      const resolvers = this._pendingResolvers || []
      this._pendingResolvers = []
      for (const fn of resolvers) {
        try { fn({ event: 'disagree' }) } catch (_) {}
      }
      if (typeof this._manualResolve === 'function') {
        const done = this._manualResolve
        this._manualResolve = null
        done(false)
      }
      toast('您已拒绝隐私授权，相关功能暂不可用')
      this.triggerEvent('disagree')
    }
  }
})
