const assert = require('node:assert/strict')
const fs = require('node:fs')
process.chdir(require('node:path').resolve(__dirname, '..'))
const app = require('../app.json')
const routes = [...app.pages, ...app.subpackages.flatMap(s => s.pages.map(p => s.root+'/'+p))]
assert.equal(routes.length,4)
let bytes=0, count=0, definition
const storage = new Map()
global.wx = { getStorageSync:k=>storage.get(k), setStorageSync:(k,v)=>storage.set(k,v), showToast(){} }
global.Page = p=>{ definition=p }
global.Component = c=>{ definition=c.methods }
for(const f of fs.readdirSync('.', {recursive:true})) {
  if (/^(\.git|tools|tests)(\/|$)/.test(f) || !fs.statSync(f).isFile()) continue
  if (!f.startsWith('pkg-model/')) bytes+=fs.statSync(f).size
  if (/\.(js|json|wxss|wxml)$/.test(f)) {
    const text = fs.readFileSync(f,'utf8')
    assert(!text.startsWith('\ufeff') && !text.includes('\ufffd'),f)
    if(f.endsWith('.json')) JSON.parse(text)
  }
}
assert(bytes < 1800000, String(bytes))
for(const path of [...routes,'components/photo-tryon-canvas/index']) {
  const text=fs.readFileSync(path+'.wxml','utf8')
  require('../'+path+'.js')
  for(const [,handler] of text.matchAll(/\s(?:capture-)?(?:bind|catch):?[\w-]+\s*=\s*["']([^"']+)["']/g)) {
    assert.equal(typeof definition[handler],'function',path+':'+handler); count++
  }
  for(const [,url] of text.matchAll(/\surl="\/([^"?]+)/g)) assert(routes.includes(url),url)
}
assert(count>50)
const store=require('../data/store.js'), local=require('../data/local.js')
assert(!store.unlockOwnerMode('8888').ok)
assert(!store.updateOwnerPin('8888','111111').ok)
assert(store.updateOwnerPin('8888','new419').ok)
assert.notEqual(storage.get(store.OWNER_PIN_HASH_KEY),'new419')
assert(store.unlockOwnerMode('new419').ok)
store.lockOwnerMode()
assert(!store.isOwnerMode())
storage.set('curtain-showroom-products-v1',[null,{}, {id:'x',name:42}])
assert.deepEqual(local.readProducts(),[])
const budget=require('../data/estimator.js').estimateCurtainBudget({width:Infinity,height:'bad',windowCount:1e20})
assert(budget.width<=6 && budget.height>=1.2 && budget.windowCount<=50)
assert.rejects(require('../data/cloud.js').bounded(new Promise(()=>{}),5),/超时/).then(()=>console.log(`CHECK ${count} events, ${bytes} bytes`))
