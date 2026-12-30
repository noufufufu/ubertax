import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PROJECT_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))

export function readEnvLocalValue(key) {
  const envPath = resolve(PROJECT_ROOT, '.env.local')
  if (!existsSync(envPath)) return undefined
  const text = readFileSync(envPath, 'utf8')
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq === -1) continue
    const k = line.slice(0, eq).trim()
    if (k !== key) continue
    let val = line.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    return val || undefined
  }
  return undefined
}

/**
 * 実データフォルダのパスを解決する。
 * 優先順位:
 *   1. 明示引数 (explicitDir)
 *   2. 環境変数 UBERTAX_SAMPLE_DIR
 *   3. プロジェクト直下の .env.local の UBERTAX_SAMPLE_DIR
 * 未指定の場合は null を返す。
 */
export function resolveSampleDir(explicitDir) {
  const raw = explicitDir || process.env.UBERTAX_SAMPLE_DIR || readEnvLocalValue('UBERTAX_SAMPLE_DIR')
  if (!raw) return null
  return resolve(PROJECT_ROOT, raw)
}
