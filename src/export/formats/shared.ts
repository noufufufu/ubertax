import type { AccountId } from '../../domain/ledger/index.ts'
import type { ExportContext, ExportFormatId } from '../types.ts'

export const KANJI_CLASS: Record<string, string> = {
  '1': '一',
  '2': '二',
  '3': '三',
  '4': '四',
  '5': '五',
  '6': '六',
}

export function sanitizeCommaText(text: string, maxLen: number): string {
  return text.replaceAll(',', '、').replace(/[\r\n]+/g, ' ').slice(0, maxLen)
}

export function buildStandardExportFilename(
  formatId: Exclude<ExportFormatId, 'freeway'>,
  ctx: ExportContext,
  partIndex = 1,
  totalParts = 1,
): string {
  const suffix = totalParts > 1 ? `-part${partIndex}` : ''
  return `ubertax-${ctx.year}-${ctx.monthTag}-${formatId}${suffix}.csv`
}

export const STANDARD_ACCOUNTS = new Set([
  '現金',
  '普通預金',
  '売掛金',
  '未収入金',
  '仮払金',
  '預り金',
  '仮受金',
  '未払金',
  '売上高',
  '支払手数料',
  '事業主貸',
  '事業主借',
  '元入金',
])

export function isBankAccountId(id: AccountId | 'shokuchi'): boolean {
  return id === 'bank' || id === 'bankIn' || id === 'bankOut'
}
