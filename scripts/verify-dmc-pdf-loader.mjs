import { existsSync } from 'node:fs'
import { readdir, readFile, rm } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import Papa from 'papaparse'
import { createServer } from 'vite'
import { resolveSampleDir } from './sample-config.mjs'

const rootDir = fileURLToPath(new URL('..', import.meta.url))
const sampleDir = resolveSampleDir(process.argv[2])
if (!sampleDir) {
  console.error('実データフォルダが指定されていません (UBERTAX_SAMPLE_DIR または引数で指定してください)。')
  process.exit(1)
}
const year = process.argv[3] || '2025'
const pdfDir = resolve(sampleDir, 'dmc-pdf', year)
const notificationsCsvPath = resolve(sampleDir, 'dmc-pdf', 'fixture', year, 'dmc_notifications.csv')
const deliveriesCsvPath = resolve(sampleDir, 'dmc-pdf', 'fixture', year, 'dmc_deliveries.csv')

function parseYen(raw) {
  if (typeof raw !== 'string') return 0
  const cleaned = raw.replace(/[¥￥,\s円]/g, '').replace(/[−ー―]/g, '-').trim()
  if (!cleaned || cleaned === '-') return 0
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : 0
}

async function loadExpectedByPeriod() {
  const notifText = (await readFile(notificationsCsvPath, 'utf8')).replace(/^\uFEFF/, '')
  const notifParsed = Papa.parse(notifText, { header: true, skipEmptyLines: true })
  const byPeriod = new Map()

  for (const row of notifParsed.data) {
    const period = String(row['期間'] ?? '').trim()
    const item = String(row['品名'] ?? '').trim()
    if (!period || !item) continue
    if (!byPeriod.has(period)) byPeriod.set(period, {})
    const rec = byPeriod.get(period)
    const qty = parseYen(row['数量'])
    const amt = parseYen(row['金額'])
    if (item.startsWith('通常報酬額')) rec.regularReward = amt
    else if (item.startsWith('【内訳】基本報酬')) {
      rec.baseReward = amt
      rec.baseRewardCount = qty
    } else if (item.startsWith('【内訳】ブースト報酬')) rec.boostReward = amt
    else if (item.startsWith('商品代金補填料')) {
      rec.itemCompensation = amt
      rec.itemCompensationCount = qty
    } else if (item.startsWith('キャンペーン報酬')) rec.campaignReward = amt
    else if (item.startsWith('報酬のうち現金代引で相殺した金額')) rec.cashOffset = amt
    else if (item.startsWith('修正調整分')) rec.adjustmentTotal = amt
    else if (item.startsWith('振込手数料')) {
      rec.transferFee = amt
      rec.transferFeeCount = qty
    } else if (item.startsWith('小計')) rec.subtotal = amt
    else if (item.startsWith('消費税')) rec.consumptionTax = amt
    else if (item.startsWith('対象外')) rec.nonTaxableSubtotal = amt
    else if (item.startsWith('合計')) rec.totalPayout = amt
  }

  const delivText = (await readFile(deliveriesCsvPath, 'utf8')).replace(/^\uFEFF/, '')
  const delivParsed = Papa.parse(delivText, { header: true, skipEmptyLines: true })
  const deliveryCounts = new Map()
  const cashTotals = new Map()
  for (const row of delivParsed.data) {
    const period = String(row['期間'] ?? '').trim()
    if (!period) continue
    deliveryCounts.set(period, (deliveryCounts.get(period) ?? 0) + 1)
    cashTotals.set(period, (cashTotals.get(period) ?? 0) + parseYen(row['代引配達預り金']))
  }

  for (const [period, rec] of byPeriod) {
    rec.deliveryCount = deliveryCounts.get(period) ?? 0
    rec.cashCollectedTotal = cashTotals.get(period) ?? 0
  }
  return byPeriod
}

async function listSamplePdfs() {
  const entries = await readdir(pdfDir, { withFileTypes: true })
  return entries
    .filter(e => e.isFile() && e.name.toLowerCase().endsWith('.pdf'))
    .map(e => ({
      fileName: e.name,
      relPath: relative(rootDir, join(pdfDir, e.name)).split(sep).join('/'),
    }))
    .sort((a, b) => a.fileName.localeCompare(b.fileName))
}

function runnerHtml() {
  return `<!doctype html>
<html lang="ja">
<head><meta charset="UTF-8"><title>DMC PDF Loader Verifier</title></head>
<body>
  <pre id="log">Running...</pre>
  <script type="module">
    import { loadDmcPdf } from '/src/domain/dmc/pdfLoader.ts'

    const logEl = document.getElementById('log')
    const post = (url, payload) => fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })

    async function run() {
      const files = await (await fetch('/__files')).json()
      for (const file of files) {
        logEl.textContent = 'Processing ' + file.fileName
        const t0 = performance.now()
        try {
          const res = await fetch('/' + encodeURI(file.relPath))
          if (!res.ok) throw new Error('HTTP ' + res.status)
          const buf = await res.arrayBuffer()
          const statement = await loadDmcPdf(buf, { fileName: file.fileName })
          await post('/__result', {
            ok: true,
            fileName: file.fileName,
            durationMs: Math.round(performance.now() - t0),
            statement,
          })
        } catch (err) {
          await post('/__result', {
            ok: false,
            fileName: file.fileName,
            durationMs: Math.round(performance.now() - t0),
            error: err instanceof Error ? (err.stack || err.message) : String(err),
          })
        }
      }
      await post('/__done', {})
    }

    run().catch(err => post('/__fatal', { error: err instanceof Error ? (err.stack || err.message) : String(err) }))
  </script>
</body>
</html>`
}

