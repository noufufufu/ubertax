import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

const EXCLUDED_CMAP_RE = /^(Adobe-(GB1|CNS1|Korea1)|Uni(GB|CNS|KS)|GB|B5|CNS|ETen|HKscs|KSC)/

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
  plugins: [vue(), copyPdfJsAssetsPlugin()],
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
