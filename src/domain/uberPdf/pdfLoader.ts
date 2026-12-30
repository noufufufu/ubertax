import { runPdfStencil, type PdfSource } from '../pdf/stencilLoader.ts'
import uberRule from './stencil-rule.json'
import { normalizeUberStencilResult } from './normalize.ts'
import type { UberPdfRawExtracted, UberPdfTransformedResult, UberWeeklyStatement } from './types.ts'

export interface LoadUberPdfOptions {
  fileName?: string
  hintYear?: number
  signal?: AbortSignal
}

/**
 * ブラウザ環境で Uber Eats の売上明細（週明細）PDF を解析し、正規化済み週明細オブジェクトを返す。
 */
export async function loadUberPdf(
  source: PdfSource,
  options: LoadUberPdfOptions = {},
): Promise<UberWeeklyStatement> {
  const { result, fileName } = await runPdfStencil<UberPdfRawExtracted, UberPdfTransformedResult>(source, uberRule, {
    fileName: options.fileName,
    defaultFileName: 'uber-statement.pdf',
    signal: options.signal,
  })
  return normalizeUberStencilResult(result, fileName, { hintYear: options.hintYear })
}
