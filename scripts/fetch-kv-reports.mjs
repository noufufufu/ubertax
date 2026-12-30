import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { runStencil } from 'pdfstencil'
import { PROJECT_ROOT, readEnvLocalValue, resolveSampleDir } from './sample-config.mjs'

const uberRule = JSON.parse(
  readFileSync(resolve(PROJECT_ROOT, 'src/domain/uberPdf/stencil-rule.json'), 'utf8'),
)
const dmcRule = JSON.parse(
  readFileSync(resolve(PROJECT_ROOT, 'src/domain/dmc/stencil-rule.json'), 'utf8'),
)

function parseArgs(argv) {
  const opts = {
    namespaceId: '',
    outDir: '',
    prefix: 'report:',
    force: false,
    replayOnly: false,
    help: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') opts.help = true
    else if (arg === '--force') opts.force = true
    else if (arg === '--replay-only') opts.replayOnly = true
    else if (arg === '--namespace-id' && argv[i + 1]) opts.namespaceId = argv[++i]
    else if (arg.startsWith('--namespace-id=')) opts.namespaceId = arg.slice('--namespace-id='.length)
    else if (arg === '--out' && argv[i + 1]) opts.outDir = argv[++i]
    else if (arg.startsWith('--out=')) opts.outDir = arg.slice('--out='.length)
    else if (arg === '--prefix' && argv[i + 1]) opts.prefix = argv[++i]
    else if (arg.startsWith('--prefix=')) opts.prefix = arg.slice('--prefix='.length)
  }
  return opts
}

function printUsage() {
  console.log(`使い方:
  npm run reports:fetch [-- --namespace-id <KV_ID> --out <保存先> --force]
  npm run reports:replay [-- --out <保存先>]

環境変数 / .env.local:
  CF_KV_NAMESPACE_ID   Cloudflare Workers KV の Namespace ID（32桁）
  UBERTAX_SAMPLE_DIR   保存先ベースディレクトリ（既定: ../ubertax_sample → reports/ に保存）

オプション:
  --namespace-id <ID>  KV Namespace ID を明示指定
  --out <DIR>          JSON の保存・読込フォルダを指定
  --prefix <STR>       取得する KV キーのプレフィックス（既定: report:）
  --force              ローカルに保存済みのファイルも再取得する
  --replay-only        Cloudflare から取得せず、保存済み JSON のみ pdfstencil で再検証する`)
}

function runWrangler(args) {
  const res = spawnSync('npx', ['--yes', 'wrangler', ...args], {
    cwd: PROJECT_ROOT,
    shell: process.platform === 'win32',
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })
  if (res.error) {
    throw res.error
  }
  if (res.status !== 0) {
    const detail = (res.stderr || res.stdout || '').trim()
    throw new Error(`wrangler ${args.slice(0, 3).join(' ')} が失敗しました (exit ${res.status}):\n${detail}`)
  }
  return res.stdout
}

function keyToFileName(key) {
  const safe = key.replace(/[^a-zA-Z0-9._-]+/g, '_')
  return safe.endsWith('.json') ? safe : `${safe}.json`
}

async function fetchFromKv(namespaceId, prefix, outDir, force) {
  console.log(`Cloudflare KV から "${prefix}*" を一覧取得中...`)
  const listRaw = runWrangler([
    'kv',
    'key',
    'list',
    '--namespace-id',
    namespaceId,
    '--prefix',
    prefix,
    '--remote',
  ])

  let keys
  try {
    keys = JSON.parse(listRaw)
  } catch {
    throw new Error(`wrangler kv key list の出力を JSON として解釈できませんでした:\n${listRaw.slice(0, 400)}`)
  }

  if (!Array.isArray(keys) || keys.length === 0) {
    console.log('該当するレポートは KV にありませんでした。')
    return { fetched: 0, skipped: 0 }
  }

  mkdirSync(outDir, { recursive: true })
  let fetched = 0
  let skipped = 0

  for (const entry of keys) {
    const key = typeof entry?.name === 'string' ? entry.name : ''
    if (!key) continue
    const destPath = resolve(outDir, keyToFileName(key))
    if (!force && existsSync(destPath)) {
      skipped++
      continue
    }

    console.log(`  取得中: ${key}`)
    const valRaw = runWrangler([
      'kv',
      'key',
      'get',
      key,
      '--namespace-id',
      namespaceId,
      '--remote',
    ])

    // JSON として整形して保存
    let formatted = valRaw
    try {
      formatted = `${JSON.stringify(JSON.parse(valRaw), null, 2)}\n`
    } catch {
      // そのまま保存
    }
    writeFileSync(destPath, formatted, 'utf8')
    fetched++
  }

  console.log(`取得完了: 新規 ${fetched} 件 / 既存スキップ ${skipped} 件 (保存先: ${outDir})`)
  return { fetched, skipped }
}

