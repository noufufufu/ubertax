import type { CustomJournalEntry } from '../domain/customJournal/index.ts'
import type { AccountId, JournalEntry, LedgerAccountsMap } from '../domain/ledger/index.ts'
import { encodeCsvBytes } from './encoding.ts'
import { isBankAccountId } from './formats/shared.ts'
import type {
  ExpandedLine,
  ExportAccountKey,
  ExportContext,
  ExportFilePart,
  ExportFormatDefinition,
  ExportQuoting,
  ExportResult,
  ExportRow,
  ExportSubAccountMode,
  ExportTaxMode,
  ExportValidationIssue,
  SimplifiedClass,
} from './types.ts'

/**
 * フリーウェイ経理 Lite（基本の科目登録・個人）の標準科目コード初期マップ。
 * 実際の科目マスタと異なる場合は設定で上書き可能。
 */
export const defaultFreewayAccountCodes: Readonly<Record<string, string>> = {
  cash: '1100',
  bank: '1120',
  bankIn: '1120',
  bankOut: '1120',
  receivable: '1160',
  advance: '1412',
  settlementPayments: '1412',
  bankTransit: '1450',
  bankReturnTransit: '4140',
  depositsHeld: '4170',
  settlementReceipts: '4190',
  sales: '8000',
  transferFee: '8581',
  事業主貸: '3180',
  店主貸: '3180',
  事業主借: '7320',
  店主借: '7320',
  元入金: '7330',
  shokuchi: '000',
}

const NON_BANK_OWNER_ACCOUNTS = new Set(['事業主貸', '事業主借', '店主貸', '店主借'])

function isBankLineAccount(account: AccountId, accounts?: LedgerAccountsMap): boolean {
  if (!isBankAccountId(account)) return false
  const name = accounts?.[account]?.name?.trim()
  return !(name && NON_BANK_OWNER_ACCOUNTS.has(name))
}

export function isBankJournalEntry(entry: JournalEntry, accounts?: LedgerAccountsMap): boolean {
  return (
    entry.debit.some(l => isBankLineAccount(l.account, accounts))
    || entry.credit.some(l => isBankLineAccount(l.account, accounts))
  )
}

export function createExportContext(options: {
  year: number
  monthTag?: string
  accounts: LedgerAccountsMap
  excludeBank: boolean
  taxMode?: ExportTaxMode
  simplifiedClass?: SimplifiedClass
  bankAccountName?: string
  useSubAccounts?: boolean
  subAccountMode?: ExportSubAccountMode
  serviceTags?: Readonly<Record<string, string>>
  includeServiceTagInDescription?: boolean
  yayoiServiceTags?: Readonly<Record<string, string>>
  accountAliases?: Readonly<Partial<Record<ExportAccountKey, string>>>
  subAccounts?: Readonly<Partial<Record<ExportAccountKey, string>>>
  extraAllowedAccounts?: Iterable<string>
  freewayCompanyCode?: string
  freewayAccountCodes?: Readonly<Record<string, string>>
}): ExportContext {
  const accountAliases = options.accountAliases ?? {}
  const allowedAccountNames = new Set(
    Object.values(options.accounts)
      .filter((def): def is NonNullable<typeof def> => Boolean(def))
      .map(def => def.name),
  )
  for (const alias of Object.values(accountAliases)) {
    const trimmed = alias?.trim()
    if (trimmed) allowedAccountNames.add(trimmed)
  }
  if (options.extraAllowedAccounts) {
    for (const name of options.extraAllowedAccounts) {
      const trimmed = name.trim()
      if (trimmed) allowedAccountNames.add(trimmed)
    }
  }
  const subAccountMode: ExportSubAccountMode = options.subAccountMode
    ?? (options.useSubAccounts ? 'custom' : 'none')
  return {
    year: options.year,
    monthTag: options.monthTag ?? 'all',
    accounts: options.accounts,
    excludeBank: options.excludeBank,
    taxMode: options.taxMode ?? 'exempt',
    simplifiedClass: options.simplifiedClass ?? '5',
    bankAccountName: options.bankAccountName ?? '',
    useSubAccounts: subAccountMode !== 'none',
    subAccountMode,
    serviceTags: options.serviceTags ?? {},
    includeServiceTagInDescription: options.includeServiceTagInDescription ?? true,
    yayoiServiceTags: options.yayoiServiceTags ?? {},
    accountAliases,
    subAccounts: options.subAccounts ?? {},
    allowedAccountNames,
    freewayCompanyCode: options.freewayCompanyCode ?? '0',
    freewayAccountCodes: {
      ...defaultFreewayAccountCodes,
      ...(options.freewayAccountCodes ?? {}),
    },
  }
}

