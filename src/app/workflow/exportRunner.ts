import type { CustomJournalEntry } from '../../domain/customJournal/index.ts'
import {
  ChartOfAccounts,
  type AccountId,
  type CommonLedgerSettings,
  type JournalEntry,
} from '../../domain/ledger/index.ts'
import {
  createExportContext,
  runExport,
  type ExportAccountKey,
  type ExportFilePart,
  type ExportFormatDefinition,
  type ExportResult,
} from '../../export/index.ts'
import { pad2 } from '../../util/date.ts'
import type { SoftwareExportSettings } from '../storage/exportStorage.ts'

export interface ExportAccountCatalogItem {
  key: ExportAccountKey
  label: string
  subPlaceholder?: string
}

export const EXPORT_ACCOUNT_CATALOG: readonly ExportAccountCatalogItem[] = [
  { key: 'sales', label: '売上', subPlaceholder: '例: Uber' },
  { key: 'receivable', label: '売掛金', subPlaceholder: '例: Uber' },
  { key: 'cash', label: '現金' },
  { key: 'depositsHeld', label: '預り金', subPlaceholder: '例: Uber' },
  { key: 'advance', label: '仮払金（過剰送金）' },
  { key: 'settlementPayments', label: '仮払金（週締め前返還）' },
  { key: 'bankTransit', label: '未収入金（入金中間）' },
  { key: 'bankReturnTransit', label: '未払金（送金中間）' },
  { key: 'settlementReceipts', label: '仮受金（過入金）' },
]

export const FREEWAY_CODE_LABELS: readonly { key: string; label: string }[] = [
  ...EXPORT_ACCOUNT_CATALOG.map(({ key, label }) => ({ key, label })),
  { key: '事業主貸', label: '事業主貸（店主貸）' },
  { key: '事業主借', label: '事業主借（店主借）' },
  { key: 'shokuchi', label: '諸口（複合仕訳分割用）' },
]

export function resolveExportAccountDisplayName(
  key: ExportAccountKey,
  common: CommonLedgerSettings,
): string {
  if (key === 'shokuchi') return '諸口'
  const chart = new ChartOfAccounts(common.accountNames)
  return chart.accounts[key as AccountId]?.name
    ?? EXPORT_ACCOUNT_CATALOG.find(c => c.key === key)?.label
    ?? key
}

export function buildMonthTag(months: readonly number[]): string {
  if (months.length === 12) return 'all'
  return [...months].sort((a, b) => a - b).map(pad2).join('-')
}

export function executeSoftwareExport(options: {
  year: number
  months: readonly number[]
  format: ExportFormatDefinition
  entries: readonly JournalEntry[]
  customEntries?: readonly CustomJournalEntry[]
  common: CommonLedgerSettings
  settings: SoftwareExportSettings
  serviceTags?: Readonly<Record<string, string>>
}): ExportResult {
  const { year, months, format, entries, customEntries = [], common, settings, serviceTags } = options
  const chart = new ChartOfAccounts(common.accountNames)
  const extraAllowedAccounts = new Set<string>()
  for (const ce of customEntries) {
    if (ce.debitAccount.trim()) extraAllowedAccounts.add(ce.debitAccount.trim())
    if (ce.creditAccount.trim()) extraAllowedAccounts.add(ce.creditAccount.trim())
  }
  const ctx = createExportContext({
    year,
    monthTag: buildMonthTag(months),
    accounts: chart.accounts,
    excludeBank: true,
    taxMode: settings.useTaxCategory ? common.taxMode : 'blank',
    simplifiedClass: common.simplifiedClass,
    bankAccountName: '',
    useSubAccounts: settings.subAccountMode !== 'none',
    subAccountMode: settings.subAccountMode,
    serviceTags: serviceTags ?? {},
    includeServiceTagInDescription: settings.includeServiceTagInDescription,
    yayoiServiceTags: settings.yayoiServiceTags,
    accountAliases: settings.accountAliases,
    subAccounts: settings.subAccounts,
    extraAllowedAccounts,
    freewayCompanyCode: settings.freewayCompanyCode,
    freewayAccountCodes: settings.freewayAccountCodes,
  })
  return runExport(format, entries, ctx, customEntries)
}

export function downloadExportFile(part: ExportFilePart, encoding: string): void {
  const mime = encoding === 'shift-jis' ? 'text/csv;charset=shift_jis' : 'text/csv;charset=utf-8'
  const buffer = new Uint8Array(part.bytes)
  const blob = new Blob([buffer], { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = part.filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
