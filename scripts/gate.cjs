const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
function gate(root = path.resolve(__dirname,'..')) {
  const read = file => fs.readFileSync(path.join(root,file),'utf8')
  const json = file => JSON.parse(read(file))
  const app = json('app.json'), project = json('project.config.json')
  const groups = app.subpackages || app.subPackages || []
  assert(Array.isArray(app.pages) && app.pages.length, 'no pages')
  const routes = app.pages.concat(groups.flatMap(g => g.pages.map(p => g.root.replace(/\/$/,'')+'/'+p)))
  assert.equal(new Set(routes).size,routes.length,'duplicate page')
  for (const route of routes) {
    assert(/^[\w/-]+$/.test(route))
    for (const ext of ['json','js','wxss','wxml']) {
      const file = route+'.'+ext
      if (ext === 'json') json(file); else read(file)
    }
  }
  assert.equal(app.__usePrivacyCheck__,true,'privacy check required')
  assert.equal(project.compileType,'miniprogram')
  assert(/^wx[\da-f]{16}$/i.test(project.appid),'appid')
  assert.notEqual(project.setting.urlCheck,false,'domain checks disabled')
  const ignore = project.packOptions.ignore
  const excluded = f => ignore.some(i => i.type === 'folder' ? f.startsWith(i.value+'/') : i.type === 'file' && f === i.value)
  assert(excluded('cloudfunctions/index.js') && project.cloudfunctionRoot === 'cloudfunctions/')
  const sizes = {main:0}, resources = {}
  function walk(dir) {
    for (const e of fs.readdirSync(path.join(root,dir),{withFileTypes:true})) {
      const f = path.posix.join(dir,e.name)
      if (f === '.git' || excluded(f)) continue
      if (e.isDirectory()) { walk(f); continue }
      const pack = groups.find(g => f.startsWith(g.root.replace(/\/$/,'')+'/'))
      const bucket = pack ? pack.root : 'main'
      const bytes = fs.statSync(path.join(root,f)).size
      sizes[bucket] = (sizes[bucket] || 0) + bytes
      if (f.startsWith('assets/')) resources[f] = bytes
      if (/\.js$/.test(f)) {
        for (const match of read(f).matchAll(/wx\.(getLocation|chooseLocation|chooseAddress|startLocationUpdate)\s*\(/g)) {
          assert((app.requiredPrivateInfos || []).includes(match[1]),'undeclared '+match[1])
        }
      }
    }
  }
  walk('')
  const largest = Object.entries(resources).sort((a,b)=>b[1]-a[1]).slice(0,3)
  assert(sizes.main <= 2097152, `main ${sizes.main} > 2MiB: compress ${largest}; move non-launch resources into subpackages`)
  return {pages:routes.length,sizes,largest}
}
if (require.main === module) console.log(gate())
module.exports = gate
