import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

const EXCLUDED_CMAP_RE = /^(Adobe-(GB1|CNS1|Korea1)|Uni(GB|CNS|KS)|GB|B5|CNS|ETen|HKscs|KSC)/
const BUILD_ID = new Date().toISOString()

function emitVersionManifestPlugin(buildId: string) {
  function buildVersionPayload(): string {
    let latest: unknown = null
    try {
      const changelogPath = resolve(import.meta.dirname, 'src', 'app', 'changelog.json')
      const raw = readFileSync(changelogPath, 'utf8')
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) {
        latest = parsed[0]
      }
    } catch {
      latest = null
    }
    return JSON.stringify({ buildId, latest }, null, 2) + '\n'
  }

  return {
    name: 'emit-version-manifest',
    configureServer(server: {
      middlewares: {
        use: (fn: (req: { url?: string }, res: { setHeader: (k: string, v: string) => void; end: (body: string) => void }, next: () => void) => void) => void
      }
    }) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] === '/version.json') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.setHeader('Cache-Control', 'no-store')
          res.end(buildVersionPayload())
          return
        }
        next()
      })
    },
    writeBundle(options: { dir?: string }) {
      const outDir = options.dir ?? resolve(import.meta.dirname, 'dist')
      mkdirSync(outDir, { recursive: true })
      writeFileSync(resolve(outDir, 'version.json'), buildVersionPayload(), 'utf8')
    },
  }
}

function copyPdfJsAssetsPlugin() {
  return {
    name: 'copy-pdfjs-assets',
    writeBundle(options: { dir?: string }) {
      const outDir = options.dir ?? resolve(import.meta.dirname, 'dist')
      const cmapsSrc = resolve(import.meta.dirname, 'node_modules', 'pdfjs-dist', 'cmaps')
      const cmapsDest = resolve(outDir, 'pdf-assets', 'cmaps')
      if (!existsSync(cmapsSrc)) return

      mkdirSync(cmapsDest, { recursive: true })
      cpSync(cmapsSrc, cmapsDest, {
        recursive: true,
        filter: (_src, dest) => {
          const name = dest.split(/[\\/]/).pop() ?? ''
          return !EXCLUDED_CMAP_RE.test(name)
        },
      })
    },
  }
}

export default defineConfig({
  define: {
    __APP_BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  plugins: [vue(), copyPdfJsAssetsPlugin(), emitVersionManifestPlugin(BUILD_ID)],
  resolve: {
    dedupe: ['pdfjs-dist', 'jsonata'],
    alias: [
      { find: /^pdfjs-dist$/, replacement: resolve(import.meta.dirname, 'node_modules/pdfjs-dist/build/pdf.mjs') },
      { find: /^jsonata$/, replacement: resolve(import.meta.dirname, 'node_modules/jsonata/jsonata.js') },
    ],
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/samples/**'],
  },
})
