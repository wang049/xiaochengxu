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
  if (!await merchant()) throw Error('FORBIDDEN')
  if (!valid(p.id)) throw Error('INVALID_ID')
  const where = {storeId,id:p.id}
  if (action === 'job.get') return ok((await col('jobs').where(where).limit(1).get()).data[0] || null)
  if (action !== 'job.create' || typeof p.fileID !== 'string') throw Error('INVALID_JOB')
  if (!(await col('media').where({storeId,fileID:p.fileID,status:'approved'}).limit(1).get()).data.length) throw Error('NOT_APPROVED')
  const hash = x => require('crypto').createHash('sha256').update(JSON.stringify([storeId,x])).digest('hex').slice(0,32)
  const job = {...where,fileID:p.fileID,status:'queued',createdAt:Date.now()}
  const day = new Date().toISOString().slice(0,10)
  await db.runTransaction(async tx => {
    const quota = tx.collection('m1_quota').doc(hash(day))
    const {data} = await quota.get()
    const used = data ? data.used : 0
    if (used >= 10) throw Error('QUOTA')
    const target = tx.collection('m1_jobs').doc(hash(p.id))
    if ((await target.get()).data) throw Error('DUPLICATE')
    await quota.set({data:{storeId,day,used:used+1}})
    await target.set({data:job})
  })
  return ok(job)
}
