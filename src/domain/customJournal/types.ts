export type CustomTaxCategory =
  | 'auto'
  | 'exempt'
  | 'taxable_sales_10'
  | 'taxable_purchase_10'
  | 'taxable_purchase_8'

export const CUSTOM_TAX_CATEGORIES: readonly { value: CustomTaxCategory; label: string }[] = [
  { value: 'auto', label: '自動（ソフト既定 / 免税は対象外）' },
  { value: 'exempt', label: '対象外' },
  { value: 'taxable_purchase_10', label: '課税仕入 10%' },
  { value: 'taxable_purchase_8', label: '課税仕入 8%（軽減）' },
  { value: 'taxable_sales_10', label: '課税売上 10%' },
] as const

export const DEFAULT_CUSTOM_SHEET_ID = 'default'
export const DEFAULT_CUSTOM_SHEET_NAME = 'シート1'

export interface CustomJournalSheet {
  /** 一意ID */
  id: string
  /** シート名（例: ガソリン代、Wolt売上など） */
  name: string
  /** 会計ソフト書き出しに含めるか */
  includeInExport: boolean
}

export interface CustomJournalEntry {
  /** 一意ID */
  id: string
  /** 所属シートID */
  sheetId: string
  /** 取引日 (YYYY-MM-DD) */
  date: string
  /** 借方勘定科目 */
  debitAccount: string
  /** 借方補助科目（任意） */
  debitSubAccount: string
  /** 貸方勘定科目 */
  creditAccount: string
  /** 貸方補助科目（任意） */
  creditSubAccount: string
  /** 金額（正の整数円） */
  amount: number
  /** 摘要 */
  description: string
  /** 借方税区分 */
  debitTax: CustomTaxCategory
  /** 貸方税区分 */
  creditTax: CustomTaxCategory
}

