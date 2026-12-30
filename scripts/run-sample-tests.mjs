import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { PROJECT_ROOT, resolveSampleDir } from './sample-config.mjs'

const args = process.argv.slice(2)
const dirArg = args.find(a => !a.startsWith('--'))
const sampleDir = resolveSampleDir(dirArg)

if (!sampleDir) {
  console.error('実データフォルダが指定されていません。')
  console.error('以下のいずれかで指定してください:')
  console.error('  1) 環境変数: UBERTAX_SAMPLE_DIR=../ubertax_sample')
  console.error('  2) .env.local に記述: UBERTAX_SAMPLE_DIR=../ubertax_sample')
  console.error('  3) 引数指定: npm run test:samples -- ../ubertax_sample')
  process.exit(1)
}

const env = { ...process.env, UBERTAX_SAMPLE_DIR: sampleDir }

const fixtureArgs = [resolve(PROJECT_ROOT, 'scripts/build-sample-fixtures.mjs'), sampleDir]
if (args.includes('--force')) fixtureArgs.push('--force')

console.log(`1/2 Building fixtures in ${sampleDir} ...`)
const buildRes = spawnSync(process.execPath, fixtureArgs, { stdio: 'inherit', env })
if (buildRes.status !== 0) {
  process.exit(buildRes.status ?? 1)
}

console.log('\n2/2 Running external sample tests ...')
const vitestBin = resolve(PROJECT_ROOT, 'node_modules/vitest/vitest.mjs')
const testRes = spawnSync(
  process.execPath,
  [vitestBin, 'run', '--config', resolve(PROJECT_ROOT, 'tests/samples/vitest.config.ts')],
  { stdio: 'inherit', env },
)
process.exit(testRes.status ?? 1)
