const kinds = ['遮光帘', '纱帘', '卷帘 / 百叶', '布艺帘', '待分类']
const rooms = [
  { label: '客厅', wall: '#e9dbc8', floor: '#c6a786' },
  { label: '卧室', wall: '#e6d9df', floor: '#b8a0a8' },
  { label: '书房', wall: '#ccdacf', floor: '#aaac91' },
  { label: '阳台', wall: '#eadfc5', floor: '#d2bd97' }
]
const WINDOW_SCENE_GROUPS = Object.freeze([
  { id: 'practical', label: '务实居家' },
  { id: 'business', label: '商务办公' }
])

const windowScenes = [
  {
    id: 'living_floor',
    label: '客厅落地窗',
    shortLabel: '落地窗',
    sceneGroup: 'practical',
    sceneVariant: 'living',
    bgImage: '/assets/scenes/scene-living.jpg',
    roomIndex: 0,
    wall: '#ebe0d0',
    wallAccent: '#dfd1bc',
    floor: '#c8ab8a',
    floorAccent: '#b2916e',
    frameColor: '#f7f1e8',
    mullionColor: '#efe6d8',
    sillColor: '#e6d8c5',
    sillSideColor: '#cfbda7',
    windowRect: { x: 0.21, y: 0.10, w: 0.58, h: 0.76 },
    floorY: 0.87,
    curtainTop: 0.088,
    curtainBottom: 0.875,
    sheerTop: 0.095,
    sheerBottom: 0.862,
    trackY: 0.082,
    hasSill: false,
    isBay: false,
    mullionRatios: [0.33, 0.67]
  },
  {
    id: 'bedroom_bay',
    label: '卧室飘窗',
    shortLabel: '飘窗',
    sceneGroup: 'practical',
    sceneVariant: 'bedroom',
    bgImage: '/assets/scenes/scene-bedroom.jpg',
    roomIndex: 1,
    wall: '#e8dce0',
    wallAccent: '#dacad0',
    floor: '#bca5ab',
    floorAccent: '#a58c93',
    frameColor: '#faf5ef',
    mullionColor: '#f0e7dc',
    sillColor: '#efe7dd',
    sillSideColor: '#d4c6b8',
    windowRect: { x: 0.23, y: 0.12, w: 0.54, h: 0.62 },
    floorY: 0.86,
    sillTopY: 0.74,
    sillBottomY: 0.84,
    curtainTop: 0.095,
    curtainBottom: 0.745,
    sheerTop: 0.102,
    sheerBottom: 0.735,
    trackY: 0.088,
    hasSill: true,
    isBay: true,
    mullionRatios: [0.24, 0.76]
  },
  {
    id: 'study_casement',
    label: '书房平窗',
    shortLabel: '平窗',
    sceneGroup: 'practical',
    sceneVariant: 'study',
    bgImage: '/assets/scenes/scene-bedroom.jpg',
    roomIndex: 2,
    wall: '#d3dfd5',
    wallAccent: '#c3d2c6',
    floor: '#b1b098',
    floorAccent: '#99987e',
    frameColor: '#f6f2ea',
    mullionColor: '#e9e2d6',
    sillColor: '#e4dacb',
    sillSideColor: '#c9bca9',
    windowRect: { x: 0.27, y: 0.15, w: 0.46, h: 0.43 },
    floorY: 0.82,
    sillTopY: 0.58,
    sillBottomY: 0.625,
    curtainTop: 0.095,
    curtainBottom: 0.78,
    sheerTop: 0.115,
    sheerBottom: 0.615,
    trackY: 0.092,
    hasSill: true,
    isBay: false,
    mullionRatios: [0.5]
  },
  {
    id: 'custom_photo',
    label: '自家窗户',
    shortLabel: '自家窗',
    sceneGroup: 'practical',
    sceneVariant: 'custom',
    roomIndex: 0,
    isCustomPhoto: true,
    wall: '#ebe0d0',
    wallAccent: '#dfd1bc',
    floor: '#c8ab8a',
    floorAccent: '#b2916e',
    frameColor: '#f7f1e8',
    mullionColor: '#efe6d8',
    sillColor: '#e6d8c5',
    sillSideColor: '#cfbda7',
    windowRect: { x: 0.18, y: 0.12, w: 0.64, h: 0.72 },
    floorY: 0.84,
    curtainTop: 0.10,
    curtainBottom: 0.84,
    sheerTop: 0.11,
    sheerBottom: 0.82,
    trackY: 0.088,
    hasSill: false,
    isBay: false,
    mullionRatios: [0.5]
  },
  {
    id: 'office_curtainwall',
    label: '高层幕墙办公室',
    shortLabel: '幕墙办公',
    sceneGroup: 'business',
    sceneVariant: 'office',
    bgImage: '/assets/scenes/scene-office.jpg',
    roomIndex: 2,
    wall: '#dfe4ea',
    wallAccent: '#cfd6df',
    floor: '#8e96a0',
    floorAccent: '#767f8a',
    frameColor: '#48525e',
    mullionColor: '#5c6673',
    sillColor: '#c9d0d8',
    sillSideColor: '#aeb7c2',
    windowRect: { x: 0.16, y: 0.12, w: 0.68, h: 0.68 },
    floorY: 0.80,
    curtainTop: 0.095,
    curtainBottom: 0.82,
    sheerTop: 0.105,
    sheerBottom: 0.80,
    trackY: 0.082,
    hasSill: false,
    isBay: false,
    mullionRatios: [0.22, 0.44, 0.66, 0.84]
  },
  {
    id: 'meeting_room',
    label: '商务会议室',
    shortLabel: '会议室',
    sceneGroup: 'business',
    sceneVariant: 'meeting',
    bgImage: '/assets/scenes/scene-office.jpg',
    roomIndex: 2,
    wall: '#e4e7eb',
    wallAccent: '#d4d9e0',
    floor: '#9a9690',
    floorAccent: '#827e78',
    frameColor: '#545b64',
    mullionColor: '#69717c',
    sillColor: '#d7dbe0',
    sillSideColor: '#bfc5cd',
    windowRect: { x: 0.18, y: 0.14, w: 0.64, h: 0.48 },
    floorY: 0.78,
    sillTopY: 0.62,
    sillBottomY: 0.655,
    curtainTop: 0.10,
    curtainBottom: 0.74,
    sheerTop: 0.11,
    sheerBottom: 0.64,
    trackY: 0.088,
    hasSill: true,
    isBay: false,
    mullionRatios: [0.33, 0.67]
  },
  {
    id: 'hotel_lobby',
    label: '酒店接待厅',
    shortLabel: '接待厅',
    sceneGroup: 'business',
    sceneVariant: 'hotel',
    bgImage: '/assets/scenes/scene-living.jpg',
    roomIndex: 0,
    wall: '#e3ddd4',
    wallAccent: '#d3cabf',
    floor: '#b5aca0',
    floorAccent: '#9b9184',
    frameColor: '#63594f',
    mullionColor: '#7a6f64',
    sillColor: '#d8d0c4',
    sillSideColor: '#bfb5a7',
    windowRect: { x: 0.17, y: 0.11, w: 0.66, h: 0.71 },
    floorY: 0.82,
    curtainTop: 0.088,
    curtainBottom: 0.86,
    sheerTop: 0.098,
    sheerBottom: 0.84,
    trackY: 0.076,
    hasSill: false,
    isBay: false,
    mullionRatios: [0.25, 0.5, 0.75]
  }
]

