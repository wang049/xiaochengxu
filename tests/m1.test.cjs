const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const gate = require('../scripts/gate.cjs')
const {createServices} = require('../services/index.js')
const {DEFAULT_OWNER_PIN} = require('../data/store.js')
const values = new Map()
global.wx = {getStorageSync:k=>values.get(k),setStorageSync:(k,v)=>values.set(k,v)}
const product = {id:'p',name:'Curtain'}
const lead = {id:'l',customerName:'test',contact:'12345'}
test('local permissions, tenant separation, CRUD and lead privacy', async () => {
  const a = createServices({storeId:'a'}), b = createServices({storeId:'b'})
  assert.equal(a.AuthService.role,'customer')
  await assert.rejects(a.ProductRepo.save(product),/FORBIDDEN/)
  await assert.rejects(a.AuthService.login(''),/FORBIDDEN/)
  await a.LeadRepo.create(lead)
  await assert.rejects(a.LeadRepo.create(lead),/DUPLICATE/)
  await assert.rejects(a.LeadRepo.list(),/FORBIDDEN/)
  await a.AuthService.login(DEFAULT_OWNER_PIN)
  assert.equal((await a.LeadRepo.list()).length,1)
  await a.ProductRepo.save(product); await a.ProductRepo.save({...product,name:'update'})
  assert.deepEqual(await b.ProductRepo.list(),[])
  assert.deepEqual(await a.ProductRepo.list(),[{...product,storeId:'a',name:'update'}])
  await a.StoreRepo.save({shopName:'A'}); assert.equal((await a.StoreRepo.get()).shopName,'A')
  assert.deepEqual(await b.StoreRepo.get(),{})
  await a.ProductRepo.remove('p'); assert.deepEqual(await a.ProductRepo.list(),[])
  await assert.rejects(a.AIJob.get('x'),/CLOUD_REQUIRED/)
  await a.AuthService.logout(); await assert.rejects(a.StoreRepo.save({}),/FORBIDDEN/)
})
test('cloud pagination, cached public fallback, no fake writes, login cancellation', async () => {
  let down = false
  const api = {...wx,cloud:{async callFunction({name,data}) {
    if (down) throw Error('offline')
    assert.equal(data.storeId,'default')
    return {result:{ok:true,value:name==='auth-check'?'merchant':Array(data.payload.offset ? 1:50).fill(product)}}
  }}}
  const s = createServices({api,env:'demo'})
  const login = s.AuthService.login(); await s.AuthService.logout(); await assert.rejects(login)
  await s.AuthService.login(); assert.equal((await s.ProductRepo.list()).length,51)
  down = true; assert.equal((await s.ProductRepo.list()).length,51)
  await assert.rejects(s.ProductRepo.save(product),/offline/)
  await assert.rejects(s.LeadRepo.list(),/offline/)
})
function fixture() {
  const tables = {}, db = {collection(name) {
    const rows = tables[name] ||= new Map()
    return {
      doc:id=>({get:async()=>({data:rows.get(id)}),set:({data})=>rows.set(id,data),remove:()=>rows.delete(id)}),
      add:({data})=>rows.set(data._id || rows.size,data),
      where(q) {
        const data = [...rows.values()].filter(row=>Object.keys(q).every(k=>row[k]===q[k]))
        return {limit(){return this},orderBy(){return this},skip(){return this},get:()=>({data})}
      }
    }
  },runTransaction:fn=>fn(db)}
  const cloud = {database:()=>db,getWXContext:()=>({OPENID:'u'}),getTempFileURL:()=>({fileList:[{tempFileURL:'url'}]}),openapi:{security:{mediaCheckAsync:()=>({traceId:'t'})}}}
  return {db,call:(name,action,payload={},storeId='a')=>require('../cloudfunctions/'+name+'/index.js').handle(cloud,{action,payload,storeId,role:'merchant'})}
}
test('server checks identity on every write and scopes public queries', async () => {
  const {db,call} = fixture(), sync=(...args)=>call('product-sync',...args)
  assert.equal((await call('auth-check','login')).value,'customer')
  await assert.rejects(sync('product.save',product),/FORBIDDEN/)
  await sync('lead.create',lead); await assert.rejects(sync('lead.list',{offset:0}))
  db.collection('m1_merchants').add({data:{storeId:'a',openid:'u'}})
  await sync('product.save',{...product,storeId:'b'})
  assert.equal((await sync('product.list',{offset:0})).value.length,1)
  assert.deepEqual((await sync('product.list',{offset:0},'b')).value,[])
  await assert.rejects(sync('product.remove',product,'b'))
  await sync('product.remove',product)
  assert.deepEqual((await sync('product.list',{offset:0})).value,[])
})
test('pending media blocked, approved jobs deduplicated and capped', async () => {
  const {db,call} = fixture(), fileID='cloud://demo/img'
  db.collection('m1_merchants').add({data:{storeId:'a',openid:'u'}})
  const media = (await call('media-sec-check','check',{fileID})).value
  const enqueue = id=>call('ai-scene-job','job.create',{fileID,id})
  await assert.rejects(enqueue('0'),/NOT_APPROVED/)
  db.collection('m1_media').add({data:{...media,status:'approved'}})
  await enqueue('0'); await assert.rejects(enqueue('0'),/DUPLICATE/)
  for(let i=1;i<10;i++) await enqueue(String(i))
  await assert.rejects(enqueue('10'),/QUOTA/)
  assert.equal((await call('ai-scene-job','job.get',{id:'0'})).value.status,'queued')
})
test('gate rejects incomplete, privacy-disabled and oversize fixtures', t => {
  fs.mkdirSync(require("os").tmpdir(),{recursive:true})
  const dir=fs.mkdtempSync(require('os').tmpdir()+'/gate-')
  t.after(()=>fs.rmSync(dir,{recursive:true}))
  const put=(file,data)=>fs.writeFileSync(dir+'/'+file,data)
  put('project.config.json',JSON.stringify(require('../project.config.json')))
  put('app.json','{"pages":["a"]}'); assert.throws(()=>gate(dir),/ENOENT/)
  for(const ext of ['js','json','wxss','wxml']) put('a.'+ext,'{}')
  assert.throws(()=>gate(dir),/privacy/)
  put('app.json','{"pages":["a"],"__usePrivacyCheck__":true}'); gate(dir)
  put('large',Buffer.alloc(2097152)); assert.throws(()=>gate(dir),/2MiB/)
})
test('launch installs services; legacy pages use the bound cloud bridge', async t => {
  const store = require('../data/store.js')
  store.setCloudEnvId('bridge')
  wx.cloud = {init(){},async callFunction({data}) {
    return {result:{ok:true,value:data.action === 'product.list' ? [product] : {shopName:'Demo'}}}
  }}
  global.App = app => { global.getApp = () => app; app.onLaunch() }
  t.after(()=>{delete global.App; delete global.getApp; delete wx.cloud; store.setCloudEnvId('')})
  require('../app.js')
  const bridge = require('../data/cloud.js')
  assert.equal(getApp().services.AuthService.role,'customer')
  assert.equal((await bridge.syncProductsFromCloud()).items[0].id,'p')
  assert.equal((await bridge.saveProductToCloud(product)).ok,false)
})