export interface CustomJournalIssue {
  level: 'error' | 'warning'
  message: string
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const VALID_TAX_SET = new Set<string>(CUSTOM_TAX_CATEGORIES.map(c => c.value))

export function isValidCustomDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

export function normalizeCustomTaxCategory(raw: unknown): CustomTaxCategory {
  if (typeof raw === 'string' && VALID_TAX_SET.has(raw.trim())) {
    return raw.trim() as CustomTaxCategory
  }
  return 'auto'
}

export function createCustomSheetId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sheet-${crypto.randomUUID().slice(0, 8)}`
  }
  return `sheet-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

export function createDefaultCustomSheet(): CustomJournalSheet {
  return {
    id: DEFAULT_CUSTOM_SHEET_ID,
    name: DEFAULT_CUSTOM_SHEET_NAME,
    includeInExport: true,
  }
}

export function normalizeCustomJournalSheet(
  raw: Partial<CustomJournalSheet>,
  fallbackIndex = 1,
): CustomJournalSheet | null {
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : ''
  if (!id) return null
  const name = typeof raw.name === 'string' && raw.name.trim()
    ? raw.name.trim()
    : `シート${fallbackIndex}`
  return {
    id,
    name,
    includeInExport: raw.includeInExport !== false,
  }
}

export function ensureCustomSheets(
  sheets: readonly CustomJournalSheet[],
  entries: readonly CustomJournalEntry[],
): CustomJournalSheet[] {
  const byId = new Map<string, CustomJournalSheet>()
  for (const s of sheets) {
    if (s.id && !byId.has(s.id)) byId.set(s.id, { ...s })
  }
  if (byId.size === 0) {
    const def = createDefaultCustomSheet()
    byId.set(def.id, def)
  }
  for (const e of entries) {
    if (e.sheetId && !byId.has(e.sheetId)) {
      byId.set(e.sheetId, {
        id: e.sheetId,
        name: e.sheetId === DEFAULT_CUSTOM_SHEET_ID ? DEFAULT_CUSTOM_SHEET_NAME : e.sheetId,
        includeInExport: true,
      })
    }
  }
  return [...byId.values()]
}

export function createCustomJournalId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `cj-${crypto.randomUUID().slice(0, 8)}`
  }
  return `cj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

export function normalizeCustomJournalEntry(
  raw: Partial<CustomJournalEntry>,
  fallbackId?: string,
): CustomJournalEntry | null {
  const date = typeof raw.date === 'string' ? raw.date.trim() : ''
  const debitAccount = typeof raw.debitAccount === 'string' ? raw.debitAccount.trim() : ''
  const creditAccount = typeof raw.creditAccount === 'string' ? raw.creditAccount.trim() : ''
  if (!isValidCustomDate(date) || !debitAccount || !creditAccount) return null

  const amount = typeof raw.amount === 'number' && Number.isFinite(raw.amount)
    ? Math.round(raw.amount)
    : Number(String(raw.amount ?? '').replace(/[,円¥\s]/g, ''))
  if (!Number.isFinite(amount) || amount <= 0) return null

  const id = typeof raw.id === 'string' && raw.id.trim()
    ? raw.id.trim()
    : (fallbackId ?? createCustomJournalId())
  const sheetId = typeof raw.sheetId === 'string' && raw.sheetId.trim()
    ? raw.sheetId.trim()
    : DEFAULT_CUSTOM_SHEET_ID

  return {
    id,
    sheetId,
    date,
    debitAccount,
    debitSubAccount: typeof raw.debitSubAccount === 'string' ? raw.debitSubAccount.trim() : '',
    creditAccount,
    creditSubAccount: typeof raw.creditSubAccount === 'string' ? raw.creditSubAccount.trim() : '',
    amount,
    description: typeof raw.description === 'string' ? raw.description.trim() : '',
    debitTax: normalizeCustomTaxCategory(raw.debitTax),
    creditTax: normalizeCustomTaxCategory(raw.creditTax),
  }
}

export function sortCustomJournalEntries(entries: readonly CustomJournalEntry[]): CustomJournalEntry[] {
  return [...entries].sort(
    (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
  )
}

export function monthOfCustomJournalEntry(entry: CustomJournalEntry): number | null {
  if (!isValidCustomDate(entry.date)) return null
  return Number(entry.date.slice(5, 7))
}

export function isBankAccountName(name: string): boolean {
  const trimmed = name.trim()
  return trimmed === '普通預金' || trimmed === '当座預金'
}

export function validateCustomJournalEntry(
  entry: CustomJournalEntry,
  year: number,
): CustomJournalIssue[] {
  const issues: CustomJournalIssue[] = []
  if (!isValidCustomDate(entry.date)) {
    issues.push({ level: 'error', message: '日付が不正です' })
  } else if (Number(entry.date.slice(0, 4)) !== year) {
    issues.push({ level: 'error', message: `対象年度（${year}年）以外の日付です` })
  }
  if (!entry.debitAccount.trim()) {
    issues.push({ level: 'error', message: '借方勘定科目が未入力です' })
  }
  if (!entry.creditAccount.trim()) {
    issues.push({ level: 'error', message: '貸方勘定科目が未入力です' })
  }
  if (!Number.isFinite(entry.amount) || entry.amount <= 0) {
    issues.push({ level: 'error', message: '金額は1円以上の整数にしてください' })
  }
  if (isBankAccountName(entry.debitAccount) || isBankAccountName(entry.creditAccount)) {
    issues.push({
      level: 'warning',
      message: '普通預金・当座預金を含む仕訳は、会計ソフト側の銀行自動連携と二重計上になるおそれがあります',
    })
  }
  return issues
}

/** よく使う勘定科目の入力補助候補 */
export const COMMON_CUSTOM_ACCOUNTS: readonly string[] = [
  '車両費',
  '旅費交通費',
  '消耗品費',
  '通信費',
  '修繕費',
  '損害保険料',
  '租税公課',
  '支払手数料',
  '雑費',
  '売上高',
  '雑収入',
  '売掛金',
  '未収入金',
  '前払金',
  '未払金',
  '現金',
  '事業主借',
  '事業主貸',
] as const
