const { kinds, rooms, palette, sceneFor } = require('./curtains.js')

const SHADING_OPTIONS = ['95% 全遮光', '85% 高遮光', '60% 半遮光', '透光窗纱']
const MATERIAL_OPTIONS = ['高精密雪尼尔', '天然棉麻垂感', '细腻柔纱', '防水遮光涂层面料', '绒感记忆定型']
const STYLE_OPTIONS = ['奶油风', '原木风', '现代轻奢', '极简侘寂', '法式复古']
const PRICE_PRESETS = ['¥38/米起', '¥68/米起', '¥78/米起', '¥98/米起', '¥128/米起']

const allShading = '不限遮光'
const allStyles = '不限风格'
const shadingFilters = [allShading, ...SHADING_OPTIONS]
const styleFilters = [allStyles, ...STYLE_OPTIONS]

function normalizeStyleTags(raw) {
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.map(item => String(item || '').trim()).filter(Boolean))).slice(0, 4)
  }
  if (typeof raw === 'string' && raw.trim()) {
    return Array.from(new Set(raw.split(/[、,，\s/]+/).map(item => item.trim()).filter(Boolean))).slice(0, 4)
  }
  return []
}

function normalizeSellingTags(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  return {
    shadingRate: typeof src.shadingRate === 'string' ? src.shadingRate.trim().slice(0, 20) : '',
    materialTag: typeof src.materialTag === 'string' ? src.materialTag.trim().slice(0, 24) : '',
    priceLabel: typeof src.priceLabel === 'string' ? src.priceLabel.trim().slice(0, 20) : '',
    styleTags: normalizeStyleTags(src.styleTags)
  }
}

const products = [
  ['linen', '鼠尾草绿棉麻帘', 3, 3, 2, 1, '/assets/samples/room-linen.jpg', '/assets/samples/fabric-linen.jpg',
    { shadingRate: '60% 半遮光', materialTag: '天然棉麻垂感', priceLabel: '¥78/米起', styleTags: ['原木风', '奶油风'] }],
  ['blackout', '奶咖遮光帘', 0, 1, 1, 0, '/assets/samples/room-blackout.jpg', '/assets/samples/fabric-blackout.jpg',
    { shadingRate: '95% 全遮光', materialTag: '高精密雪尼尔', priceLabel: '¥68/米起', styleTags: ['奶油风', '现代轻奢'] }],
  ['sheer', '燕麦白纱帘', 1, 0, 0, 0, '/assets/samples/room-sheer.jpg', '/assets/samples/fabric-sheer.jpg',
    { shadingRate: '透光窗纱', materialTag: '细腻柔纱', priceLabel: '¥38/米起', styleTags: ['奶油风', '法式复古'] }],
  ['roller', '雾霾蓝卷帘', 2, 2, 3, 3, '/assets/samples/room-roller.jpg', '/assets/samples/fabric-roller.jpg',
    { shadingRate: '85% 高遮光', materialTag: '防水遮光涂层面料', priceLabel: '¥85/㎡起', styleTags: ['现代轻奢', '极简侘寂'] }]
].map(([id, name, kind, roomIndex, tone, layout, roomCover, fabricTexture, tags]) => ({
  id, name, roomIndex, room: rooms[roomIndex].label, category: kinds[kind],
  tone, layout, scene: sceneFor({ room: roomIndex, tone, layout }), color: palette[tone].color,
  image: roomCover, roomCover, fabricTexture,
  fabricCrop: { x: 0, y: 0, w: 1, h: 1 },
  ...normalizeSellingTags(tags),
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
  return { ...normalizeSellingTags(product), ...product, ...normalizeSellingTags(product), guide: guides[kind] || guides[4] }
}

function withLocal(local = []) {
  const normalized = (Array.isArray(local) ? local : []).map(item => ({ ...item, ...normalizeSellingTags(item) }))
  return [...normalized.filter(p => p.position !== 1), ...products, ...normalized.filter(p => p.position === 1)]
}

function selectProducts(category, query, items = products, room = allRooms, extra = {}) {
  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean)
  const shading = extra && extra.shading ? extra.shading : allShading
  const style = extra && extra.style ? extra.style : allStyles
  return items.filter(p => {
    if ((category !== '全部' && p.category !== category) || (room !== allRooms && p.room !== room)) return false
    const tags = normalizeSellingTags(p)
    if (shading !== allShading && tags.shadingRate !== shading) return false
    if (style !== allStyles && !tags.styleTags.includes(style)) return false
    const text = [
      p.name, p.id, p.category, p.summary, p.room, p.description,
      tags.shadingRate, tags.materialTag, tags.priceLabel, tags.styleTags.join(' ')
    ].join(' ').toLowerCase()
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

module.exports = {
  SHADING_OPTIONS,
  MATERIAL_OPTIONS,
  STYLE_OPTIONS,
  PRICE_PRESETS,
  allShading,
  allStyles,
  shadingFilters,
  styleFilters,
  normalizeStyleTags,
  normalizeSellingTags,
  products,
  categories,
  allRooms,
  roomFilters,
  describeProduct,
  selectProducts,
  groupProducts,
  getProduct,
  withLocal
}
