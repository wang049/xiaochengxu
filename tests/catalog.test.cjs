const assert = require('node:assert/strict')
const { products, categories, selectProducts, groupProducts, getProduct } = require('../data/catalog')
assert.equal(new Set(products.map(p => p.id)).size, products.length)
assert.ok(products.every(p => /^[a-z0-9-]+$/.test(p.id) && p.specs.length))
assert.deepEqual(selectProducts('全部', ' '), products)
assert.deepEqual(selectProducts('日常出行', ' 通勤 ').map(p => p.id), ['tote', 'bottle'])
assert.deepEqual(selectProducts('居家生活', '耳机'), [])
assert.deepEqual(selectProducts('全部', ' HEADPHONES ').map(p => p.id), ['headphones'])
assert.deepEqual(selectProducts('全部', '连接方式').map(p => p.id), ['headphones'])
assert.deepEqual(groupProducts([]), [])
assert.deepEqual(groupProducts(products).map(g => [g.category, g.products.map(p => p.id)]), [
  ['居家生活', ['lamp', 'mug']],
  ['日常出行', ['tote', 'bottle']],
  ['数码配件', ['headphones', 'stand']]
])
assert.equal(getProduct('lamp').name, '柔光台灯')
assert.equal(getProduct('unknown'), null)

let page
global.Page = opts => { page = opts; page.setData = patch => Object.assign(page.data, patch) }
require('../pages/catalog/index')
assert.equal(page.data.categories.length, categories.length)
page.onSearch({ detail: { value: '耳机' } })
assert.deepEqual(page.data.items.map(p => p.id), ['headphones'])
assert.equal(page.data.mode, 'gallery')
page.onMode({ currentTarget: { dataset: { mode: 'index' } } })
assert.equal(page.data.mode, 'index')
assert.equal(page.data.query, '耳机')
assert.deepEqual(page.data.groups.map(g => [g.category, g.products.map(p => p.id)]), [['数码配件', ['headphones']]])
page.onCategory({ currentTarget: { dataset: { category: '居家生活' } } })
assert.equal(page.data.items.length, 0)
assert.deepEqual(page.data.groups, [])
page.clearFilters()
assert.equal(page.data.items.length, products.length)
assert.equal(page.data.mode, 'index')
assert.deepEqual(page.data.groups, groupProducts(products))
page.onMode({ currentTarget: { dataset: { mode: 'gallery' } } })
assert.equal(page.data.mode, 'gallery')
require('../pages/detail/index')
page.onLoad({ id: 'lamp' })
assert.equal(page.data.product.id, 'lamp')
page.onLoad({})
assert.equal(page.data.product, null)
const navigation = []
global.wx = {
  navigateBack: () => navigation.push('back'),
  reLaunch: opts => navigation.push(opts.url)
}
global.getCurrentPages = () => [{}, {}]
page.goBack()
global.getCurrentPages = () => [{}]
page.goBack()
assert.deepEqual(navigation, ['back', '/pages/catalog/index'])
delete global.wx
delete global.getCurrentPages
delete global.Page
console.log('展厅切换、索引分组、搜索筛选、空态、详情加载与返回断言通过')
