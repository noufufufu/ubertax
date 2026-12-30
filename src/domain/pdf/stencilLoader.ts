import type { PdfDocumentLike, RunStencilResult, StencilRule } from 'pdfstencil'

let runtimePromise: Promise<{
  getDocument: typeof import('pdfjs-dist').getDocument
  runStencil: typeof import('pdfstencil').runStencil
}> | null = null

async function loadPdfRuntime() {
  if (!runtimePromise) {
    runtimePromise = (async () => {
      const [pdfjs, workerModule, stencil] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
        import('pdfstencil'),
      ])
      pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default
      return {
        getDocument: pdfjs.getDocument,
        runStencil: stencil.runStencil,
      }
    })()
  }
  return runtimePromise
}

function getPdfAssetBaseUrl(): string {
  const base = import.meta.env.BASE_URL || '/'
  if (import.meta.env.DEV) {
    return new URL(`${base}node_modules/pdfjs-dist/`, document.baseURI).href
  }
  return new URL(`${base}pdf-assets/`, document.baseURI).href
}

export type PdfSource = File | ArrayBuffer | Uint8Array

async function toUint8Array(
  source: PdfSource,
  defaultFileName: string,
): Promise<{ data: Uint8Array; fileName: string }> {
  if (source instanceof Uint8Array) {
    return { data: source, fileName: defaultFileName }
  }
  if (source instanceof ArrayBuffer) {
    return { data: new Uint8Array(source), fileName: defaultFileName }
  }
  const buffer = await source.arrayBuffer()
  return { data: new Uint8Array(buffer), fileName: source.name }
}

export interface RunPdfStencilOptions {
  fileName?: string
  defaultFileName: string
  signal?: AbortSignal
}

/**
 * ブラウザ環境で PDF を読み込み、pdfstencil のルールを実行して結果を返す。
 */
export async function runPdfStencil<TRaw, TTransformed>(
  source: PdfSource,
  rule: Record<string, unknown>,
  options: RunPdfStencilOptions,
): Promise<{ result: RunStencilResult<TRaw, TTransformed>; fileName: string }> {
  const { getDocument, runStencil } = await loadPdfRuntime()
  const { data, fileName: detectedName } = await toUint8Array(source, options.defaultFileName)
  const fileName = options.fileName ?? detectedName
  const assets = getPdfAssetBaseUrl()

  const loadingTask = getDocument({
    data,
    fontExtraProperties: true,
    cMapUrl: `${assets}cmaps/`,
    cMapPacked: true,
  })

  const onAbort = () => {
    void loadingTask.destroy()
  }
  options.signal?.addEventListener('abort', onAbort, { once: true })

  try {
    const doc = await loadingTask.promise
    options.signal?.throwIfAborted()
    const result = await runStencil<TRaw, TTransformed>(
      doc as unknown as PdfDocumentLike,
      rule as StencilRule,
      {
        signal: options.signal,
      },
    )
    return { result, fileName }
  } finally {
    options.signal?.removeEventListener('abort', onAbort)
    await loadingTask.destroy()
  }
}
