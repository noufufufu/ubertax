import { existsSync } from 'node:fs'
import { readdir, readFile, rm } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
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
const pdfDir = resolve(sampleDir, 'uber-pdf', year)

function parseYen(raw) {
  if (typeof raw !== 'string') return 0
  const m = raw.replace(/,/g, '').match(/[−\-]?\s*[¥￥]?\s*\d+/)
  if (!m) return 0
  const cleaned = m[0].replace(/[¥￥,\s]/g, '').replace(/[−ー―]/g, '-').trim()
  const n = Number(cleaned)
  return Number.isFinite(n) ? Math.round(n) : 0
}

function parseMonthDayLabel(label, hintYear) {
  const m = label.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日(?:\s*\(?([日月火水木金土])\)?)?/)
  if (!m) return null
  const weekdayMap = { 日: 0, 月: 1, 火: 2, 水: 3, 木: 4, 金: 5, 土: 6 }
  return {
    month: Number(m[1]),
    day: Number(m[2]),
    weekday: m[3] ? weekdayMap[m[3]] ?? null : null,
    hintYear,
  }
}

function resolveExpectedPeriodKey(startLabel, endLabel, hintYear) {
  const s = parseMonthDayLabel(startLabel, hintYear)
  const e = parseMonthDayLabel(endLabel, hintYear)
  if (!s || !e) return null
  const crosses = s.month > e.month
  const pad2 = n => String(n).padStart(2, '0')
  const matches = (sy, ey) => {
    const sw = new Date(Date.UTC(sy, s.month - 1, s.day)).getUTCDay()
    const ew = new Date(Date.UTC(ey, e.month - 1, e.day)).getUTCDay()
    return (s.weekday === null || sw === s.weekday) && (e.weekday === null || ew === e.weekday)
  }
  let endYear = hintYear
  if (s.weekday !== null || e.weekday !== null) {
    const candidates = crosses
      ? [hintYear, hintYear + 1, hintYear - 1]
      : [hintYear, hintYear - 1, hintYear + 1]
    for (const cy of candidates) {
      const sy = crosses ? cy - 1 : cy
      if (matches(sy, cy)) {
        endYear = cy
        break
      }
    }
  }
  const startYear = crosses ? endYear - 1 : endYear
  return {
    periodKey: `${startYear}-${pad2(s.month)}-${pad2(s.day)}..${endYear}-${pad2(e.month)}-${pad2(e.day)}`,
    startYear,
    endYear,
    crosses,
  }
}

async function listSamplePdfsAndExpected() {
  const entries = await readdir(pdfDir, { withFileTypes: true })
  const pdfFiles = entries
    .filter(e => e.isFile() && e.name.toLowerCase().endsWith('.pdf'))
    .map(e => e.name)
    .sort()

  const hintYear = Number(year)
  const expectedByFile = new Map()

  for (const fileName of pdfFiles) {
    const baseName = fileName.replace(/\.pdf$/i, '')
    const summaryPath = join(pdfDir, `${baseName}_週ごとの概要.csv`)
    if (!existsSync(summaryPath)) continue

    const summaryText = (await readFile(summaryPath, 'utf8')).replace(/^\uFEFF/, '')
    const summaryRows = Papa.parse(summaryText, { header: true, skipEmptyLines: true }).data

    const exp = {
      openingBalance: 0,
      sales: 0,
      pastWeekEvents: 0,
      refundsAndExpenses: 0,
      payoutTotal: 0,
      cashReceived: 0,
      bankTransfer: 0,
      closingBalance: 0,
      arrearsCollection: 0,
      arrearsCollectionDate: null,
      periodKey: null,
    }

    let startLabel = ''
    let endLabel = ''
    for (const row of summaryRows) {
      const label = String(row['項目'] ?? '').trim()
      const val = String(row['金額'] ?? '').trim()
      if (label.startsWith('開始残高')) {
        startLabel = label
        exp.openingBalance = parseYen(val)
      } else if (label.startsWith('最終残高')) {
        endLabel = label
        exp.closingBalance = parseYen(val)
      } else if (label === '売り上げ') {
        exp.sales = parseYen(val)
      } else if (label === '過去の週のイベント') {
        exp.pastWeekEvents = parseYen(val)
      } else if (label === '返金と経費') {
        exp.refundsAndExpenses = parseYen(val)
      } else if (label === '支払い') {
        exp.payoutTotal = parseYen(val)
      } else if (label === '受け取った現金') {
        exp.cashReceived = parseYen(val)
      } else if (label.endsWith('銀行口座に振り込まれました')) {
        exp.bankTransfer = parseYen(val)
      }
    }

    const periodInfo = resolveExpectedPeriodKey(startLabel, endLabel, hintYear)
    exp.periodKey = periodInfo?.periodKey ?? null

    const refundPath = join(pdfDir, `${baseName}_返金と経費の明細.csv`)
    if (existsSync(refundPath)) {
      const refundText = (await readFile(refundPath, 'utf8')).replace(/^\uFEFF/, '')
      const refundRows = Papa.parse(refundText, { header: true, skipEmptyLines: true }).data
      for (const r of refundRows) {
        if (String(r['項目'] ?? '').trim() === '未払金の回収') {
          exp.arrearsCollection = parseYen(String(r['金額'] ?? ''))
        }
      }
    }

    if (exp.arrearsCollection > 0) {
      const txPath = join(pdfDir, `${baseName}_取引.csv`)
      if (existsSync(txPath)) {
        const txText = (await readFile(txPath, 'utf8')).replace(/^\uFEFF/, '')
        const txRows = Papa.parse(txText, { header: true, skipEmptyLines: true }).data
        const arrRow = txRows.find(r => String(r['イベント'] ?? '').includes('未払金の回収'))
        if (arrRow) {
          const md = String(arrRow['状態'] ?? '').match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/)
          if (md && periodInfo) {
            const m = Number(md[1])
            const d = Number(md[2])
            const y = periodInfo.crosses && m === 12 ? periodInfo.startYear : periodInfo.endYear
            exp.arrearsCollectionDate = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
          }
        }
      }
    }

    expectedByFile.set(fileName, exp)
  }

  return { files: pdfFiles, expectedByFile }
}

