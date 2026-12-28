const {
  PREFERRED_TIME_SLOTS,
  submitBookingLead,
  buildReceiptCopyText
} = require('./lead-adapter.js')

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
    quoteSummary: {
      type: String,
      value: ''
    },
    budgetRange: {
      type: String,
      value: ''
    }
  },
  data: {
    timeSlots: PREFERRED_TIME_SLOTS,
    customerName: '',
    phone: '',
    address: '',
    preferredTime: PREFERRED_TIME_SLOTS[0],
    windowCount: '全屋约 3 窗',
    remark: '',
    consent: false,
    submitting: false,
    errorMsg: '',
    receipt: null
  },
  lifetimes: {
    attached() {}
  },
  observers: {
    visible(isVisible) {
      if (isVisible) {
        this.setData({ errorMsg: '', receipt: null, submitting: false })
      }
    }
  },
  methods: {
    noop() {},
    close() {
      this.triggerEvent('close')
    },
    onFieldInput(e) {
      const field = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.field
      if (!field) return
      const val = e && e.detail ? e.detail.value : ''
      this.setData({ [field]: val, errorMsg: '' })
    },
    selectTimeSlot(e) {
      const slot = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.slot
      if (!slot) return
      this.setData({ preferredTime: slot })
    },
    toggleConsent() {
      this.setData({ consent: !this.data.consent, errorMsg: '' })
    },
    async submitForm() {
      if (this.data.submitting) return
      this.setData({ submitting: true, errorMsg: '' })
      const product = this.properties.product || {}
      try {
        const res = await submitBookingLead({
          customerName: this.data.customerName,
          phone: this.data.phone,
          address: this.data.address,
          preferredTime: this.data.preferredTime,
          windowCount: this.data.windowCount,
          remark: this.data.remark,
          consent: this.data.consent,
          productId: product.id || '',
          productName: product.name || '',
          budgetRange: this.properties.budgetRange || '',
          quoteSummary: this.properties.quoteSummary || ''
        })
        if (!res.ok) {
          this.setData({ submitting: false, errorMsg: res.message || '请完善预约信息' })
          toast(res.message || '请完善预约信息')
          return
        }
        this.setData({
          submitting: false,
          receipt: res.receipt,
          errorMsg: ''
        })
        toast('预约已提交，导购将尽快联系您')
        this.triggerEvent('submitted', { record: res.record, receipt: res.receipt, source: res.source })
      } catch (err) {
        this.setData({ submitting: false, errorMsg: '提交异常，请稍后重试' })
        toast('提交异常，请稍后重试')
      }
    },
    copyReceipt() {
      const text = buildReceiptCopyText(this.data.receipt)
      if (!text) return
      if (typeof wx !== 'undefined' && wx && typeof wx.setClipboardData === 'function') {
        wx.setClipboardData({
          data: text,
          success: () => toast('预约回执已复制'),
          fail: () => toast('复制失败，请截图保存')
        })
      }
    }
  }
})
