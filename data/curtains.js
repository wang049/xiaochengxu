const kinds = ['遮光帘', '纱帘', '卷帘 / 百叶', '布艺帘', '待分类']
const rooms = [
  { label: '客厅', wall: '#e9dbc8', floor: '#c6a786' },
  { label: '卧室', wall: '#e6d9df', floor: '#b8a0a8' },
  { label: '书房', wall: '#ccdacf', floor: '#aaac91' },
  { label: '阳台', wall: '#eadfc5', floor: '#d2bd97' }
]
const palette = [
  { label: '燕麦白', color: '#ded2bc' }, { label: '奶咖', color: '#a8785a' },
  { label: '鼠尾草绿', color: '#77917d' }, { label: '雾霾蓝', color: '#6a859e' },
  { label: '复古粉', color: '#b97d87' }, { label: '炭灰', color: '#55555d' }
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
  { label: '奶咖 + 柔白', tone: 1, pattern: 0, sheerTone: 0, sheerStyle: 0 },
  { label: '雾蓝 + 浅灰', tone: 3, pattern: 1, sheerTone: 2, sheerStyle: 1 },
  { label: '燕麦 + 暖米', tone: 0, pattern: 0, sheerTone: 1, sheerStyle: 2 }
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
  const index = (n, list) => Number.isInteger(n) && n >= 0 && n < list.length ? n : 0
  return {
    room: index(value.room, rooms), tone: index(value.tone, palette),
    pattern: index(value.pattern, patterns), layout: index(value.layout, layouts),
    layerMode: index(value.layerMode, layerModes),
    sheerTone: index(value.sheerTone, sheerTones), sheerStyle: index(value.sheerStyle, sheerStyles),
    opening: Number.isInteger(value.opening) ? Math.min(80, Math.max(0, value.opening)) : 36
  }
}
function pairSceneFor(value) {
  const scheme = normalizeScheme(value)
  const mode = layerModes[scheme.layerMode]
  return {
    ...sceneFor(scheme), fabric: mode.fabric, sheer: mode.sheer,
    sheerColor: sheerTones[scheme.sheerTone].color,
    sheerTexture: sheerStyles[scheme.sheerStyle].texture
  }
}
function sceneFor(value) {
  const s = normalizeScheme(value)
  const width = 68 * (100 - s.opening) / 100
  return { room: rooms[s.room], color: palette[s.tone].color, pattern: s.pattern,
    left: s.layout === 0 ? width / 2 : s.layout === 2 ? 0 : s.layout === 3 ? 68 : width,
    right: s.layout === 0 ? width / 2 : s.layout === 2 ? width : 0 }
}
module.exports = { kinds, rooms, palette, patterns, layouts, positions, layerModes, sheerTones, sheerStyles, combinations, classify, normalizeScheme, sceneFor, pairSceneFor }
