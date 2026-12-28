// Each CloudBase function ships independently. Never accept identity from payload.
exports.main = async event => {
  const cloud = require('wx-server-sdk')
  cloud.init({env: cloud.DYNAMIC_CURRENT_ENV})
  return exports.handle(cloud, event)
}
function valid(s) { return typeof s === 'string' && /^[\w-]{1,80}$/.test(s) }
exports.handle = async (cloud, {storeId, action, payload:p = {}}) => {
  const {OPENID:openid} = cloud.getWXContext()
  if (!valid(storeId) || !openid) throw Error('INVALID_CONTEXT')
  const db = cloud.database()
  const col = name => db.collection('m1_' + name)
  const merchant = async () => (await col('merchants').where({storeId, openid}).limit(1).get()).data.length > 0
  const ok = value => ({ok:true, value})
  if (!['product.list','store.get','lead.create'].includes(action) && !await merchant()) throw Error('FORBIDDEN')
  const text = x => typeof x === 'string' && x.trim().length > 0
  const id = require('crypto').createHash('sha256').update(JSON.stringify([storeId,p.id])).digest('hex').slice(0,32)
  if (action === "lead.status" || action === "lead.remove") {
    if (!valid(p.id)) throw Error("INVALID_ID")
    const lead = col("leads").doc(id)
    if (action === "lead.remove") await lead.remove()
    else await lead.update({data:{"value.status": p.status === "contacted" ? "contacted" : "pending"}})
    return ok(true)
  }
  const product = col('products').doc(id)
  switch (action) {
    case 'product.list': case 'lead.list': {
      if (!Number.isSafeInteger(p.offset) || p.offset < 0) throw Error('OFFSET')
      const rows = await col(action === 'lead.list' ? 'leads' : 'products').where({storeId}).orderBy('_id','asc').skip(p.offset).limit(50).get()
      return ok(rows.data.map(row => row.value))
    }
    case 'product.save':
      if (!valid(p.id) || !text(p.name)) throw Error('INVALID_PRODUCT')
      await product.set({data:{storeId,value:{...p,storeId}}}); return ok(true)
    case 'product.remove':
      if (!valid(p.id)) throw Error('INVALID_ID')
      await product.remove(); return ok(true)
    case 'store.get': {
      const rows = await col('stores').where({storeId}).limit(1).get()
      return ok(rows.data.length ? rows.data[0].value : {})
    }
    case 'store.save':
      if (!text(p.shopName)) throw Error('INVALID_STORE')
      await col('stores').doc(storeId).set({data:{storeId,value:{...p,storeId}}}); return ok(true)
    case 'lead.create': {
      if (!valid(p.id) || !text(p.customerName) || !text(p.contact) || p.contact.trim().length < 5 || p.contact.length > 32 || JSON.stringify(p).length > 2048) throw Error('INVALID_LEAD')
      const value = {id:p.id,storeId,status:'pending',createdAt:Date.now(),cloudSynced:true}
      for (const field of ['customerName','contact','community','windowCount','productId','productName','budgetRange','estimateSummary']) {
        if (text(p[field])) value[field] = p[field].trim()
      }
      await col('leads').add({data:{_id:id,storeId,value}}); return ok(value)
    }
    default: throw Error('UNKNOWN_ACTION')
  }
}
