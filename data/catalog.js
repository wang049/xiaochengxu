const { kinds, rooms, palette, sceneFor } = require('./curtains.js')

const SHADING_OPTIONS = ['95% 全遮光', '85% 高遮光', '60% 半遮光', '透光窗纱']
const MATERIAL_OPTIONS = ['高精密雪尼尔', '天然棉麻垂感', '细腻柔纱', '防水遮光涂层面料', '绒感记忆定型']
const STYLE_OPTIONS = ['奶油风', '原木风', '现代轻奢', '极简侘寂', '法式复古']
const PRICE_PRESETS = ['¥38/米起', '¥68/米起', '¥78/米起', '¥98/米起', '¥128/米起']

const USAGE_MODES = Object.freeze([
  { id: 'all', label: '全部' },
  { id: 'practical', label: '务实居家' },
  { id: 'business', label: '商务办公' }
])

function normalizeUsageMode(raw) {
  const v = String(raw || '').trim().toLowerCase()
  if (v === 'business' || v === 'both' || v === 'practical') return v
  return 'practical'
}

function matchesUsageMode(itemMode, filterMode = 'all') {
  const filter = String(filterMode || 'all').trim().toLowerCase()
  if (!filter || filter === 'all') return true
  const mode = normalizeUsageMode(itemMode)
  return mode === 'both' || mode === filter
}

const allShading = '不限遮光'
const allStyles = '不限风格'
const shadingFilters = [allShading, ...SHADING_OPTIONS]
const styleFilters = [allStyles, ...STYLE_OPTIONS]

const MAX_CASE_PHOTOS = 6