async function replayLocalReports(outDir) {
  if (!existsSync(outDir)) {
    console.log(`レポートフォルダがまだ存在しません: ${outDir}`)
    return
  }

  const files = readdirSync(outDir)
    .filter((f) => f.endsWith('.json'))
    .sort()

  if (files.length === 0) {
    console.log(`検証対象の JSON ファイルがありません: ${outDir}`)
    return
  }

  console.log(`\n=== pdfstencil 再現検証 (${files.length} 件) ===`)
  for (const file of files) {
    const fullPath = resolve(outDir, file)
    let report
    try {
      report = JSON.parse(readFileSync(fullPath, 'utf8'))
    } catch (err) {
      console.log(`✕ ${file}: JSON 読込エラー (${err instanceof Error ? err.message : String(err)})`)
      continue
    }

    const format = report?.format
    const pages = report?.redactedPages
    if ((format !== 'uber' && format !== 'dmc') || !Array.isArray(pages) || pages.length === 0) {
      console.log(`- ${file}: スキップ（format/redactedPages なし）`)
      continue
    }

    const rule = format === 'uber' ? uberRule : dmcRule
    try {
      const result = await runStencil(pages, rule)
      const failed = result.validations.filter((v) => !v.ok)
      const statusIcon = failed.length === 0 && result.extracted ? '✓ OK' : `✕ NG (${failed.length}/${result.validations.length})`
      console.log(
        `\n[${statusIcon}] ${basename(fullPath)}`,
      )
      console.log(
        `  種別: ${format} / ページ数: ${pages.length} / マスク数: ${report.redactedBoxCount ?? '?'} / スコア: ${result.score.toFixed(2)}`,
      )
      if (report.receivedAt) console.log(`  受信日時: ${report.receivedAt}`)
      if (report.errorContext) console.log(`  発生エラー: ${report.errorContext}`)
      if (report.userComment) console.log(`  ユーザーメモ: ${report.userComment}`)
      if (failed.length > 0) {
        console.log('  失敗した検証:')
        for (const f of failed) {
          console.log(`    - ${f.label || f.expr}${f.error ? ` (${f.error})` : ''}`)
        }
      }
    } catch (err) {
      console.log(`\n[✕ 例外] ${basename(fullPath)}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) {
    printUsage()
    return
  }

  const baseSampleDir = resolveSampleDir() ?? resolve(PROJECT_ROOT, '../ubertax_sample')
  const outDir = opts.outDir ? resolve(PROJECT_ROOT, opts.outDir) : resolve(baseSampleDir, 'reports')

  if (!opts.replayOnly) {
    const namespaceId =
      opts.namespaceId ||
      process.env.CF_KV_NAMESPACE_ID ||
      readEnvLocalValue('CF_KV_NAMESPACE_ID') ||
      ''
    if (!namespaceId) {
      console.error(
        'エラー: Cloudflare KV の Namespace ID が指定されていません。\n' +
          '  .env.local に CF_KV_NAMESPACE_ID=<32桁のID> を追加するか、\n' +
          '  --namespace-id <32桁のID> を指定してください。',
      )
      process.exit(1)
    }
    await fetchFromKv(namespaceId, opts.prefix, outDir, opts.force)
  }

  await replayLocalReports(outDir)
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})
