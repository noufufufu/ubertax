import { runPdfStencil, type PdfSource } from '../pdf/stencilLoader.ts'
import dmcRule from './stencil-rule.json'
import { normalizeDmcStencilResult } from './normalize.ts'
import type { DmcPaymentStatement, DmcRawExtracted, DmcTransformedResult } from './types.ts'

export interface LoadDmcPdfOptions {
  fileName?: string
  signal?: AbortSignal
}

/**
 * ブラウザ環境で出前館の支払通知書 PDF を解析し、正規化済み明細オブジェクトを返す。
 */
export async function loadDmcPdf(
  source: PdfSource,
  options: LoadDmcPdfOptions = {},
): Promise<DmcPaymentStatement> {
  const { result, fileName } = await runPdfStencil<DmcRawExtracted, DmcTransformedResult>(source, dmcRule, {
    fileName: options.fileName,
    defaultFileName: 'dmc.pdf',
    signal: options.signal,
  })
  return normalizeDmcStencilResult(result, fileName)
}
