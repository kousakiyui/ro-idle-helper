const { readdirSync } = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const script = path.resolve(process.argv[2] || path.join(__dirname, '../ro-idle-helper.test.user.js'));

function run(args) {
  const result = spawnSync(process.execPath, args, { timeout: 60000, encoding: 'utf8' });
  process.stdout.write(result.stdout || '');
  process.stderr.write(result.stderr || '');
  if (result.error) console.error(result.error.message);
  if (result.error || result.status !== 0 || /^FAIL\b/m.test(result.stdout || '')) process.exit(1);
}

run(['--check', script]);
const suites = readdirSync(__dirname).filter(name => /^review-sim[-_].+\.cjs$/.test(name)).sort();
if (!suites.length) throw Error('找不到模擬測試');
for (const name of suites) {
  console.log('--- ' + name);
  run([path.join(__dirname, name), script]);
}
console.log('PASS ' + suites.length + ' 組');
