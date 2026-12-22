const assert=require('node:assert/strict')
const cloud=require('../data/cloud'), local=require('../data/local'), store=require('../data/store')
const mem=new Map(), docs=Array.from({length:23},(_,i)=>({id:String(i),name:'布'+i}))
let offline=false, page
function collection(offset=0) {
  return {skip:collection,limit:n=>({async get(){
    if(offline) throw Error('断网')
    return {data:docs.slice(offset,offset+n)}
  }})}
}
global.Page=p=>{page=p}
global.wx={cloud:{init(){},database:()=>({collection:()=>collection()})},getStorageSync:k=>mem.get(k),setStorageSync:(k,v)=>mem.set(k,v),showToast(){}}
async function run(){
  cloud.initCloud('mock')
  local.replaceProductsCache([{id:'pending',name:'未同步'},{id:'gone',name:'撤回',cloudSynced:true}])
  const result=await cloud.syncProductsFromCloud()
  assert.equal(result.items.length,24)
  assert(result.items.some(p=>p.id==='pending'))
  offline=true
  assert.equal((await cloud.syncProductsFromCloud()).ok,false)
  assert.deepEqual(local.readProducts(),result.items)
  cloud.initCloud('')
  require('../pages/detail/index')
  const detail={data:{product:docs[0]},_syncDetailOnEnter(){}}
  store.setOwnerMode(true)
  await page.toggleShelf.call(detail)
  assert.equal(local.readProducts()[0].hidden,true)
  store.lockOwnerMode()
  await page.toggleShelf.call(detail)
  assert.equal(local.readProducts()[0].hidden,true)
  store.setOwnerMode(true)
  await page.toggleShelf.call(detail)
  assert.equal(local.readProducts()[0].hidden,false)
}
run().catch(err=>{console.error(err);process.exitCode=1})
