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
  if (typeof p.fileID !== 'string' || !p.fileID.startsWith('cloud://')) throw Error('INVALID_MEDIA')
  const {fileList} = await cloud.getTempFileURL({fileList:[p.fileID]})
  if (!fileList[0].tempFileURL) throw Error('NO_URL')
  const res = await cloud.openapi.security.mediaCheckAsync({mediaUrl:fileList[0].tempFileURL,mediaType:2,version:2,scene:3,openid})
  if (!res.traceId) throw Error('CHECK_FAILED')
  const row = {storeId,fileID:p.fileID,status:'pending',traceId:res.traceId}
  await col('media').add({data:row}); return ok(row)
}
