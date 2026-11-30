const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { products, categories, allRooms, roomFilters, selectProducts, groupProducts } = require('../data/catalog')
const { classify, sceneFor, pairSceneFor, normalizeScheme } = require('../data/curtains')
const { readProducts, getScheme } = require('../data/local')

const storage = new Map()
const files = new Set()
const nav = []
const toasts = []
let failWrites = false
global.wx = {
  env: { USER_DATA_PATH: '/saved' },
  getStorageSync: key => structuredClone(storage.get(key)),
  setStorageSync(key, value) {
    if (failWrites) throw Error('quota')
    storage.set(key, structuredClone(value))
  },
  getFileSystemManager: () => ({
    copyFile({ srcPath, destPath, success }) {
      assert.match(srcPath, /^\/sample-(image|video)/)
      files.add(destPath)
      success()
    },
    unlink: ({ filePath }) => files.delete(filePath)
  }),
  chooseMedia({ mediaType, success, complete }) {
    const type = mediaType[0]
    success({ tempFiles: [{ tempFilePath: '/sample-' + type + (type === 'image' ? '.jpg' : '.mp4'), size: 1000 }] })
    complete()
  },
  redirectTo: ({ url }) => nav.push(url),
  navigateBack: () => nav.push('back'),
  reLaunch: ({ url }) => nav.push(url),
  showToast: ({ title }) => toasts.push(title),
  showModal: ({ success }) => success({ confirm: true })
}
global.getCurrentPages = () => [{}, {}]
let definition
global.Page = config => { definition = config }
function load(name, args = {}) {
  const path = require.resolve('../pages/' + name + '/index')
  delete require.cache[path]
  require(path)
  const page = { ...definition, data: structuredClone(definition.data), setData(patch) { Object.assign(this.data, patch) } }
  if (page.onLoad) page.onLoad(args)
  if (page.onShow) page.onShow()
  return page
}
const event = (value, dataset = {}) => ({ detail: { value }, currentTarget: { dataset } })

