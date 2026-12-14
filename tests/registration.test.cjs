const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')

function readUtf8NoBom(filePath) {
  const buf = fs.readFileSync(filePath)
  const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf
  assert.equal(hasBom, false, `JSON file must be UTF-8 without BOM: ${path.relative(ROOT, filePath)}`)
  return buf.toString('utf8')
}

function readJsonStrict(filePath) {
  const raw = readUtf8NoBom(filePath)
  const parsed = JSON.parse(raw)
  assert.ok(parsed && typeof parsed === 'object' && !Array.isArray(parsed),
    `Expected JSON object in ${path.relative(ROOT, filePath)}`)
  return parsed
}

function walkFiles(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === '.git' || ent.name === 'node_modules') continue
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) walkFiles(full, out)
    else out.push(full)
  }
  return out
}

function isIgnoredByPackOptions(relPosix, ignoreRules) {
  for (const rule of ignoreRules || []) {
    const val = String(rule.value || '').replace(/^\.?\//, '').replace(/\/+$/, '')
    if (!val) continue
    if (rule.type === 'folder' && (relPosix === val || relPosix.startsWith(`${val}/`))) return true
    if (rule.type === 'file' && relPosix === val) return true
  }
  return false
}

function main() {
  // 1. Check project.config.json
  const projectConfig = readJsonStrict(path.join(ROOT, 'project.config.json'))
  assert.equal('miniprogramRoot' in projectConfig, false,
    'project.config.json should not declare redundant miniprogramRoot')
  const ignoreRules = (projectConfig.packOptions && projectConfig.packOptions.ignore) || []

  // 2. Check app.json (main pages + subpackages)
  const appJson = readJsonStrict(path.join(ROOT, 'app.json'))
  assert.equal('lazyCodeLoading' in appJson, false,
    'app.json should not declare lazyCodeLoading')
  const subpackagePages = []
  const subpackageRoots = []
  if (Array.isArray(appJson.subpackages)) {
    for (const sp of appJson.subpackages) {
      assert.equal(typeof sp.root, 'string', 'subpackage must declare root')
      assert.ok(Array.isArray(sp.pages) && sp.pages.length > 0, `subpackage ${sp.root} must list pages`)
      subpackageRoots.push(sp.root)
      for (const p of sp.pages) subpackagePages.push(path.posix.join(sp.root, p))
    }
  }
  const allRegisteredPages = [...(appJson.pages || []), ...subpackagePages]
  assert.ok(Array.isArray(appJson.pages) && appJson.pages.length === 3 && allRegisteredPages.length === 4,
    'app.json should list 3 main pages and 1 subpackage page (4 total)')

  // 3. Validate all JSON files in repo are valid UTF-8 without BOM
  const allFiles = walkFiles(ROOT)
  for (const file of allFiles) {
    if (file.endsWith('.json')) readJsonStrict(file)
  }

  // 4. Validate page 4-file sets, page json fields, component references, and packOptions.ignore
  const declaredComponents = new Map()
  for (const pagePath of allRegisteredPages) {
    for (const ext of ['js', 'json', 'wxml', 'wxss']) {
      const full = path.join(ROOT, `${pagePath}.${ext}`)
      assert.ok(fs.existsSync(full) && fs.statSync(full).isFile(), `Missing page file: ${pagePath}.${ext}`)
      assert.equal(isIgnoredByPackOptions(`${pagePath}.${ext}`, ignoreRules), false,
        `Page file must not be ignored by packOptions.ignore: ${pagePath}.${ext}`)
    }
    const pageJson = readJsonStrict(path.join(ROOT, `${pagePath}.json`))
    assert.equal(typeof pageJson.navigationBarTitleText, 'string',
      `${pagePath}.json must declare navigationBarTitleText`)
    assert.ok(pageJson.navigationBarTitleText.trim().length > 0,
      `${pagePath}.json navigationBarTitleText must be non-empty`)
    assert.ok(pageJson.usingComponents && typeof pageJson.usingComponents === 'object' && !Array.isArray(pageJson.usingComponents),
      `${pagePath}.json must declare usingComponents object`)

    for (const [compName, compRef] of Object.entries(pageJson.usingComponents)) {
      const compRel = compRef.startsWith('/')
        ? compRef.slice(1)
        : path.posix.normalize(path.posix.join(path.posix.dirname(pagePath), compRef))
      declaredComponents.set(compName, compRel)
      for (const ext of ['js', 'json', 'wxml', 'wxss']) {
        const compFile = path.join(ROOT, `${compRel}.${ext}`)
        assert.ok(fs.existsSync(compFile) && fs.statSync(compFile).isFile(),
          `Missing component file for ${compName}: ${compRel}.${ext}`)
        assert.equal(isIgnoredByPackOptions(`${compRel}.${ext}`, ignoreRules), false,
          `Component file must not be ignored by packOptions.ignore: ${compRel}.${ext}`)
      }
      const compJson = readJsonStrict(path.join(ROOT, `${compRel}.json`))
      assert.equal(compJson.component, true, `${compRel}.json must set "component": true`)
    }
  }

  // Ensure data/ files are not ignored by packOptions.ignore
  for (const dataFile of walkFiles(path.join(ROOT, 'data'))) {
    const relPosix = path.relative(ROOT, dataFile).split(path.sep).join('/')
    assert.equal(isIgnoredByPackOptions(relPosix, ignoreRules), false,
      `Data file must not be ignored by packOptions.ignore: ${relPosix}`)
  }

  // 5. Audit all require(...) paths across app.js, pages/, components/, data/
  const runtimeJsFiles = [
    path.join(ROOT, 'app.js'),
    ...walkFiles(path.join(ROOT, 'pages')).filter(f => f.endsWith('.js')),
    ...subpackageRoots.flatMap(r => walkFiles(path.join(ROOT, r)).filter(f => f.endsWith('.js'))),
    ...walkFiles(path.join(ROOT, 'components')).filter(f => f.endsWith('.js')),
    ...walkFiles(path.join(ROOT, 'data')).filter(f => f.endsWith('.js'))
  ]
  for (const jsFile of runtimeJsFiles) {
    const src = fs.readFileSync(jsFile, 'utf8')
    for (const match of src.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const reqPath = match[1]
      const resolved = require.resolve(reqPath, { paths: [path.dirname(jsFile)] })
      assert.ok(fs.existsSync(resolved), `Unresolved require("${reqPath}") in ${path.relative(ROOT, jsFile)}`)
    }
  }

  // 6. Simulate WeChat Mini Program App / Page / Component / wx registration environment
  const prevGlobals = {
    App: global.App,
    Page: global.Page,
    Component: global.Component,
    getCurrentPages: global.getCurrentPages,
    wx: global.wx
  }

  const registeredApps = []
  const registeredPages = new Map()
  const registeredComponents = new Map()
  let currentTarget = null

  global.wx = {
    env: { USER_DATA_PATH: '/mock-user-data' },
    getStorageSync: () => undefined,
    setStorageSync: () => {},
    showToast: () => {},
    showModal: () => {},
    navigateBack: () => {},
    reLaunch: () => {},
    redirectTo: () => {},
    previewImage: () => {},
    getAppBaseInfo: () => ({ SDKVersion: '3.18.1' }),
    getWindowInfo: () => ({ pixelRatio: 2 }),
    getSystemInfoSync: () => ({ SDKVersion: '3.18.1', pixelRatio: 2 }),
    getFileSystemManager: () => ({
      readFile: () => {},
      copyFile: () => {},
      unlink: () => {}
    })
  }
  global.getCurrentPages = () => []
  global.App = config => {
    registeredApps.push({ target: currentTarget, config })
  }
  global.Page = config => {
    registeredPages.set(currentTarget, config)
  }
  global.Component = config => {
    registeredComponents.set(currentTarget, config)
  }

  function loadFresh(relPath) {
    const resolved = require.resolve(path.join(ROOT, relPath))
    delete require.cache[resolved]
    currentTarget = relPath
    require(resolved)
    currentTarget = null
  }

  try {
    loadFresh('app.js')
    assert.equal(registeredApps.length, 1, 'app.js must register App() once')
    assert.equal(typeof registeredApps[0].config, 'object')

    for (const pagePath of allRegisteredPages) {
      const relJs = `${pagePath}.js`
      loadFresh(relJs)
      assert.ok(registeredPages.has(relJs), `Page did not call Page(): ${pagePath}`)
      const pageConfig = registeredPages.get(relJs)
      assert.ok(pageConfig && typeof pageConfig === 'object', `Invalid Page() config: ${pagePath}`)
      assert.ok(pageConfig.data && typeof pageConfig.data === 'object', `Page() missing data object: ${pagePath}`)
    }
    assert.equal(registeredPages.size, allRegisteredPages.length, 'All 4 pages must register successfully')

    assert.ok(declaredComponents.has('photo-tryon-canvas'), 'photo-tryon-canvas must be declared in usingComponents')
    for (const [compName, compRel] of declaredComponents.entries()) {
      const relJs = `${compRel}.js`
      loadFresh(relJs)
      assert.ok(registeredComponents.has(relJs), `Component did not call Component(): ${compName} (${compRel})`)
      const compConfig = registeredComponents.get(relJs)
      assert.ok(compConfig && typeof compConfig === 'object', `Invalid Component() config: ${compName}`)
      assert.ok(compConfig.properties && typeof compConfig.properties === 'object', `Component missing properties: ${compName}`)
      assert.ok(compConfig.lifetimes && typeof compConfig.lifetimes === 'object', `Component missing lifetimes: ${compName}`)
      assert.ok(compConfig.methods && typeof compConfig.methods === 'object', `Component missing methods: ${compName}`)
    }
  } finally {
    for (const [key, val] of Object.entries(prevGlobals)) {
      if (val === undefined) delete global[key]
      else global[key] = val
    }
  }

  console.log('PASS: app.json, project.config.json, 4 pages (UTF-8 no BOM), require paths, and App/Page/Component registration smoke test')
}

main()
