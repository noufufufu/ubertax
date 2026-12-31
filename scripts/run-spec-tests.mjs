import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { PROJECT_ROOT } from './sample-config.mjs'

const vitestBin = resolve(PROJECT_ROOT, 'node_modules/vitest/vitest.mjs')
const testRes = spawnSync(
  process.execPath,
  [vitestBin, 'run', '--config', resolve(PROJECT_ROOT, 'tests/specs/vitest.config.ts')],
  { stdio: 'inherit' },
)
process.exit(testRes.status ?? 1)