function runnerHtml() {
  return `<!doctype html>
<html lang="ja">
<head><meta charset="UTF-8"><title>Uber PDF Loader Verifier</title></head>
<body>
  <pre id="log">Running...</pre>
  <script type="module">
    import { loadUberPdf } from '/src/domain/uberPdf/pdfLoader.ts'

    const logEl = document.getElementById('log')
    const post = (url, payload) => fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })

    async function run() {
      const files = await (await fetch('/__files')).json()
      for (const fileName of files) {
        logEl.textContent = 'Processing ' + fileName
        const t0 = performance.now()
        try {
          const res = await fetch('/__pdf/' + encodeURIComponent(fileName))
          if (!res.ok) throw new Error('HTTP ' + res.status)
          const buf = await res.arrayBuffer()
          const statement = await loadUberPdf(buf, { fileName, hintYear: ${Number(year)} })
          await post('/__result', {
            ok: true,
            fileName,
            durationMs: Math.round(performance.now() - t0),
            statement,
          })
        } catch (err) {
          await post('/__result', {
            ok: false,
            fileName,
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

const { files, expectedByFile } = await listSamplePdfsAndExpected()
console.log(`Verifying Uber PDF loader on ${files.length} PDFs (${year})...`)

const results = []
let browserProc = null
let userDataDir = null
let finished = false

const fieldsToCompare = [
  'openingBalance',
  'sales',
  'pastWeekEvents',
  'refundsAndExpenses',
  'payoutTotal',
  'cashReceived',
  'bankTransfer',
  'closingBalance',
  'arrearsCollection',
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
    const expected = expectedByFile.get(r.fileName)
    const diffs = []

    if (!s.allValidationsPassed) {
      const failedVals = s.validations.filter(v => !v.ok).map(v => v.error || v.expr)
      diffs.push(`validations failed: ${failedVals.join(' | ')}`)
    }
    if (!expected) {
      diffs.push(`no expected summary CSV for ${r.fileName}`)
    } else {
      if (expected.periodKey && periodKey !== expected.periodKey) {
        diffs.push(`periodKey: actual=${periodKey} expected=${expected.periodKey}`)
      }
      for (const field of fieldsToCompare) {
        const actualValue = s[field] ?? 0
        const expectedValue = expected[field] ?? 0
        if (actualValue !== expectedValue) {
          diffs.push(`${field}: actual=${actualValue} expected=${expectedValue}`)
        }
      }
      if (expected.arrearsCollection > 0 && s.arrearsCollectionDate !== expected.arrearsCollectionDate) {
        diffs.push(`arrearsCollectionDate: actual=${s.arrearsCollectionDate} expected=${expected.arrearsCollectionDate}`)
      }
    }

    if (diffs.length > 0) {
      failures++
      console.error(`FAIL ${periodKey} (${r.fileName}, ${r.durationMs}ms): ${diffs.join('; ')}`)
    } else {
      const arrTag = s.arrearsCollection > 0 ? `, 返還送金=${s.arrearsCollection}円 (${s.arrearsCollectionDate})` : ''
      console.log(
        `PASS ${periodKey} (${s.pageCount}p, 売上=${s.sales}円, 現金=${s.cashReceived}円, 振込=${s.bankTransfer}円${arrTag}, ${r.durationMs}ms)`,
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
      name: 'uber-pdf-verifier',
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (req.url === '/__verify-uber.html') {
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
          if (req.url?.startsWith('/__pdf/')) {
            const fileName = decodeURIComponent(req.url.slice('/__pdf/'.length))
            const buf = await readFile(join(pdfDir, fileName))
            res.setHeader('Content-Type', 'application/pdf')
            res.end(buf)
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
const port = typeof address === 'object' && address ? address.port : 5176
const url = `http://127.0.0.1:${port}/__verify-uber.html`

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

userDataDir = join(tmpdir(), `ubertax-uber-verify-${Date.now()}`)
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
}, 180_000).unref()