function normalizeCasePhotos(raw) {
  if (!Array.isArray(raw)) return []
  const seen = new Set()
  const out = []
  for (const item of raw) {
    const src = typeof item === 'string' ? item.trim() : ''
    if (!src || seen.has(src)) continue
    seen.add(src)
    out.push(src)
    if (out.length >= MAX_CASE_PHOTOS) break
  }
  return out
}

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
  ['blackout', '奶咖高精密黑丝遮光帘', 0, 1, 2, 0, '/assets/samples/room-blackout.jpg', '/assets/samples/fabric-blackout.jpg',
    { shadingRate: '95% 全遮光', materialTag: '高精密黑丝雪尼尔', priceLabel: '¥68/米起', styleTags: ['奶油风', '现代轻奢'] },
    ['/assets/samples/room-blackout.jpg', '/assets/samples/room-sheer.jpg'], 'practical', true],
  ['linen', '奶杏生态亚麻蕾丝花边帘', 3, 1, 1, 1, '/assets/samples/room-linen.jpg', '/assets/samples/fabric-linen.jpg',
    { shadingRate: '60% 半遮光', materialTag: '生态亚麻垂感织造', priceLabel: '¥88/米起', styleTags: ['原木风', '奶油风'] },
    ['/assets/samples/room-linen.jpg', '/assets/samples/room-sheer.jpg'], 'practical', true],
  ['sheer', '奶油法式幻影柔光金刚纱', 1, 0, 1, 0, '/assets/samples/room-sheer.jpg', '/assets/samples/fabric-sheer.jpg',
    { shadingRate: '透光窗纱', materialTag: '高支金刚柔光纱', priceLabel: '¥42/米起', styleTags: ['奶油风', '法式复古'] },
    ['/assets/samples/room-sheer.jpg', '/assets/samples/room-linen.jpg'], 'practical', true],
  ['roller', '烟灰米白撞色简约遮光帘', 2, 2, 5, 3, '/assets/samples/room-roller.jpg', '/assets/samples/fabric-roller.jpg',
    { shadingRate: '85% 高遮光', materialTag: '防污涂层面料', priceLabel: '¥85/㎡起', styleTags: ['现代轻奢', '极简侘寂'] },
    ['/assets/samples/room-roller.jpg', '/assets/samples/room-charcoal-tassel.jpg'], 'both', false],
  ['pearl-grey', '珍珠灰银丝滚边高精密帘', 0, 0, 5, 0, '/assets/samples/room-pearl-grey.jpg', '/assets/samples/fabric-pearl-grey.jpg',
    { shadingRate: '95% 全遮光', materialTag: '高精密缎面垂感', priceLabel: '¥98/米起', styleTags: ['现代轻奢', '奶油风'] },
    ['/assets/samples/room-pearl-grey.jpg', '/assets/samples/room-sheer.jpg'], 'practical', true],
  ['silver-velvet', '银灰意式提花压花雪尼尔', 3, 0, 5, 1, '/assets/samples/room-silver-velvet.jpg', '/assets/samples/fabric-silver-velvet.jpg',
    { shadingRate: '85% 高遮光', materialTag: '意式提花雪尼尔', priceLabel: '¥108/米起', styleTags: ['现代轻奢', '极简侘寂'] },
    ['/assets/samples/room-silver-velvet.jpg', '/assets/samples/room-pearl-grey.jpg'], 'practical', false],
  ['charcoal-tassel', '深炭灰重磅丝绒流苏双层帘', 0, 0, 8, 0, '/assets/samples/room-charcoal-tassel.jpg', '/assets/samples/fabric-charcoal-tassel.jpg',
    { shadingRate: '95% 全遮光', materialTag: '重磅羊绒感丝绒', priceLabel: '¥118/米起', styleTags: ['现代轻奢', '极简侘寂'] },
    ['/assets/samples/room-charcoal-tassel.jpg', '/assets/samples/room-roller.jpg'], 'both', false],
  ['mist-silk', '雾灰天丝绒垂感客厅布帘', 3, 3, 5, 1, '/assets/samples/room-mist-silk.jpg', '/assets/samples/fabric-mist-silk.jpg',
    { shadingRate: '85% 高遮光', materialTag: '天丝混纺绒面', priceLabel: '¥92/米起', styleTags: ['奶油风', '现代轻奢'] },
    ['/assets/samples/room-mist-silk.jpg', '/assets/samples/room-sheer.jpg'], 'practical', false],
  ['champagne-button', '香槟米白金扣高精密遮光帘', 0, 0, 1, 0, '/assets/samples/room-champagne-button.jpg', '/assets/samples/fabric-champagne-button.jpg',
    { shadingRate: '95% 全遮光', materialTag: '高精密金丝雪尼尔', priceLabel: '¥98/米起', styleTags: ['现代轻奢', '奶油风'] },
    ['/assets/samples/room-champagne-button.jpg', '/assets/samples/room-sheer.jpg'], 'practical', true],
  ['oatmeal-medallion', '燕麦暖灰高定皮扣雪尼尔帘', 3, 1, 2, 0, '/assets/samples/room-oatmeal-medallion.jpg', '/assets/samples/fabric-oatmeal-medallion.jpg',
    { shadingRate: '85% 高遮光', materialTag: '意式柔绒雪尼尔', priceLabel: '¥105/米起', styleTags: ['奶油风', '现代轻奢'] },
    ['/assets/samples/room-oatmeal-medallion.jpg', '/assets/samples/room-sheer.jpg'], 'practical', false],
  ['smoke-taupe', '烟咖灰重磅记忆定型遮光帘', 0, 1, 5, 0, '/assets/samples/room-smoke-taupe.jpg', '/assets/samples/fabric-smoke-taupe.jpg',
    { shadingRate: '95% 全遮光', materialTag: '重磅黑丝记忆定型', priceLabel: '¥88/米起', styleTags: ['极简侘寂', '现代轻奢'] },
    ['/assets/samples/room-smoke-taupe.jpg', '/assets/samples/room-blackout.jpg'], 'practical', false],
  ['marble-jacquard', '冰川银云纹提花花边双层帘', 3, 0, 5, 1, '/assets/samples/room-marble-jacquard.jpg', '/assets/samples/fabric-marble-jacquard.jpg',
    { shadingRate: '85% 高遮光', materialTag: '意式云纹提花缎面', priceLabel: '¥118/米起', styleTags: ['现代轻奢', '法式复古'] },
    ['/assets/samples/room-marble-jacquard.jpg', '/assets/samples/room-pearl-grey.jpg'], 'practical', false],
  ['ivory-roman-sheer', '象牙白高支柔光幻影窗纱', 1, 3, 1, 0, '/assets/samples/room-ivory-roman-sheer.jpg', '/assets/samples/fabric-ivory-roman-sheer.jpg',
    { shadingRate: '透光窗纱', materialTag: '高支冰丝幻影柔纱', priceLabel: '¥48/米起', styleTags: ['奶油风', '原木风'] },
    ['/assets/samples/room-ivory-roman-sheer.jpg', '/assets/samples/room-sheer.jpg'], 'practical', false]
].map(([id, name, kind, roomIndex, tone, layout, roomCover, fabricTexture, tags, casePhotos, usageMode, isHot]) => ({
  id, name, roomIndex, room: rooms[roomIndex].label, category: kinds[kind],
  tone, layout, scene: sceneFor({ room: roomIndex, tone, layout }), color: palette[tone].color,
  image: roomCover, roomCover, fabricTexture,
  tryonClosed: '/assets/tryon/' + id + '-closed.jpg',
  tryonOpen: '/assets/tryon/' + id + '-open.jpg',
  fabricCrop: { x: 0, y: 0, w: 1, h: 1 },
  usageMode: normalizeUsageMode(usageMode),
  isHot: Boolean(isHot),
  casePhotos: normalizeCasePhotos(casePhotos),
  ...normalizeSellingTags(tags),
  summary: '窗景实拍 · ' + rooms[roomIndex].label
}))