const files = await listSamplePdfs()
const expectedByPeriod = await loadExpectedByPeriod()
console.log(`Verifying DMC PDF loader on ${files.length} PDFs...`)

const results = []
let browserProc = null
let userDataDir = null
let finished = false

const fieldsToCompare = [
  'regularReward',
  'baseReward',
  'baseRewardCount',
  'boostReward',
  'itemCompensation',
  'itemCompensationCount',
  'campaignReward',
  'cashOffset',
  'adjustmentTotal',
  'transferFee',
  'transferFeeCount',
  'subtotal',
  'consumptionTax',
  'nonTaxableSubtotal',
  'totalPayout',
  'cashCollectedTotal',
]

function evaluateResults() {
  let failures = 0
  for (const r of results) {
    if (!r.ok) {
      failures++
      console.error(`FAIL ${r.fileName}: ${r.error}`)
      continue
    }
    const s = r.statement
    const periodKey = s.period?.periodKey ?? '(unknown)'
    const expected = expectedByPeriod.get(periodKey)
    const diffs = []

    if (!s.allValidationsPassed) {
      const failedVals = s.validations.filter(v => !v.ok).map(v => v.expr)
      diffs.push(`validations failed: ${failedVals.join(' | ')}`)
    }
    if (!expected) {
      diffs.push(`no expected CSV entry for period=${periodKey}`)
    } else {
      for (const field of fieldsToCompare) {
        const expectedValue = expected[field] ?? 0
        if (s[field] !== expectedValue) {
          diffs.push(`${field}: actual=${s[field]} expected=${expectedValue}`)
        }
      }
      if (s.deliveries.length !== expected.deliveryCount) {
        diffs.push(`deliveries.length: actual=${s.deliveries.length} expected=${expected.deliveryCount}`)
      }
    }

    if (diffs.length > 0) {
      failures++
      console.error(`FAIL ${periodKey} (${r.fileName}, ${r.durationMs}ms): ${diffs.join('; ')}`)
    } else {
      console.log(
        `PASS ${periodKey} (${s.pageCount}p, ${s.deliveries.length}件, 合計=${s.totalPayout}円, 現金預り=${s.cashCollectedTotal}円, ${r.durationMs}ms)`,
      )
    }
  }
  console.log(`\nSummary: ${results.length - failures}/${results.length} passed`)
  return failures > 0
}

async function shutdown(code = 0) {
  if (finished) return
  finished = true
  try { browserProc?.kill() } catch {}
  try { await vite.close() } catch {}
  if (userDataDir) {
    try { await rm(userDataDir, { recursive: true, force: true }) } catch {}
  }
  process.exit(code)
}

const vite = await createServer({
  root: rootDir,
  logLevel: 'warn',
  server: { host: '127.0.0.1', port: 0 },
  plugins: [
    {
      name: 'dmc-pdf-verifier',
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (req.url === '/__verify-dmc.html') {
            const html = await server.transformIndexHtml(req.url, runnerHtml())
            res.setHeader('Content-Type', 'text/html; charset=utf-8')
            res.end(html)
            return
          }
          if (req.url === '/__files') {
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(files))
            return
          }
          if (req.url === '/__result' && req.method === 'POST') {
            const chunks = []
            for await (const c of req) chunks.push(c)
            results.push(JSON.parse(Buffer.concat(chunks).toString('utf8')))
            res.end('ok')
            return
          }
          if (req.url === '/__done' && req.method === 'POST') {
            res.end('ok')
            const hasFailure = evaluateResults()
            setTimeout(() => shutdown(hasFailure ? 1 : 0), 100)
            return
          }
          if (req.url === '/__fatal' && req.method === 'POST') {
            const chunks = []
            for await (const c of req) chunks.push(c)
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'))
            console.error('Fatal verifier error:', payload.error)
            res.end('ok')
            setTimeout(() => shutdown(1), 100)
            return
          }
          next()
        })
      },
    },
  ],
})

await vite.listen()
const address = vite.httpServer.address()
const port = typeof address === 'object' && address ? address.port : 5175
const url = `http://127.0.0.1:${port}/__verify-dmc.html`

const browserCandidates = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
]
const browserPath = browserCandidates.find(p => existsSync(p))
if (!browserPath) {
  console.error('Chrome / Edge executable not found.')
  await shutdown(1)
}

userDataDir = join(tmpdir(), `ubertax-dmc-verify-${Date.now()}`)
browserProc = spawn(browserPath, [
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  `--user-data-dir=${userDataDir}`,
  url,
], { stdio: 'ignore' })

setTimeout(() => {
  console.error(`Timed out (${results.length}/${files.length} completed)`)
  evaluateResults()
  shutdown(1)
}, 120_000).unref()
