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
  return ok(await merchant() ? 'merchant' : 'customer')
}
