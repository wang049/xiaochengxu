const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const rel = 'pkg-model/curtain.glb'
const input = fs.readFileSync(path.join(root, rel))
const binary = input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength)
const { readCurtain } = require('../data/curtain-glb')
const appJson = require('../app.json')
assert.ok(
  Array.isArray(appJson.subpackages) &&
  appJson.subpackages.some(sp => sp.root === 'pkg-model' && Array.isArray(sp.pages) && sp.pages.includes('index')),
  'pkg-model/index should be declared in app.json subpackages'
)
assert.ok(input.length < 1024 * 1024)
const parts = readCurtain(binary)
assert.ok(parts.length > 2)
assert.ok(parts.every(p => p.position.every(Number.isFinite) && p.normal.every(Number.isFinite)))
assert.throws(() => readCurtain(new ArrayBuffer(24)), /Invalid GLB/)
const renderer = require.resolve('../data/curtain-renderer')
require(renderer)
const draws = []
let disposed = 0, failed = false, missing = false, delayed
require.cache[renderer].exports.createViewer = (_, meshes) => {
  assert.equal(meshes.length, parts.length)
  return { draw: (...args) => draws.push(args), dispose: () => { disposed++ } }
}
global.wx = {
  getWindowInfo: () => ({ pixelRatio: 3 }),
  getFileSystemManager: () => ({ readFile({ filePath, success, fail }) {
    assert.equal(filePath, rel)
    if (failed) fail()
    else if (delayed) delayed = () => success({ data: binary })
    else success({ data: binary })
  } })
}
let config
global.Page = p => { config = p }
require('../pkg-model/index')
function launch() {
  const p = { ...config, data: { ...config.data }, setData(d) { Object.assign(this.data, d) } }
  const query = { select() { return this }, fields() { return this }, exec(cb) {
    cb([{ width: 300, height: 250, node: { getContext: () => missing ? null : {} } }])
  } }
  p.createSelectorQuery = () => query
  p.onReady()
  return p
}
const page = launch()
assert.equal(page.data.status, 'ready')
assert.deepEqual(draws[0], [600, 500, 0.35, 0.08])
page.start({ touches: [{ x: 10, y: 10 }] })
page.move({ touches: [{ x: 40, y: 20 }] })
assert.ok(draws.at(-1)[2] > 0.35)
page.angle({ currentTarget: { dataset: { yaw: 0 } } })
assert.deepEqual(draws.at(-1), [600, 500, 0, 0.08])
page.onUnload()
assert.equal(disposed, 1)
failed = true
assert.equal(launch().data.status, 'failed')
failed = false
missing = true
assert.equal(launch().data.status, 'failed')
missing = false
delayed = true
const closed = launch()
closed.onUnload()
delayed()
assert.equal(closed.data.status, 'loading')
assert.equal(disposed, 1)
console.log('PASS: route, GLB, draw and rotation, fallback, unload')
