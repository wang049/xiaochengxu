const {
  getShopProfile,
  isOwnerMode,
  unlockOwnerMode,
  lockOwnerMode
} = require('../data/store.js')
const { withLocal } = require('../data/catalog.js')
const { readProducts } = require('../data/local.js')
const { saveShopProfileToCloud } = require('../data/cloud.js')

function getAppServices(explicitServices) {
  if (explicitServices && typeof explicitServices === 'object') return explicitServices
  try {
    if (typeof getApp === 'function') {
      const app = getApp()
      if (app && app.services && typeof app.services === 'object') {
        return app.services
      }
    }
  } catch (_) {}
  return null
}

function getAuthRole(options = {}) {
  const services = getAppServices(options.services)
  if (services && services.AuthService) {
    const role = services.AuthService.role
    return role === 'merchant' ? 'merchant' : 'customer'
  }
  return isOwnerMode() ? 'merchant' : 'customer'
}

function isMerchantRole(options = {}) {
  return getAuthRole(options) === 'merchant'
}

async function loginMerchant(pin, options = {}) {
  const services = getAppServices(options.services)
  if (services && services.AuthService && typeof services.AuthService.login === 'function') {
    try {
      const role = await services.AuthService.login(pin)
      const ok = role === 'merchant' || (role && role.role === 'merchant') || (role && role.ok === true)
      if (!ok) {
        return { ok: false, role: 'customer', source: 'services', message: '商家身份核验未通过' }
      }
      return { ok: true, role: 'merchant', source: 'services', message: '已进入商家管理模式' }
    } catch (err) {
      return {
        ok: false,
        role: 'customer',
        source: 'services',
        message: (err && err.message) || '商家身份核验失败，请重试'
      }
    }
  }
  const res = unlockOwnerMode(pin)
  return {
    ok: !!(res && res.ok),
    role: res && res.ok ? 'merchant' : 'customer',
    source: 'local',
    message: (res && res.message) || (res && res.ok ? '已进入商家管理模式（本机演示）' : '口令不正确')
  }
}

async function logoutMerchant(options = {}) {
  const services = getAppServices(options.services)
  if (services && services.AuthService && typeof services.AuthService.logout === 'function') {
    try {
      await services.AuthService.logout()
      return { ok: true, role: 'customer', source: 'services', message: '已切回顾客只读模式' }
    } catch (_) {}
  }
  const res = lockOwnerMode()
  return {
    ok: !!(res && res.ok),
    role: 'customer',
    source: 'local',
    message: '已切回顾客只读模式'
  }
}

async function loadProductsFromBridge(options = {}) {
  const services = getAppServices(options.services)
  const localFallback = () => withLocal(readProducts())
  if (services && services.ProductRepo && typeof services.ProductRepo.list === 'function') {
    try {
      const list = await services.ProductRepo.list()
      if (Array.isArray(list)) {
        return { ok: true, items: list, source: 'services', networkError: false, message: '' }
      }
    } catch (err) {
      return {
        ok: false,
        items: localFallback(),
        source: 'local_cache',
        networkError: true,
        message: (err && err.message) || '云端商品同步失败，已展示本地缓存'
      }
    }
  }
  return { ok: true, items: localFallback(), source: 'local', networkError: false, message: '' }
}

async function loadStoreFromBridge(options = {}) {
  const services = getAppServices(options.services)
  if (services && services.StoreRepo && typeof services.StoreRepo.get === 'function') {
    try {
      const profile = await services.StoreRepo.get()
      if (profile && typeof profile === 'object') {
        return { ok: true, profile, source: 'services' }
      }
    } catch (_) {}
  }
  return { ok: true, profile: getShopProfile(), source: 'local' }
}

async function saveStoreViaBridge(draft, options = {}) {
  const services = getAppServices(options.services)
  if (services && services.StoreRepo && typeof services.StoreRepo.save === 'function') {
    const saved = await services.StoreRepo.save(draft)
    return { ok: true, profile: saved || draft, source: 'services' }
  }
  const res = await saveShopProfileToCloud(draft)
  return {
    ok: !!(res && res.ok),
    profile: (res && res.profile) || draft,
    source: res && res.ok ? 'cloud_legacy' : 'local'
  }
}

module.exports = {
  getAppServices,
  getAuthRole,
  isMerchantRole,
  loginMerchant,
  logoutMerchant,
  loadProductsFromBridge,
  loadStoreFromBridge,
  saveStoreViaBridge
}
