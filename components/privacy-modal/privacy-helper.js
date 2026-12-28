const PRIVACY_CONSENT_KEY = 'curtain-showroom-privacy-consent-v1'

const PRIVACY_SCENES = Object.freeze({
  default: {
    title: '用户隐私保护提示',
    purpose: '为了向您提供照片试搭、保存选款海报到相册及预约上门量尺服务，我们需要在获得您明确同意后使用相关能力。',
    retention: '联系方式仅用于本次量尺与导购沟通，留存期不超过 90 天，您可随时联系门店导购删除。'
  },
  album: {
    title: '相册权限与隐私说明',
    purpose: '保存专属选款海报需要写入手机相册；选择自家窗户照片试搭需要读取您主动选取的图片。',
    retention: '图片仅用于本机渲染与保存，未经您允许不会上传至第三方。'
  },
  booking: {
    title: '预约量尺联系方式隐私说明',
    purpose: '收集您的称呼、手机号及安装地址，仅用于安排导购联系及上门测量报价。',
    retention: '信息按门店最小权限留存，您可随时联系客服申请删除。'
  }
})

function hasLocalPrivacyConsent() {
  try {
    if (typeof wx !== 'undefined' && wx && typeof wx.getStorageSync === 'function') {
      const saved = wx.getStorageSync(PRIVACY_CONSENT_KEY)
      return !!(saved && saved.agreed === true)
    }
  } catch (_) {}
  return false
}

function saveLocalPrivacyConsent(agreed) {
  try {
    if (typeof wx !== 'undefined' && wx && typeof wx.setStorageSync === 'function') {
      wx.setStorageSync(PRIVACY_CONSENT_KEY, {
        agreed: !!agreed,
        updatedAt: Date.now()
      })
      return true
    }
  } catch (_) {}
  return false
}

function getPrivacySceneCopy(scene = 'default') {
  return PRIVACY_SCENES[scene] || PRIVACY_SCENES.default
}

module.exports = {
  PRIVACY_CONSENT_KEY,
  PRIVACY_SCENES,
  hasLocalPrivacyConsent,
  saveLocalPrivacyConsent,
  getPrivacySceneCopy
}