const WHOLE_HOUSE_PACKAGES = Object.freeze([
  {
    id: 'cream-3b2l',
    title: '奶油风三居光影搭配笔记',
    subtitle: '客厅柔纱采光 + 主次卧高遮光安睡',
    styleTag: '奶油风',
    usageMode: 'practical',
    priceRange: '¥3,280 起',
    highlight: '暖白柔纱与奶咖遮光帘层次过渡，白天柔和、夜间静谧',
    cover: '/assets/samples/room-sheer.jpg',
    rooms: [
      { room: '客厅落地窗', productId: 'sheer', note: '奶油法式幻影柔光金刚纱，白天柔光通透' },
      { room: '主卧飘窗', productId: 'blackout', note: '奶咖高精密黑丝遮光帘，95% 全遮光安睡' },
      { room: '次卧 / 阳台', productId: 'linen', note: '奶杏生态亚麻蕾丝花边帘，垂感自然清新耐看' }
    ]
  },
  {
    id: 'wood-blackout',
    title: '原木风自然肌理光影组合',
    subtitle: '生态亚麻肌理 + 书房简约遮光帘，质感统一',
    styleTag: '原木风',
    usageMode: 'practical',
    priceRange: '¥2,680 起',
    highlight: '亚麻自然织纹呼应原木色调，兼顾采光与书房防眩光',
    cover: '/assets/samples/room-linen.jpg',
    rooms: [
      { room: '客厅', productId: 'linen', note: '奶杏生态亚麻半遮光，呼应原木家具暖调' },
      { room: '主卧', productId: 'blackout', note: '奶咖高精密全遮光，夜间光线静谧柔和' },
      { room: '书房平窗', productId: 'roller', note: '烟灰米白撞色简约遮光帘，利落防眩光不占地' }
    ]
  },
  {
    id: 'cozy-2b1l',
    title: '小户型轻盈透光窗景记录',
    subtitle: '小空间显高思路 · 暖系浅调不压抑',
    styleTag: '极简轻奢',
    usageMode: 'practical',
    priceRange: '¥1,890 起',
    highlight: '浅色柔纱拉伸空间纵深感，适合日常采光与窗景欣赏',
    cover: '/assets/samples/room-blackout.jpg',
    rooms: [
      { room: '客厅', productId: 'sheer', note: '单层或双层柔纱，视觉拉伸层高' },
      { room: '主卧', productId: 'blackout', note: '奶咖高精密遮光，夜灯下温润柔和' },
      { room: '书房 / 飘窗', productId: 'roller', note: '防污耐用易打理，利落显大' }
    ]
  },
  {
    id: 'office-antiglare',
    title: '书房 / 办公空间防眩光记录',
    subtitle: '玻璃幕墙防眩光卷帘 + 静谧遮光布艺搭配',
    styleTag: '极简办公',
    usageMode: 'business',
    priceRange: '¥4,580 起',
    highlight: '高遮光防眩光与柔光窗纱结合，记录高效办公光影氛围',
    cover: '/assets/samples/room-roller.jpg',
    rooms: [
      { room: '高层采光区', productId: 'roller', note: '85% 高遮光卷帘，阻隔强光反光不占通道' },
      { room: '影音 / 会议区', productId: 'blackout', note: '95% 全遮光垂感布帘，画面清晰不反光' },
      { room: '阅读 / 接待区', productId: 'sheer', note: '挑高柔纱柔和采光，兼顾通透感与静谧氛围' }
    ]
  }
])

