const store = require('../data/store.js')
const local = require('../data/local.js')
const { normalizeAppointment } = require('../data/estimator.js')
function key(id) {
  if (typeof id !== 'string' || !/^[\w-]{1,80}$/.test(id)) throw Error('INVALID_ID')
  return id
}
class LocalAdapter {
  constructor(api, prefix) { this.api = api; this.prefix = prefix }
  read(name, fallback) { return this.api.getStorageSync(this.prefix + name) || fallback }
  write(name, value) { this.api.setStorageSync(this.prefix + name, value); return value }
}
class CloudAdapter {
  constructor(api, env, storeId) { Object.assign(this, {api, env, storeId}) }
  async call(action, payload = {}) {
    const name = action === 'login' ? 'auth-check' : action.startsWith('job.') ? 'ai-scene-job' : action === 'check' ? 'media-sec-check' : 'product-sync'
    const {result} = await this.api.cloud.callFunction({name, config:{env:this.env}, data:{storeId:this.storeId, action, payload}})
    if (!result || !result.ok) throw Error(result && result.error || 'CLOUD_ERROR')
    return result.value
  }
}
function createServices({api = wx, storeId = 'default', env = '', adapter} = {}) {
  key(storeId)
  const remote = adapter || (env && new CloudAdapter(api, env, storeId))
  const cache = new LocalAdapter(api, `m1:${env}:${storeId}:`)
  const legacy = !remote && storeId === 'default'
  let role = 'customer', epoch = 0
  const AuthService = {
    get role() { return role },
    async login(pin) {
      const token = ++epoch
      role = 'customer'
      const allowed = remote ? await remote.call('login') === 'merchant' : store.verifyOwnerPin(pin)
      if (!allowed || token !== epoch) throw Error('FORBIDDEN')
      return role = 'merchant'
    },
    async logout() { ++epoch; role = 'customer' }
  }
  function guard() { if (role !== 'merchant') throw Error('FORBIDDEN') }
  async function list(type) {
    const rows = []
    for (let offset = 0; ; offset += 50) {
      const batch = await remote.call(type + '.list', {offset})
      rows.push(...batch)
      if (batch.length < 50) return rows
    }
  }
  async function cached(name, load, fallback) {
    if (remote) {
      try {
        const value = await load()
        try { cache.write(name, value) } catch (_) { console.warn('cache unavailable', name) }
        return value
      }
      catch (err) {
        const value = cache.read(name, null)
        if (!value) throw err
        console.warn('M1 cache fallback', name)
        return value
      }
    }
    return cache.read(name, fallback)
  }
  function products() { return legacy ? local.readProducts(true) : cache.read('products', []) }
  async function mutate(item, remove) {
    guard(); key(item.id)
    if (!remove && !item.name) throw Error('INVALID_PRODUCT')
    if (remote) return remote.call(remove ? 'product.remove' : 'product.save', item)
    const rows = products().filter(row => row.id !== item.id)
    if (!remove) rows.unshift({...item, storeId})
    if (legacy) local.replaceProductsCache(rows)
    else cache.write('products', rows)
    return true
  }
  const ProductRepo = {
    list: async () => legacy ? products() : cached('products', () => list('product'), []),
    save: item => mutate(item, false), remove: id => mutate({id}, true)
  }
  const StoreRepo = {
    get: async () => legacy ? store.getShopProfile() : cached('store', () => remote.call('store.get'), {}),
    async save(profile) {
      guard()
      const value = {...store.normalizeShopProfile(profile), storeId}
      if (remote) return remote.call('store.save', value)
      return legacy ? store.saveShopProfile(value) : cache.write('store', value)
    }
  }
  const LeadRepo = {
    updateStatus:(id,status) => cloudOnly("lead.status", {id,status}),
    remove:id => cloudOnly("lead.remove", {id}),
    async create(form) {
      key(form.id)
      const row = normalizeAppointment({...form, status:'pending', createdAt:Date.now(), cloudSynced:false})
      if (!row || row.contact.length < 5) throw Error('INVALID_LEAD')
      row.storeId = storeId
      if (remote) return remote.call('lead.create', row)
      const rows = cache.read('leads', [])
      if (rows.some(r => r.id === row.id)) throw Error('DUPLICATE')
      cache.write('leads', [row, ...rows]); return row
    },
    async list() { guard(); return remote ? list('lead') : cache.read('leads', []) }
  }
  async function cloudOnly(action, payload) {
    guard(); if (!remote) throw Error('CLOUD_REQUIRED')
    return remote.call(action, payload)
  }
  return {storeId, AuthService, ProductRepo, StoreRepo, LeadRepo,
    Media:{check:fileID => cloudOnly('check', {fileID})},
    AIJob:{create:item => cloudOnly('job.create', item), get:id => cloudOnly('job.get', {id})}}
}
module.exports = {createServices, LocalAdapter, CloudAdapter}