/** 中間 JSON（ExportRow[]）に対して単項目・行間バリデーションを実行する */
export function validateExportRows(
  format: ExportFormatDefinition,
  rows: readonly ExportRow[],
  ctx: ExportContext,
): ExportValidationIssue[] {
  const issues: ExportValidationIssue[] = []

  rows.forEach((row, index) => {
    const rowNo = index + 1
    for (const column of format.columns) {
      const value = row[column.key] ?? ''
      if (column.kind === 'const' && value !== column.value) {
        issues.push({
          row: rowNo,
          field: column.key,
          message: `${column.header}は固定値 "${column.value}" である必要があります`,
        })
        continue
      }
      if (column.kind === 'empty' && value !== '') {
        issues.push({
          row: rowNo,
          field: column.key,
          message: `${column.header}は空欄である必要があります`,
        })
        continue
      }
      if (column.kind === 'map') {
        const allRules = [
          ...(column.type?.rules ?? []),
          ...(column.rules ?? []),
        ]
        for (const rule of allRules) {
          const error = rule(value, row, ctx)
          if (error) {
            issues.push({ row: rowNo, field: column.key, message: `${column.header}: ${error}` })
          }
        }
      }
    }
  })

  for (const rowRule of format.rowRules ?? []) {
    issues.push(...rowRule(rows, ctx))
  }

  return issues
}

/** ソフト別標準科目との不一致や、推奨設定（口座名など）の不足を警告として収集する */
export function collectExportWarnings(
  format: ExportFormatDefinition,
  rows: readonly ExportRow[],
  ctx: ExportContext,
): ExportValidationIssue[] {
  const warnings: ExportValidationIssue[] = []
  if (format.standardAccounts) {
    const seenUnknown = new Set<string>()
    rows.forEach((row, index) => {
      for (const field of ['debitAccount', 'creditAccount'] as const) {
        const name = row[field] ?? ''
        if (name && !format.standardAccounts!.has(name) && !seenUnknown.has(name)) {
          seenUnknown.add(name)
          warnings.push({
            row: index + 1,
            field,
            message: `「${name}」は ${format.id} の標準科目一覧にないため、必要に応じて科目マッピングを行ってください`,
          })
        }
      }
    })
  }
  for (const warnRule of format.warnRules ?? []) {
    warnings.push(...warnRule(rows, ctx))
  }
  return warnings
}

