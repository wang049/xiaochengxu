const {spawnSync} = require('node:child_process')
const files = require('node:fs').readdirSync(__dirname).filter(f => f.endsWith('.test.cjs')).sort()
let passed = 0
for (const f of files) {
  const run = spawnSync(process.execPath, [require('node:path').join(__dirname, f)], {encoding:'utf8', timeout:60000})
  if (run.status === 0) { passed++; console.log('PASS',f,run.stdout.match(/CHECK .*/)?.[0] || '') }
  else console.error('FAIL', f, run.error || '', run.stderr, run.stdout)
}
console.log(`${passed}/${files.length} suites`)
if (passed !== files.length || passed < 11) process.exitCode = 1
