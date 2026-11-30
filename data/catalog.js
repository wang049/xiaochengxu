// 示例商品：正式资料请替换；有商品图片时填写工程内绝对路径，例如 /assets/lamp.jpg。
const products = [
  { id: 'lamp', category: '居家生活', name: '柔光台灯', summary: '适合床头与阅读角的暖光摆件', icon: '💡', color: '#ffe6c4', specs: [{label:'风格', value:'简约'}, {label:'使用场景', value:'卧室、书桌'}] },
  { id: 'tote', category: '日常出行', name: '帆布手提袋', summary: '轻便的日常随身收纳', icon: '👜', color: '#e6e5fb', specs: [{label:'材质', value:'帆布'}, {label:'使用场景', value:'通勤、购物'}] },
  { id: 'bottle', category: '日常出行', name: '随行水壶', summary: '为通勤、徒步和运动准备', icon: '💧', color: '#d4edf9', specs: [{label:'使用场景', value:'通勤、运动'}] },
  { id: 'headphones', category: '数码配件', name: '无线耳机', summary: '适合通勤听歌与日常通话', icon: '🎧', color: '#dadcf4', specs: [{label:'连接方式', value:'无线'}, {label:'使用场景', value:'听歌、通话'}] },
  { id: 'mug', category: '居家生活', name: '陶瓷马克杯', summary: '给日常咖啡和茶留一个位置', icon: '☕', color: '#faddda', specs: [{label:'材质', value:'陶瓷'}, {label:'使用场景', value:'办公室、居家'}] },
  { id: 'stand', category: '数码配件', name: '折叠支架', summary: '桌面视频通话与追剧支撑', icon: '📱', color: '#d5efdf', specs: [{label:'收纳方式', value:'可折叠'}, {label:'使用场景', value:'桌面'}] }
]

const categories = ['全部', ...new Set(products.map(item => item.category))]
function selectProducts(category, query) {
  const keyword = String(query || '').trim().toLowerCase()
  return products.filter(p => {
    if (category !== '全部' && p.category !== category) return false
    const fields = [p.name, p.id, p.category, p.summary, ...p.specs.flatMap(s => [s.label, s.value])]
    return fields.join(' ').toLowerCase().includes(keyword)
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
function getProduct(id) {
  return products.find(p => p.id === id) || null
}

module.exports = { products, categories, selectProducts, groupProducts, getProduct }
