const {
  PLEAT_RATIOS,
  CRAFT_OPTIONS,
  TRACK_OPTIONS,
  ACCESSORY_OPTIONS,
  calculateCurtainQuote,
  formatQuoteClipboardText
} = require('./quote-engine.js')

const toast = title => wx && wx.showToast && wx.showToast({ title, icon: 'none' })

Component({
  properties: {
    product: {
      type: Object,
      value: null
    },
    shopProfile: {
      type: Object,
      value: null
    },
    expanded: {
      type: Boolean,
      value: false
    }
  },
  data: {
    isExpanded: false,
    widthInput: '3.0',
    heightInput: '2.7',
    widthSlider: 30,
    heightSlider: 27,
    pleatRatio: 2.0,
    craftId: 'korean_pleat',
    trackId: 'silent_track',
    accessories: ['sheer'],
    accessoryMap: { sheer: true },
    pleatOptions: PLEAT_RATIOS,
    craftOptions: CRAFT_OPTIONS,
    trackOptions: TRACK_OPTIONS,
    accessoryOptions: ACCESSORY_OPTIONS,
    quote: calculateCurtainQuote({ width: 3.0, height: 2.7, pleatRatio: 2.0, craftId: 'korean_pleat', trackId: 'silent_track', accessories: ['sheer'] }),
    errorMsg: ''
  },
  lifetimes: {
    attached() {
      this.setData({ isExpanded: !!this.properties.expanded })
      this._recalculate()
    }
  },
  observers: {
    product(nextProduct) {
      if (!nextProduct) return
      const defaultAcc = nextProduct.category === '纱帘' ? [] : ['sheer']
      this._recalculate({ accessories: defaultAcc })
    },
    expanded(val) {
      this.setData({ isExpanded: !!val })
    }
  },
  methods: {
    toggleExpand() {
      this.setData({ isExpanded: !this.data.isExpanded })
    },
    _recalculate(patch = {}) {
      const nextWidth = patch.width !== undefined ? patch.width : this.data.widthInput
      const nextHeight = patch.height !== undefined ? patch.height : this.data.heightInput
      const nextPleat = patch.pleatRatio !== undefined ? patch.pleatRatio : this.data.pleatRatio
      const nextCraft = patch.craftId !== undefined ? patch.craftId : this.data.craftId
      const nextTrack = patch.trackId !== undefined ? patch.trackId : this.data.trackId
      const nextAccessories = patch.accessories !== undefined ? patch.accessories : this.data.accessories

      const quote = calculateCurtainQuote({
        product: this.properties.product,
        width: nextWidth,
        height: nextHeight,
        pleatRatio: nextPleat,
        craftId: nextCraft,
        trackId: nextTrack,
        accessories: nextAccessories
      })

      const accessoryMap = {}
      for (const id of quote.input.accessories) accessoryMap[id] = true

      const errorMsg = quote.errors && quote.errors.length ? quote.errors[0].message : ''
      this.setData({
        widthInput: patch.rawWidthInput !== undefined ? patch.rawWidthInput : String(quote.input.width),
        heightInput: patch.rawHeightInput !== undefined ? patch.rawHeightInput : String(quote.input.height),
        widthSlider: Math.round(Math.min(60, Math.max(10, quote.input.width * 10))),
        heightSlider: Math.round(Math.min(40, Math.max(15, quote.input.height * 10))),
        pleatRatio: quote.input.pleatRatio,
        craftId: quote.input.craftId,
        trackId: quote.input.trackId,
        accessories: quote.input.accessories,
        accessoryMap,
        quote,
        errorMsg
      })

      this.triggerEvent('quotechange', {
        quote,
        quoteText: formatQuoteClipboardText(quote, {
          product: this.properties.product,
          shopProfile: this.properties.shopProfile
        })
      })
    },
    onWidthInput(e) {
      const val = String((e && e.detail && e.detail.value) || '').trim()
      if (!val || val === '.' || val.endsWith('.')) {
        this.setData({ widthInput: val })
        return
      }
      this._recalculate({ width: val, rawWidthInput: val })
    },
    onWidthBlur() {
      this._recalculate({ width: this.data.widthInput })
    },
    onWidthSlider(e) {
      const val = Number(e && e.detail && e.detail.value)
      if (!Number.isFinite(val)) return
      const width = Number((val / 10).toFixed(1))
      this._recalculate({ width })
    },
    onHeightInput(e) {
      const val = String((e && e.detail && e.detail.value) || '').trim()
      if (!val || val === '.' || val.endsWith('.')) {
        this.setData({ heightInput: val })
        return
      }
      this._recalculate({ height: val, rawHeightInput: val })
    },
    onHeightBlur() {
      this._recalculate({ height: this.data.heightInput })
    },
    onHeightSlider(e) {
      const val = Number(e && e.detail && e.detail.value)
      if (!Number.isFinite(val)) return
      const height = Number((val / 10).toFixed(1))
      this._recalculate({ height })
    },
    selectPleat(e) {
      const ratio = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.ratio)
      if (!Number.isFinite(ratio)) return
      this._recalculate({ pleatRatio: ratio })
    },
    selectCraft(e) {
      const craftId = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || '')
      if (!craftId) return
      const patch = { craftId }
      if (craftId === 'snake_wave' && this.data.trackId === 'roman_rod') {
        patch.trackId = 'snake_track'
      }
      this._recalculate(patch)
    },
    selectTrack(e) {
      const trackId = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || '')
      if (!trackId) return
      this._recalculate({ trackId })
    },
    toggleAccessory(e) {
      const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || '')
      if (!id) return
      const current = Array.isArray(this.data.accessories) ? this.data.accessories : []
      const next = current.includes(id)
        ? current.filter(item => item !== id)
        : [...current, id]
      this._recalculate({ accessories: next })
    },
    copyQuoteSheet() {
      const text = formatQuoteClipboardText(this.data.quote, {
        product: this.properties.product,
        shopProfile: this.properties.shopProfile
      })
      if (typeof wx !== 'undefined' && wx && typeof wx.setClipboardData === 'function') {
        wx.setClipboardData({
          data: text,
          success: () => toast('报价单已复制，可直接发给家人或导购'),
          fail: () => toast('复制失败，请稍后重试')
        })
      } else {
        toast('已生成智能报价单')
      }
      this.triggerEvent('copy', { quote: this.data.quote, quoteText: text })
    },
    carryToBooking() {
      const quote = this.data.quote
      const quoteText = formatQuoteClipboardText(quote, {
        product: this.properties.product,
        shopProfile: this.properties.shopProfile
      })
      this.triggerEvent('book', {
        quote,
        quoteText,
        summaryText: quote.summaryText,
        rangeLabel: quote.rangeLabel
      })
    }
  }
})