function formatCsvCell(value: string, quoting: ExportQuoting): string {
  if (quoting === 'no-comma') {
    return value
  }
  if (/[",\r\n]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`
  }
  return value
}

/** 中間 JSON（ExportRow[]）を最終 CSV 文字列へシリアライズする */
export function serializeRowsToCsv(
  format: ExportFormatDefinition,
  rows: readonly ExportRow[],
): string {
  const lines: string[] = []
  if (format.hasHeader) {
    lines.push(format.columns.map(c => formatCsvCell(c.header, format.quoting)).join(','))
  }
  for (const row of rows) {
    lines.push(format.columns.map(c => formatCsvCell(row[c.key] ?? '', format.quoting)).join(','))
  }
  return lines.join(format.lineEnding)
}

/**
 * 伝票（1仕訳から展開された行ブロック）の途中で分割されないように、
 * maxRowsPerFile 以内でファイル単位のバッチへ分割する。
 */
function splitRowGroups(
  rowGroups: readonly ExportRow[][],
  maxRowsPerFile?: number,
): ExportRow[][] {
  if (!maxRowsPerFile || maxRowsPerFile <= 0) {
    return [rowGroups.flat()]
  }
  const batches: ExportRow[][] = []
  let current: ExportRow[] = []

  for (const group of rowGroups) {
    if (current.length > 0 && current.length + group.length > maxRowsPerFile) {
      batches.push(current)
      current = []
    }
    current.push(...group)
  }
  if (current.length > 0 || batches.length === 0) {
    batches.push(current)
  }
  return batches
}

function expandCustomEntry(entry: CustomJournalEntry, entryNo: number): ExpandedLine[] {
  const amount = BigInt(Math.round(entry.amount))
  return [{
    entryNo,
    lineIndex: 1,
    lineCount: 1,
    isFirst: true,
    isLast: true,
    date: entry.date,
    debitAccountId: null,
    debitAccount: entry.debitAccount.trim(),
    debitSubAccount: entry.debitSubAccount.trim(),
    debitAmount: amount,
    creditAccountId: null,
    creditAccount: entry.creditAccount.trim(),
    creditSubAccount: entry.creditSubAccount.trim(),
    creditAmount: amount,
    debitTaxOverride: entry.debitTax,
    creditTaxOverride: entry.creditTax,
    isCustom: true,
    description: entry.description.trim(),
  }]
}

/** 仕訳エントリ群から中間 JSON・バリデーション結果・最終 CSV（および必要に応じた分割パート）を一貫生成する */
export function runExport(
  format: ExportFormatDefinition,
  entries: readonly JournalEntry[],
  ctx: ExportContext,
  customEntries: readonly CustomJournalEntry[] = [],
): ExportResult {
  type ExportItem =
    | { kind: 'ledger'; date: string; order: number; entry: JournalEntry }
    | { kind: 'custom'; date: string; order: number; entry: CustomJournalEntry }

  const items: ExportItem[] = []
  let excludedEntryCount = 0

  entries.forEach((entry, idx) => {
    if (ctx.excludeBank && isBankJournalEntry(entry, ctx.accounts)) {
      excludedEntryCount += 1
      return
    }
    items.push({ kind: 'ledger', date: entry.date, order: idx, entry })
  })

  customEntries.forEach((entry, idx) => {
    items.push({ kind: 'custom', date: entry.date, order: entries.length + idx, entry })
  })

  items.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order)

  const rowGroups: ExportRow[][] = []
  items.forEach((item, index) => {
    const expanded = item.kind === 'ledger'
      ? format.expand(item.entry, index + 1, ctx)
      : expandCustomEntry(item.entry, index + 1)
    const groupRows: ExportRow[] = []
    for (const line of expanded) {
      const row: ExportRow = {}
      for (const column of format.columns) {
        if (column.kind === 'empty') {
          row[column.key] = ''
        } else if (column.kind === 'const') {
          row[column.key] = column.value
        } else {
          const raw = column.map(line, ctx)
          row[column.key] = column.type
            ? (column.type.format as (v: unknown, c: ExportContext) => string)(raw, ctx)
            : String(raw ?? '')
        }
      }
      groupRows.push(row)
    }
    rowGroups.push(groupRows)
  })

  const rows = rowGroups.flat()
  const issues = validateExportRows(format, rows, ctx)
  const warnings = collectExportWarnings(format, rows, ctx)
  const csv = serializeRowsToCsv(format, rows)

  const batches = splitRowGroups(rowGroups, format.maxRowsPerFile)
  const parts: ExportFilePart[] = batches.map((batchRows, idx) => {
    const partCsv = serializeRowsToCsv(format, batchRows)
    return {
      filename: format.filename(ctx, idx + 1, batches.length),
      rows: batchRows,
      csv: partCsv,
      bytes: encodeCsvBytes(partCsv, format.encoding),
    }
  })

  return {
    formatId: format.id,
    encoding: format.encoding,
    entryCount: items.length,
    excludedEntryCount,
    rows,
    issues,
    warnings,
    csv,
    parts,
  }
}