function resolvePackages(allProducts = products, usageMode = 'all') {
  const byId = new Map()
  for (const p of (Array.isArray(allProducts) ? allProducts : [])) {
    if (p && p.id) byId.set(p.id, p)
  }
  return WHOLE_HOUSE_PACKAGES
    .filter(pkg => matchesUsageMode(pkg.usageMode, usageMode))
    .map(pkg => ({
      ...pkg,
      usageMode: normalizeUsageMode(pkg.usageMode),
      rooms: pkg.rooms.map(r => {
        const p = byId.get(r.productId) || null
        return {
          ...r,
          productName: p ? p.name : '推荐款式',
          productPrice: p ? (p.priceLabel || '到店享定制价') : '',
          productCover: p ? (p.roomCover || p.image || '') : pkg.cover,
          productShading: p ? (p.shadingRate || '') : ''
        }
      })
    }))
}

const HOT_CATEGORY = '热门'
const categories = ['全部', HOT_CATEGORY, '遮光帘', '布艺帘', '纱帘', '卷帘 / 百叶']
const CATEGORY_SHOWCASE = Object.freeze([
  { category: '遮光帘', title: '遮光布帘', sub: '高精密全遮光' },
  { category: '布艺帘', title: '棉麻雪尼尔', sub: '垂感肌理布艺' },
  { category: '纱帘', title: '透光窗纱', sub: '柔光漫射层次' },
  { category: '卷帘 / 百叶', title: '简约卷帘', sub: '利落防眩光' }
])
const allRooms = '不限房间'
const roomFilters = [allRooms, ...rooms.map(room => room.label)]
const guides = [
  '高密遮光布艺可有效柔化强光，营造静谧舒适的室内光影氛围。',
  '轻盈透光窗纱能让白天自然光更柔和，夜间常与遮光布帘双层搭配。',
  '简约卷帘与百叶线条利落不占地，适合书房、飘窗等清爽空间记录。',
  '棉麻与雪尼尔布艺重在自然肌理与垂坠光泽，不同光线下色泽略有层次变化。',
  '日常窗景与布艺光影记录，可自由标注空间、遮光与材质笔记。'
]

function describeProduct(product) {
  const kind = kinds.indexOf(product.category)
  return {
    ...normalizeSellingTags(product),
    ...product,
    ...normalizeSellingTags(product),
    usageMode: normalizeUsageMode(product.usageMode),
    casePhotos: normalizeCasePhotos(product.casePhotos),
    guide: guides[kind] || guides[4]
  }
}

function withLocal(local = []) {
  const normalized = (Array.isArray(local) ? local : []).map(item => ({
    ...item,
    ...normalizeSellingTags(item),
    usageMode: normalizeUsageMode(item.usageMode),
    casePhotos: normalizeCasePhotos(item.casePhotos)
  }))
  return [...normalized.filter(p => p.position !== 1), ...products, ...normalized.filter(p => p.position === 1)]
}

function selectProducts(category, query, items = products, room = allRooms, extra = {}) {
  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean)
  const shading = extra && extra.shading ? extra.shading : allShading
  const style = extra && extra.style ? extra.style : allStyles
  const usageMode = extra && extra.usageMode ? extra.usageMode : 'all'
  return items.filter(p => {
    if (!matchesUsageMode(p.usageMode, usageMode)) return false
    if (category === HOT_CATEGORY) {
      if (!p.isHot) return false
    } else if (category !== '全部' && p.category !== category) {
      return false
    }
    if (room !== allRooms && p.room !== room) return false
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
  MAX_CASE_PHOTOS,
  SHADING_OPTIONS,
  MATERIAL_OPTIONS,
  STYLE_OPTIONS,
  PRICE_PRESETS,
  USAGE_MODES,
  WHOLE_HOUSE_PACKAGES,
  allShading,
  allStyles,
  shadingFilters,
  styleFilters,
  normalizeUsageMode,
  matchesUsageMode,
  normalizeCasePhotos,
  normalizeStyleTags,
  normalizeSellingTags,
  resolvePackages,
  HOT_CATEGORY,
  CATEGORY_SHOWCASE,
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
