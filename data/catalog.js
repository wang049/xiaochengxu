const { kinds, rooms, palette, sceneFor } = require('./curtains.js')
const products = [
  ['blackout', '奶咖遮光帘', 0, 1, 1, 0],
  ['sheer', '燕麦白纱帘', 1, 0, 0, 0],
  ['roller', '雾霾蓝卷帘', 2, 2, 3, 3],
  ['linen', '鼠尾草绿棉麻帘', 3, 3, 2, 1]
].map(([id, name, kind, roomIndex, tone, layout]) => ({
  id, name, roomIndex, room: rooms[roomIndex].label, category: kinds[kind],
  tone, layout, scene: sceneFor({ room: roomIndex, tone, layout }), color: palette[tone].color, summary: '效果示例 · ' + rooms[roomIndex].label
}))
const categories = ['全部', ...kinds]
function withLocal(local = []) {
  return [...local.filter(p => p.position !== 1), ...products, ...local.filter(p => p.position === 1)]
}
function selectProducts(category, query, items = products) {
  const keyword = String(query || '').trim().toLowerCase()
  return items.filter(p => (category === '全部' || p.category === category) &&
    [p.name, p.id, p.category, p.summary, p.room].join(' ').toLowerCase().includes(keyword))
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
module.exports = { products, categories, selectProducts, groupProducts, getProduct, withLocal }
