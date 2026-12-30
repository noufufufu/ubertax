import { copyFile, mkdir, readFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const rootDir = fileURLToPath(new URL('..', import.meta.url))
const outDir = resolve(rootDir, 'cloudflare')

const nekonotePageSrc = process.env.NEKONOTE_PAGE_SRC
  ? resolve(process.env.NEKONOTE_PAGE_SRC)
  : resolve(rootDir, '..', 'nekonote', 'page', 'index.html')

async function ensureReadable(path, label) {
  try {
    const s = await stat(path)
    if (!s.isFile()) throw new Error(`${label} is not a file: ${path}`)
  } catch (err) {
    throw new Error(`${label} が見つかりません (${path}): ${err instanceof Error ? err.message : String(err)}`)
  }
}

await ensureReadable(nekonotePageSrc, 'nekonote ガイドページ')

console.log('1/2 Building ubertax (Vite minify) -> cloudflare/ ...')
await build({
  configFile: resolve(rootDir, 'vite.config.ts'),
  mode: 'production',
  build: {
    outDir,
    emptyOutDir: true,
    minify: true,
  },
})

console.log('2/2 Copying nekonote (uncompressed for AI inspection) -> cloudflare/nekonote/ ...')
const nekonoteDestDir = resolve(outDir, 'nekonote')
await mkdir(nekonoteDestDir, { recursive: true })
const nekonoteDest = resolve(nekonoteDestDir, 'index.html')
await copyFile(nekonotePageSrc, nekonoteDest)

async function sizeKb(path) {
  const buf = await readFile(path)
  return `${(buf.byteLength / 1024).toFixed(1)} KB`
}

console.log('\nCloudflare Pages release ready at cloudflare/:')
console.log(`  - index.html (${await sizeKb(resolve(outDir, 'index.html'))}) [ubertax minified]`)
console.log(`  - nekonote/index.html (${await sizeKb(nekonoteDest)}) [uncompressed]`)
