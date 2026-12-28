const {
  isAlbumPermissionDenied,
  buildCommercialPosterModel,
  renderCommercialPoster
} = require('./poster-engine.js')

const toast = title => wx && wx.showToast && wx.showToast({ title, icon: 'none' })

Component({
  properties: {
    visible: {
      type: Boolean,
      value: false
    },
    product: {
      type: Object,
      value: null
    },
    shopProfile: {
      type: Object,
      value: null
    },
    previewImage: {
      type: String,
      value: ''
    },
    quote: {
      type: Object,
      value: null
    },
    sceneSummary: {
      type: String,
      value: ''
    }
  },
  data: {
    generating: false,
    saving: false,
    posterImagePath: '',
    errorMsg: '',
    albumDeniedHint: false
  },
  lifetimes: {
    attached() {
      this._renderToken = 0
    },
    detached() {
      this._renderToken = (this._renderToken || 0) + 1
    }
  },
  observers: {
    visible(isVisible) {
      if (isVisible) {
        this.generate()
      } else {
        this.setData({ albumDeniedHint: false, errorMsg: '' })
      }
    }
  },
  methods: {
    noop() {},
    close() {
      this.triggerEvent('close')
    },
    _queryCanvas() {
      return new Promise((resolve, reject) => {
        if (typeof wx === 'undefined' || !wx || typeof wx.createSelectorQuery !== 'function') {
          reject(new Error('SelectorQuery unavailable'))
          return
        }
        const query = wx.createSelectorQuery().in(this)
        query.select('#commercial-poster-canvas').fields({ node: true, size: true }).exec(res => {
          const node = res && res[0] && res[0].node
          if (!node) {
            reject(new Error('Poster canvas node not found'))
            return
          }
          resolve(node)
        })
      })
    },
    async generate() {
      if (this.data.generating) return
      const token = (this._renderToken || 0) + 1
      this._renderToken = token
      this.setData({ generating: true, errorMsg: '', albumDeniedHint: false })

      try {
        const model = buildCommercialPosterModel({
          product: this.properties.product,
          quote: this.properties.quote,
          shopProfile: this.properties.shopProfile,
          previewImage: this.properties.previewImage,
          sceneSummary: this.properties.sceneSummary
        })
        const canvas = await this._queryCanvas()
        if (this._renderToken !== token) return
        const ctx = canvas.getContext('2d')
        const winInfo = (wx.getWindowInfo && wx.getWindowInfo()) || (wx.getSystemInfoSync && wx.getSystemInfoSync()) || {}
        const dpr = Math.min(2, Math.max(1, Number(winInfo.pixelRatio) || 2))
        await renderCommercialPoster(canvas, ctx, model, { width: 750, height: 1220, dpr })

        const tempFilePath = await new Promise((resolve, reject) => {
          wx.canvasToTempFilePath({
            canvas,
            width: 750,
            height: 1220,
            destWidth: 750 * dpr,
            destHeight: 1220 * dpr,
            fileType: 'png',
            success: res => resolve(res.tempFilePath),
            fail: reject
          })
        })
        if (this._renderToken !== token) return
        this.setData({ posterImagePath: tempFilePath, generating: false })
        this.triggerEvent('generated', { tempFilePath, model })
      } catch (err) {
        if (this._renderToken !== token) return
        this.setData({
          generating: false,
          errorMsg: '海报生成失败，请重试或直接转发给好友'
        })
        toast('海报生成失败，请稍后重试')
      }
    },
    previewPoster() {
      const path = this.data.posterImagePath
      if (!path) return
      if (typeof wx !== 'undefined' && wx && typeof wx.previewImage === 'function') {
        wx.previewImage({
          urls: [path],
          fail: () => toast('无法打开大图预览')
        })
      }
    },
    saveToAlbum() {
      const filePath = this.data.posterImagePath
      if (!filePath || this.data.saving) return
      if (typeof wx === 'undefined' || !wx || typeof wx.saveImageToPhotosAlbum !== 'function') {
        this.setData({ albumDeniedHint: true })
        toast('当前环境暂不支持直存相册，可点击预览长按保存')
        return
      }
      this.setData({ saving: true, albumDeniedHint: false })
      wx.saveImageToPhotosAlbum({
        filePath,
        success: () => {
          this.setData({ saving: false })
          toast('专属海报已保存到手机相册')
          this.triggerEvent('saved', { filePath })
        },
        fail: err => {
          this.setData({ saving: false })
          if (isAlbumPermissionDenied(err)) {
            this.setData({ albumDeniedHint: true })
            if (typeof wx.showModal === 'function') {
              wx.showModal({
                title: '需要相册写入权限',
                content: '您此前拒绝了「保存到相册」权限。前往设置开启后即可一键保存，或点击「预览大图」长按保存。',
                confirmText: '去开启',
                cancelText: '稍后再说',
                success: res => {
                  if (res && res.confirm && typeof wx.openSetting === 'function') {
                    wx.openSetting({
                      success: settingRes => {
                        if (settingRes && settingRes.authSetting && settingRes.authSetting['scope.writePhotosAlbum']) {
                          this.saveToAlbum()
                        }
                      }
                    })
                  }
                }
              })
            }
          } else if (!/cancel/i.test(String((err && err.errMsg) || ''))) {
            toast('保存失败，可点击预览大图长按保存')
          }
        }
      })
    }
  }
})