const CUSTOM_WINDOW_PRESETS = Object.freeze([
  { key: 'floor', label: '整墙落地', rect: { x: 0.12, y: 0.08, w: 0.76, h: 0.82 } },
  { key: 'bay', label: '居中飘窗', rect: { x: 0.18, y: 0.14, w: 0.64, h: 0.56 } },
  { key: 'casement', label: '标准平窗', rect: { x: 0.22, y: 0.16, w: 0.56, h: 0.52 } }
])

function normalizeWindowRect(raw) {
  const src = raw && typeof raw === 'object' ? raw : CUSTOM_WINDOW_PRESETS[0].rect
  const num = (v, fb) => Number.isFinite(Number(v)) ? Number(v) : fb
  const w = Math.min(0.94, Math.max(0.24, num(src.w, 0.76)))
  const h = Math.min(0.92, Math.max(0.24, num(src.h, 0.82)))
  const x = Math.min(Math.max(0.02, 0.98 - w), Math.max(0.02, num(src.x, (1 - w) / 2)))
  const y = Math.min(Math.max(0.04, 0.96 - h), Math.max(0.04, num(src.y, 0.08)))
  return {
    x: Number(x.toFixed(3)),
    y: Number(y.toFixed(3)),
    w: Number(w.toFixed(3)),
    h: Number(h.toFixed(3))
  }
}
const lightingModes = [
  {
    id: 'daylight',
    label: '自然日光',
    shortLabel: '日光',
    skyStops: ['#b9cfdc', '#ecf2ea', '#a8b79b'],
    windowGlow: 'rgba(255, 253, 245, 0.72)',
    wallShade: 'rgba(64, 49, 37, 0.16)',
    ambientWash: 'rgba(248, 251, 255, 0.05)',
    sunbeamColor: 'rgba(255, 252, 240, 0.14)',
    lightDir: { x: 0.52, z: 0.85 },
    curtainBrightTint: [255, 250, 238],
    curtainBrightScale: 0.16,
    curtainShadowTint: [24, 18, 14],
    curtainShadowScale: 0.34,
    curtainAmbientDarken: 0,
    sheerBacklight: 'rgba(255, 254, 248, 0.52)',
    sheerOpacityScale: 1,
    castShadowAlpha: 0.24,
    lampGlow: 0
  },
  {
    id: 'afternoon',
    label: '暖阳午后',
    shortLabel: '午后',
    skyStops: ['#e7be89', '#fae2b8', '#c79c6d'],
    windowGlow: 'rgba(255, 224, 168, 0.78)',
    wallShade: 'rgba(84, 52, 30, 0.22)',
    ambientWash: 'rgba(255, 196, 118, 0.13)',
    sunbeamColor: 'rgba(255, 214, 142, 0.24)',
    lightDir: { x: 0.74, z: 0.67 },
    curtainBrightTint: [255, 228, 178],
    curtainBrightScale: 0.24,
    curtainShadowTint: [52, 30, 18],
    curtainShadowScale: 0.40,
    curtainAmbientDarken: 0.04,
    sheerBacklight: 'rgba(255, 234, 186, 0.64)',
    sheerOpacityScale: 1.05,
    castShadowAlpha: 0.31,
    lampGlow: 0
  },
  {
    id: 'night',
    label: '夜间开灯',
    shortLabel: '夜间',
    skyStops: ['#182235', '#25344f', '#1c2538'],
    windowGlow: 'rgba(255, 214, 150, 0.34)',
    wallShade: 'rgba(24, 20, 26, 0.44)',
    ambientWash: 'rgba(255, 198, 120, 0.09)',
    sunbeamColor: 'rgba(255, 212, 148, 0)',
    lightDir: { x: -0.18, z: 0.98 },
    curtainBrightTint: [255, 222, 168],
    curtainBrightScale: 0.15,
    curtainShadowTint: [18, 14, 22],
    curtainShadowScale: 0.50,
    curtainAmbientDarken: 0.22,
    sheerBacklight: 'rgba(72, 92, 128, 0.16)',
    sheerOpacityScale: 0.78,
    castShadowAlpha: 0.36,
    lampGlow: 0.68
  }
]
function defaultWindowSceneForRoom(roomIndex) {
  if (roomIndex === 1) return 1
  if (roomIndex === 2) return 2
  return 0
}
function defaultWindowSceneForProduct(product) {
  if (product && (product.usageMode === 'business' || (product.usageMode === 'both' && /卷帘|百叶/.test(String(product.category || ''))))) {
    const idx = windowScenes.findIndex(item => item.sceneGroup === 'business')
    if (idx >= 0) return idx
  }
  return defaultWindowSceneForRoom(product ? product.roomIndex : 0)
}
const mountStyles = [
  { id: 'hidden_track', label: '暗轨韩褶', shortLabel: '暗轨韩褶', isRoller: false },
  { id: 'roman_rod', label: '罗马杆打孔', shortLabel: '罗马杆', isRoller: false },
  { id: 'electric_roller', label: '电动卷帘盒', shortLabel: '电动卷帘', isRoller: true }
]
const spliceModes = [
  { id: 'solid', label: '纯色整布' },
  { id: 'top_bottom', label: '上下拼色' },
  { id: 'left_right', label: '左右拼边' }
]
const spliceColors = [
  { label: '暖米白', color: '#ede5d8' },
  { label: '深咖棕', color: '#6b5040' },
  { label: '雾灰蓝', color: '#5c7285' },
  { label: '墨炭灰', color: '#3e4249' },
  { label: '橄榄灰', color: '#6c7968' }
]
function parseShadingRate(shadingRate, category = '') {
  const raw = String(shadingRate || '').trim()
  const match = raw.match(/(\d{1,3})\s*%/)
  if (match) {
    const pct = Number(match[1])
    if (Number.isFinite(pct) && pct > 0) {
      return Number(Math.min(0.98, Math.max(0.15, pct / 100)).toFixed(2))
    }
  }
  if (/全遮/.test(raw)) return 0.95
  if (/高遮/.test(raw)) return 0.85
  if (/半遮/.test(raw)) return 0.60
  if (/纱|透光/.test(raw) || String(category || '') === '纱帘') return 0.25
  return 0.85
}
function isRollerMode({ category = '', mountStyle = 0 } = {}) {
  const ms = typeof mountStyle === 'string'
    ? mountStyles.find(item => item.id === mountStyle)
    : mountStyles[Number(mountStyle) || 0]
  if (ms && ms.isRoller) return true
  return /卷帘|百叶/.test(String(category || ''))
}
const palette = [
  { label: '原布本色', color: '#e6dccd', isOriginal: true },
  { label: '燕麦白', color: '#ded2bc' },
  { label: '奶咖', color: '#a8785a' },
  { label: '鼠尾草绿', color: '#77917d' },
  { label: '雾霾蓝', color: '#6a859e' },
  { label: '暖灰', color: '#8d867e' },
  { label: '深咖', color: '#5a4134' },
  { label: '复古粉', color: '#b97d87' },
  { label: '炭灰', color: '#4b4d54' }
]
const patterns = ['素色', '细条纹', '波点', '格纹']
const layouts = ['双开', '靠左', '靠右', '整幅']
const layerModes = [
  { label: '布帘 + 窗纱', fabric: true, sheer: true },
  { label: '只看布帘', fabric: true, sheer: false },
  { label: '只看窗纱', fabric: false, sheer: true }
]
const sheerTones = [
  { label: '柔白', color: 'rgba(255,251,245,.71)' },
  { label: '暖米', color: 'rgba(240,220,188,.69)' },
  { label: '浅灰', color: 'rgba(202,210,211,.67)' }
]
const sheerStyles = [
  { label: '轻透素纱', texture: 'plain' },
  { label: '竖纹纱', texture: 'stripe' },
  { label: '细织纱', texture: 'woven' }
]
const combinations = [
  { label: '奶咖 + 柔白', tone: 2, pattern: 0, sheerTone: 0, sheerStyle: 0 },
  { label: '雾蓝 + 浅灰', tone: 4, pattern: 1, sheerTone: 2, sheerStyle: 1 },
  { label: '燕麦 + 暖米', tone: 1, pattern: 0, sheerTone: 1, sheerStyle: 2 }
]
const positions = ['展厅前排', '展厅后排']
function classify(name) {
  const text = String(name || '')
  const kind = /百叶|卷帘|蜂巢|斑马帘/.test(text) ? 2
    : /纱帘|窗纱|梦幻纱|透光纱/.test(text) ? 1
    : /遮光|全遮|半遮/.test(text) ? 0
    : /布艺|棉麻|绒布|亚麻|提花|雪尼尔/.test(text) ? 3 : 4
  const room = /阳台|飘窗/.test(text) ? 3 : /书房/.test(text) ? 2 : /卧室|儿童房/.test(text) ? 1
    : /客厅/.test(text) ? 0 : [1, 0, 2, 0, 0][kind]
  return { kind, room }
}
function normalizeScheme(value = {}) {
  value = value || {}
  const index = (n, list, fallback = 0) => Number.isInteger(n) && n >= 0 && n < list.length ? n : fallback
  const room = index(value.room, rooms)
  const fallbackWindowScene = value.windowScene === undefined ? defaultWindowSceneForRoom(room) : 0
  const out = {
    room,
    windowScene: index(value.windowScene, windowScenes, fallbackWindowScene),
    lighting: index(value.lighting, lightingModes, 0),
    tone: index(value.tone, palette),
    pattern: index(value.pattern, patterns), layout: index(value.layout, layouts),
    layerMode: index(value.layerMode, layerModes),
    sheerTone: index(value.sheerTone, sheerTones), sheerStyle: index(value.sheerStyle, sheerStyles),
    opening: Number.isInteger(value.opening) ? Math.min(80, Math.max(0, value.opening)) : 36
  }
  if (value.mountStyle !== undefined) out.mountStyle = index(value.mountStyle, mountStyles, 0)
  if (value.spliceMode !== undefined) out.spliceMode = index(value.spliceMode, spliceModes, 0)
  if (value.spliceColor !== undefined) out.spliceColor = index(value.spliceColor, spliceColors, 1)
  if (typeof value.sheerProductId === 'string' && value.sheerProductId.trim()) {
    out.sheerProductId = value.sheerProductId.trim().slice(0, 48)
  }
  return out
}
function pairSceneFor(value) {
  const scheme = normalizeScheme(value)
  const mode = layerModes[scheme.layerMode]
  const mount = mountStyles[scheme.mountStyle || 0] || mountStyles[0]
  const splice = spliceModes[scheme.spliceMode || 0] || spliceModes[0]
  const spliceCol = spliceColors[scheme.spliceColor !== undefined ? scheme.spliceColor : 1] || spliceColors[1]
  const toneItem = palette[scheme.tone] || palette[0]
  return {
    ...sceneFor(scheme),
    isOriginalTone: !!toneItem.isOriginal,
    toneLabel: toneItem.label,
    windowScene: windowScenes[scheme.windowScene],
    lighting: lightingModes[scheme.lighting],
    fabric: mode.fabric, sheer: mode.sheer,
    sheerColor: sheerTones[scheme.sheerTone].color,
    sheerTexture: sheerStyles[scheme.sheerStyle].texture,
    sheerProductId: scheme.sheerProductId || '',
    mountStyle: mount.id,
    mountStyleLabel: mount.label,
    spliceMode: splice.id,
    spliceColor: spliceCol.color,
    layout: scheme.layout
  }
}
function sceneFor(value) {
  const s = normalizeScheme(value)
  const width = 68 * (100 - s.opening) / 100
  return { room: rooms[s.room], color: palette[s.tone].color, pattern: s.pattern,
    left: s.layout === 0 ? width / 2 : s.layout === 2 ? 0 : s.layout === 3 ? 68 : width,
    right: s.layout === 0 ? width / 2 : s.layout === 2 ? width : 0 }
}
module.exports = {
  kinds, rooms, WINDOW_SCENE_GROUPS, windowScenes, CUSTOM_WINDOW_PRESETS, normalizeWindowRect,
  lightingModes, defaultWindowSceneForRoom, defaultWindowSceneForProduct,
  mountStyles, spliceModes, spliceColors, parseShadingRate, isRollerMode,
  palette, patterns, layouts, positions, layerModes, sheerTones, sheerStyles, combinations,
  classify, normalizeScheme, sceneFor, pairSceneFor
}
