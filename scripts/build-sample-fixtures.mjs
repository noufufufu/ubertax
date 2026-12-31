import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { resolveSampleDir } from './sample-config.mjs'

const args = process.argv.slice(2)
const force = args.includes('--force')
const dirArg = args.find(a => !a.startsWith('--'))
const sampleDir = resolveSampleDir(dirArg)

if (!sampleDir) {
  console.error('実データフォルダが指定されていません。')
  console.error('以下のいずれかで指定してください:')
  console.error('  1) 環境変数: UBERTAX_SAMPLE_DIR=../ubertax_sample')
  console.error('  2) .env.local に記述: UBERTAX_SAMPLE_DIR=../ubertax_sample')
  console.error('  3) 引数指定: node scripts/build-sample-fixtures.mjs ../ubertax_sample')
  process.exit(1)
}

if (!existsSync(sampleDir)) {
  console.error(`指定された実データフォルダが見つかりません: ${sampleDir}`)
  process.exit(1)
}

function decodeTextAuto(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.subarray(3).toString('utf8')
  }
  const utf8 = buf.toString('utf8')
  if (!utf8.includes('\uFFFD')) return utf8
  return new TextDecoder('shift-jis').decode(buf)
}

async function listYearDirs(formatDir) {
  if (!existsSync(formatDir)) return []
  const entries = await readdir(formatDir, { withFileTypes: true })
  return entries
    .filter(e => e.isDirectory() && /^\d{4}$/.test(e.name))
    .map(e => e.name)
    .sort()
}

async function buildLedgerFixtures() {
  const formatDir = existsSync(join(sampleDir, 'uber-ledger'))
    ? join(sampleDir, 'uber-ledger')
    : join(sampleDir, 'ledger')
  if (!existsSync(formatDir)) return {}
  const fixtureRoot = join(formatDir, 'fixture')
  await mkdir(fixtureRoot, { recursive: true })

  const years = await listYearDirs(formatDir)
  for (const year of years) {
    const outYearDir = join(fixtureRoot, year)
    await mkdir(outYearDir, { recursive: true })
    const rawYearDir = join(formatDir, year)
    const files = (await readdir(rawYearDir)).filter(f => f.toLowerCase().endsWith('.csv')).sort()
    for (const file of files) {
      const outPath = join(outYearDir, file)
      if (!force && existsSync(outPath)) continue
      const text = decodeTextAuto(await readFile(join(rawYearDir, file)))
      await writeFile(outPath, '\uFEFF' + text.replace(/\r?\n/g, '\r\n'), 'utf8')
      console.log(`Generated ledger fixture: ${relative(sampleDir, outPath)}`)
    }
  }

  const fixtureYears = await listYearDirs(fixtureRoot)
  const result = {}
  for (const year of fixtureYears) {
    const dir = join(fixtureRoot, year)
    const files = (await readdir(dir)).filter(f => f.toLowerCase().endsWith('.csv')).sort()
    result[year] = Object.fromEntries(
      files.map(f => [f, relative(sampleDir, join(dir, f)).replace(/\\/g, '/')]),
    )
  }
  return result
}

async function discoverUberCsvFixtures() {
  const formatDir = join(sampleDir, 'uber-csv', 'fixture')
  if (!existsSync(formatDir)) return {}

  const files = (await readdir(formatDir))
    .filter(f => /^\d{4}\.csv$/i.test(f))
    .sort()
  const result = {}
  for (const file of files) {
    const year = file.slice(0, 4)
    result[year] = relative(sampleDir, join(formatDir, file)).replace(/\\/g, '/')
  }
  return result
}

async function discoverUberPdfFixtures() {
  const formatDir = join(sampleDir, 'uber-pdf')
  const years = await listYearDirs(formatDir)
  const result = {}
  for (const year of years) {
    const dir = join(formatDir, year)
    const files = await readdir(dir)
    if (files.some(f => f.endsWith('_週ごとの概要.csv'))) {
      result[year] = relative(sampleDir, dir).replace(/\\/g, '/')
    }
  }
  return result
}

async function discoverDmcFixtures() {
  const formatDir = join(sampleDir, 'dmc-pdf')
  const fixtureRoot = join(formatDir, 'fixture')
  if (!existsSync(fixtureRoot)) return {}

  const fixtureYears = await listYearDirs(fixtureRoot)
  const result = {}
  for (const year of fixtureYears) {
    const dir = join(fixtureRoot, year)
    const notif = join(dir, 'dmc_notifications.csv')
    const deliv = join(dir, 'dmc_deliveries.csv')
    const rawDir = join(formatDir, year)
    const entry = {}
    if (existsSync(notif)) entry.notifications = relative(sampleDir, notif).replace(/\\/g, '/')
    if (existsSync(deliv)) entry.deliveries = relative(sampleDir, deliv).replace(/\\/g, '/')
    if (existsSync(rawDir)) entry.rawPdfDir = relative(sampleDir, rawDir).replace(/\\/g, '/')
    if (entry.notifications || entry.deliveries) {
      result[year] = entry
    }
  }
  return result
}

const manifest = {
  generatedAt: new Date().toISOString(),
  uberCsv: await discoverUberCsvFixtures(),
  uberPdf: await discoverUberPdfFixtures(),
  dmcPdf: await discoverDmcFixtures(),
  ledger: await buildLedgerFixtures(),
}

const manifestPath = join(sampleDir, 'fixture-manifest.json')
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
console.log(`Updated fixture manifest: ${manifestPath}`)
console.log(`  dmc-pdf years:  ${Object.keys(manifest.dmcPdf).join(', ') || '(none)'}`)
console.log(`  ledger years:   ${Object.keys(manifest.ledger).join(', ') || '(none)'}`)