async function main() {
  const root = path.resolve(__dirname, '..')
  const project = require('../project.config.json')
  const miniRoot = path.resolve(root, project.miniprogramRoot || '.')
  const app = JSON.parse(fs.readFileSync(path.join(miniRoot, 'app.json'), 'utf8'))
  for (const pagePath of app.pages) {
    for (const ext of ['js', 'json', 'wxml', 'wxss']) {
      const file = path.join(miniRoot, `${pagePath}.${ext}`)
      assert.ok(fs.existsSync(file) && fs.statSync(file).isFile(), `Missing page file: ${pagePath}.${ext}`)
      if (ext === 'json') {
        const pageConfig = JSON.parse(fs.readFileSync(file, 'utf8'))
        assert.ok(pageConfig && typeof pageConfig === 'object' && !Array.isArray(pageConfig),
          `Page configuration must be a JSON object: ${pagePath}.json`)
      }
    }
  }
  assert.equal(new Set(products.map(p => p.id)).size, products.length)
  assert.deepEqual(classify('卧室半遮光帘'), { kind: 0, room: 1 })
  assert.deepEqual(classify('大窗新款'), { kind: 4, room: 0 })
  assert.deepEqual(classify('阳台百叶'), { kind: 2, room: 3 })
  assert.deepEqual(classify('客厅纱帘'), { kind: 1, room: 0 })
  assert.deepEqual(classify('书房棉麻帘'), { kind: 3, room: 2 })
  assert.deepEqual(selectProducts('全部', ' SHEER ').map(p => p.id), ['sheer'])
  assert.deepEqual(selectProducts('遮光帘', '书房'), [])
  assert.deepEqual(groupProducts([]), [])
  assert.deepEqual(selectProducts('全部', '奶咖 卧室', products, '卧室').map(p => p.id), ['blackout'])
  assert.deepEqual(selectProducts('遮光帘', '奶咖', products, '客厅'), [])
  assert.equal(roomFilters[0], allRooms)
  assert.equal(sceneFor({ opening: 0 }).left, 34)
  assert.ok(sceneFor({ opening: 80 }).left < 7)
  assert.equal(sceneFor({ layout: 1 }).right, 0)
  assert.equal(sceneFor({ layout: 2 }).left, 0)
  assert.equal(sceneFor({ layout: 3 }).left, 68)
  assert.equal(normalizeScheme({ tone: 99, opening: 200 }).opening, 80)

  const catalog = load('catalog')
  assert.deepEqual(catalog.data.categories, categories)
  assert.equal(catalog.data.showRooms, false)
  catalog.toggleRooms()
  assert.equal(catalog.data.showRooms, true)
  catalog.toggleRooms()
  const catalogMarkup = fs.readFileSync(path.join(miniRoot, 'pages/catalog/index.wxml'), 'utf8')
  assert.ok(catalogMarkup.indexOf('category-grid') < catalogMarkup.indexOf('class="grid"'))
  const detailMarkup = fs.readFileSync(path.join(miniRoot, 'pages/detail/index.wxml'), 'utf8')
  assert.match(detailMarkup, /class="preview-dock"[\s\S]+<template is="pairScene"[\s\S]+<scroll-view[\s\S]+data-field="layout"[\s\S]+<\/scroll-view>/)
  const sceneMarkup = fs.readFileSync(path.join(miniRoot, 'templates/pair-scene.wxml'), 'utf8')
  assert.equal((sceneMarkup.match(/binderror="onTextureError"/g) || []).length, 2)
  const editor = load('editor')
  await editor.save()
  assert.equal(toasts.pop(), '请填写窗帘名称')
  editor.onName(event('卧室蓝色遮光帘'))
  await editor.save()
  assert.equal(toasts.pop(), '请先选择照片或视频')
  editor.onDescription(event('  本机测试用商品介绍  '))
  editor.pickMedia(event(null, { type: 'image' }))
  editor.pickMedia(event(null, { type: 'image', slot: 'texture' }))
  assert.equal(editor.data.preview, '/sample-image.jpg')
  assert.equal(editor.data.fabricTexture, '/sample-image.jpg')
  failWrites = true
  await editor.save()
  assert.equal(files.size, 0)
  assert.equal(readProducts().length, 0)
  assert.equal(editor.data.saving, false)
  failWrites = false
  await editor.save()
  const [photo] = readProducts()
  assert.equal(photo.category, '遮光帘')
  assert.equal(photo.room, '卧室')
  assert.equal(photo.description, '本机测试用商品介绍')
  assert.equal(photo.mediaType, 'image')
  assert.match(photo.image, /^\/saved\/curtain-.*\.jpg$/)
  assert.match(nav.at(-1), new RegExp(photo.id + '$'))
  assert.match(photo.fabricTexture, /^\/saved\/curtain-.*\.jpg$/)
  assert.notEqual(photo.image, photo.fabricTexture)
  assert.equal(files.size, 2)

  catalog.onShow()
  assert.equal(catalog.data.items[0].id, photo.id)
  catalog.onSearch(event('卧室蓝色'))
  catalog.onMode(event(null, { mode: 'index' }))
  assert.equal(catalog.data.query, '卧室蓝色')
  assert.deepEqual(catalog.data.groups.map(g => g.category), ['遮光帘'])
  catalog.onCategory(event(null, { category: '纱帘' }))
  assert.equal(catalog.data.items.length, 0)
  catalog.onRoom(event(null, { room: '客厅' }))
  assert.equal(catalog.data.items.length, 0)
  catalog.clearFilters()
  assert.equal(catalog.data.room, allRooms)
  assert.equal(catalog.data.query, '')
  catalog.onSearch(event('卧室 商品介绍'))
  assert.deepEqual(catalog.data.items.map(p => p.id), [photo.id])
  catalog.clearFilters()
  assert.equal(catalog.data.mode, 'index')

  const detail = load('detail', { id: photo.id })
  assert.equal(detail.data.scheme.room, 1)
  assert.match(detail.data.product.guide, /以商品实测为准/)
  assert.equal(detail.data.product.description, photo.description)
  assert.equal(load('detail', { id: 'sheer' }).data.product.description, undefined)
  assert.equal(detail.data.scene.fabricTexture, photo.fabricTexture)
  const oldColor = detail.data.scene.color
  detail.nextTone()
  assert.notEqual(detail.data.scene.color, oldColor)
  detail.choose(event(null, { field: 'layout', index: 2 }))
  detail.choose(event(null, { field: 'pattern', index: 3 }))
  detail.onOpening(event(70))
  assert.equal(detail.data.scene.left, 0)
  assert.equal(detail.data.scene.pattern, 3)
  assert.equal(detail.data.scene.fabricTexture, photo.fabricTexture)
  assert.equal(detail.data.product.mediaPath, photo.image)
  detail.onTextureError(event(null, { src: '/stale.jpg' }))
  assert.equal(detail.data.textureError, false)
  detail.onTextureError(event(null, { src: photo.fabricTexture }))
  assert.equal(detail.data.scene.fabricTexture, '')
  assert.equal(detail.data.scene.pattern, 3)
  detail.save()
  assert.equal(getScheme(photo.id).opening, 70)
  assert.equal(load('detail', { id: photo.id }).data.scheme.layout, 2)

  const layerFlags = scene => [scene.fabric, scene.sheer]
  assert.deepEqual(layerFlags(pairSceneFor({})), [true, true])
  assert.deepEqual(layerFlags(pairSceneFor({ layerMode: 1 })), [true, false])
  assert.deepEqual(layerFlags(pairSceneFor({ layerMode: 2 })), [false, true])
  assert.equal(normalizeScheme({ layerMode: 80, sheerStyle: -1, sheerTone: '0' }).sheerStyle, 0)
  const legacy = { tone: 4, layout: 1, opening: 55, pattern: 2, room: 1 }
  storage.set('curtain-showroom-schemes-v1', { [photo.id]: legacy })
  const pair = load('detail', { id: photo.id })
  assert.deepEqual(pair.data.scheme, { ...legacy, layerMode: 0, sheerTone: 0, sheerStyle: 0 })
  const fabricColor = pair.data.scene.color
  const originalSheerColor = pair.data.scene.sheerColor
  pair.choose(event(null, { field: 'sheerStyle', index: 2 }))
  pair.choose(event(null, { field: 'sheerTone', index: 1 }))
  assert.equal(pair.data.scene.color, fabricColor)
  assert.notEqual(pair.data.scene.sheerColor, originalSheerColor)
  assert.equal(pair.data.scene.sheerTexture, 'woven')
  pair.choose(event(null, { field: 'layerMode', index: 2 }))
  assert.deepEqual(layerFlags(pair.data.scene), [false, true])
  pair.save()
  assert.deepEqual(load('detail', { id: photo.id }).data.scheme, pair.data.scheme)
  pair.useCombination(event(null, { index: 1 }))
  assert.deepEqual(layerFlags(pair.data.scene), [true, true])
  assert.equal(pair.data.scheme.tone, 3)
  assert.equal(pair.data.scheme.sheerTone, 2)
  assert.equal(pair.data.scene.sheerTexture, 'stripe')
  assert.equal(pair.data.scheme.opening, legacy.opening)
  pair.reset()
  assert.equal(pair.data.scheme.sheerTone, 0)
  assert.equal(pair.data.scheme.sheerStyle, 0)

  const edit = load('editor', { id: photo.id })
  assert.equal(edit.data.description, photo.description)
  edit.onDescription(event('更新后的测试介绍'))
  edit.onPicker(event(1, { field: 'position' }))
  edit.onPicker(event(1, { field: 'kind' }))
  edit.onName(event('新版遮光帘'))
  assert.equal(edit.data.kind, 1)
  edit.pickMedia(event(null, { type: 'video' }))
  await edit.save()
  const [video] = readProducts()
  assert.equal(video.id, photo.id)
  assert.equal(video.description, '更新后的测试介绍')
  assert.equal(video.category, '纱帘')
  assert.equal(video.image, '')
  assert.equal(video.mediaType, 'video')
  assert.match(video.mediaPath, /^\/saved\/curtain-.*\.mp4$/)
  assert.equal(video.fabricTexture, photo.fabricTexture)
  assert.deepEqual(files, new Set([video.mediaPath, photo.fabricTexture]))
  const replaceTexture = load('editor', { id: video.id })
  replaceTexture.pickMedia(event(null, { type: 'image', slot: 'texture' }))
  await replaceTexture.save()
  const replacementTexture = readProducts()[0].fabricTexture
  assert.notEqual(replacementTexture, photo.fabricTexture)
  assert.deepEqual(files, new Set([video.mediaPath, replacementTexture]))
  detail.onShow()
  assert.equal(detail.data.textureError, false)
  assert.equal(detail.data.scene.fabricTexture, replacementTexture)
  const clearTexture = load('editor', { id: video.id })
  clearTexture.clearTexture()
  await clearTexture.save()
  assert.equal(readProducts()[0].fabricTexture, '')
  assert.deepEqual(files, new Set([video.mediaPath]))
  const finalTexture = load('editor', { id: video.id })
  finalTexture.pickMedia(event(null, { type: 'image', slot: 'texture' }))
  await finalTexture.save()
  assert.equal(files.size, 2)
  catalog.onShow()
  assert.equal(catalog.data.items.at(-1).id, photo.id)
  detail.onShow()
  assert.equal(detail.data.product.mediaPath, video.mediaPath)
  detail.remove()
  assert.equal(readProducts().length, 0)
  assert.equal(files.size, 0)
  assert.equal(getScheme(photo.id), null)
  assert.equal(load('detail', { id: 'unknown' }).data.product, null)
  catalog.onShow()
  assert.equal(catalog.data.items.length, products.length)
  // Populate a catalog large enough to span more than two gallery batches.
  const seed = products[0]
  const extra = Array.from({ length: 17 }, (_, i) => ({
    ...seed, id: `paging-test-${i}`, name: `分页样品 ${i}`, position: 1
  }))
  storage.set('curtain-showroom-products-v1', extra)
  const paged = load('catalog')
  const ids = list => list.map(p => p.id)
  const expected = ids(paged.data.items)
  const visible = () => ids(paged.data.galleryItems)
  assert.equal(expected.length, products.length + extra.length)
  assert.deepEqual(visible(), expected.slice(0, 8))
  paged.onReachBottom()
  assert.deepEqual(visible(), expected.slice(0, 16))
  paged.onShow()
  assert.deepEqual(visible(), expected.slice(0, 16))
  paged.onMode(event(null, { mode: 'index' }))
  paged.onReachBottom()
  assert.equal(paged.data.groups.flatMap(g => g.products).length, expected.length)
  assert.deepEqual(visible(), expected.slice(0, 16))
  paged.onMode(event(null, { mode: 'gallery' }))
  for (let i = 16; i < expected.length; i += 8) {
    paged.showMore()
    assert.deepEqual(visible(), expected.slice(0, i + 8))
  }
  paged.onReachBottom()
  assert.deepEqual(visible(), expected)
  paged.onSearch(event('paging-test-16'))
  assert.deepEqual(visible(), ['paging-test-16'])
  paged.onRoom(event(null, { room: roomFilters.find(room => room !== allRooms && room !== seed.room) }))
  assert.deepEqual(visible(), [])
  paged.clearFilters()
  assert.deepEqual(visible(), expected.slice(0, 8))
  storage.delete('curtain-showroom-products-v1')

  console.log('PASS：分类和预览布局约束、布料图录入/替换/移除/错误回退、组合筛选、商品介绍与类型提示、自动分类与房间、照片/视频持久化、失败清理、编辑排序、索引搜索、DIY 与布帘窗纱组合（含旧版保存兼容）、删除及图文展厅分页')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
