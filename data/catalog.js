const { kinds, rooms, palette, sceneFor } = require('./curtains.js')
const products = [
  ['linen', '鼠尾草绿棉麻帘', 3, 3, 2, 1, '/assets/samples/room-linen.jpg', '/assets/samples/fabric-linen.jpg'],
  ['blackout', '奶咖遮光帘', 0, 1, 1, 0, '/assets/samples/room-blackout.jpg', '/assets/samples/fabric-blackout.jpg'],
  ['sheer', '燕麦白纱帘', 1, 0, 0, 0, '/assets/samples/room-sheer.jpg', '/assets/samples/fabric-sheer.jpg'],
  ['roller', '雾霾蓝卷帘', 2, 2, 3, 3, '/assets/samples/room-roller.jpg', '/assets/samples/fabric-roller.jpg']
].map(([id, name, kind, roomIndex, tone, layout, roomCover, fabricTexture]) => ({
  id, name, roomIndex, room: rooms[roomIndex].label, category: kinds[kind],
  tone, layout, scene: sceneFor({ room: roomIndex, tone, layout }), color: palette[tone].color,
  image: roomCover, roomCover, fabricTexture,
  fabricCrop: { x: 0, y: 0, w: 1, h: 1 },
  summary: '实景样板 · ' + rooms[roomIndex].label
}))
const categories = ['全部', ...kinds]
const allRooms = '不限房间'
const roomFilters = [allRooms, ...rooms.map(room => room.label)]
const guides = [
  '想减少外面光线时，先看遮光帘；实际遮光效果以商品实测为准。',
  '想让白天光线柔和些，可以先看纱帘；夜间开灯时，注意另配遮挡层。',
  '想让窗边少占空间，可先看卷帘或百叶；选购前量窗框并确认安装深度。',
  '想看布料质感和垂坠效果，可以先看布艺帘；实物颜色和清洁方式请向卖家确认。',
  '这款尚未归类，选购前先确认用途、尺寸和安装方式。'
]
function describeProduct(product) {
  const kind = kinds.indexOf(product.category)
  return { ...product, guide: guides[kind] || guides[4] }
}
function withLocal(local = []) {
  return [...local.filter(p => p.position !== 1), ...products, ...local.filter(p => p.position === 1)]
}
function selectProducts(category, query, items = products, room = allRooms) {
  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean)
  return items.filter(p => {
    if ((category !== '全部' && p.category !== category) || (room !== allRooms && p.room !== room)) return false
    const text = [p.name, p.id, p.category, p.summary, p.room, p.description].join(' ').toLowerCase()
    return terms.every(term => text.includes(term))
  })
}
function groupProducts(items) {
  const groups = new Map()
  for (const item of items) {
    if (!groups.has(item.category)) groups.set(item.category, [])
    groups.get(item.category).push(item)
  }
  return Array.from(groups, ([category, products]) => ({ category, products }))
}
function getProduct(id, local) {
  return withLocal(local).find(p => p.id === id) || null
}
module.exports = { products, categories, allRooms, roomFilters, describeProduct, selectProducts, groupProducts, getProduct, withLocal }
