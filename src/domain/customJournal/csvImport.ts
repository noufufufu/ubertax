import {
  createCustomJournalId,
  DEFAULT_CUSTOM_SHEET_ID,
  isValidCustomDate,
  type CustomJournalEntry,
} from './types.ts'

export interface ParsedCustomJournalImport {
  entries: CustomJournalEntry[]
  errors: string[]
}

type FieldKey = 'date' | 'debitAccount' | 'creditAccount' | 'amount' | 'description'

const HEADER_ALIASES: Readonly<Record<FieldKey, readonly string[]>> = {
  date: ['日付', '取引日', '取引日付', '発生日', '年月日', 'date'],
  debitAccount: ['借方勘定科目', '借方科目', '借方', 'debitaccount', 'debit'],
  creditAccount: ['貸方勘定科目', '貸方科目', '貸方', 'creditaccount', 'credit'],
  amount: ['金額', '金額（円）', '金額(円)', '金額円', 'amount', 'price'],
  description: ['摘要', '内容', 'メモ', '備考', '説明', 'description', 'memo'],
}

function normalizeHeaderToken(raw: string): string {
  return raw
    .trim()
    .replace(/^\uFEFF/, '')
    .replace(/[*＊必須]/g, '')
    .replace(/[\s_()（）-]/g, '')
    .toLowerCase()
}

function matchHeaderField(cell: string): FieldKey | null {
  const token = normalizeHeaderToken(cell)
  if (!token) return null
  for (const [key, aliases] of Object.entries(HEADER_ALIASES) as [FieldKey, readonly string[]][]) {
    if (aliases.some(alias => normalizeHeaderToken(alias) === token)) {
      return key
    }
  }
  if (token.includes('日付') || token.includes('取引日') || token.includes('発生日')) return 'date'
  if (token.includes('借方') && !token.includes('補助') && !token.includes('税')) return 'debitAccount'
  if (token.includes('貸方') && !token.includes('補助') && !token.includes('税')) return 'creditAccount'
  if (token.includes('金額')) return 'amount'
  if (token.includes('摘要') || token.includes('内容') || token.includes('メモ')) return 'description'
  return null
}

/** `2025/4/5` / `20250405` / `2025年4月5日` / `2025-04-05` を `YYYY-MM-DD` へ正規化する */
export function normalizeFlexibleDate(raw: string): string {
  const trimmed = raw.trim()
  if (isValidCustomDate(trimmed)) return trimmed
  const compact = trimmed.match(/^(\d{4})(\d{2})(\d{2})$/)
  if (compact) {
    const iso = `${compact[1]}-${compact[2]}-${compact[3]}`
    return isValidCustomDate(iso) ? iso : ''
  }
  const sep = trimmed.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/)
  if (sep) {
    const iso = `${sep[1]}-${sep[2].padStart(2, '0')}-${sep[3].padStart(2, '0')}`
    return isValidCustomDate(iso) ? iso : ''
  }
  return ''
}

function stripCodeFenceLines(rawText: string): string[] {
  const lines: string[] = []
  for (const raw of rawText.split(/\r?\n/)) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    if (trimmed.startsWith('```')) {
      // データ（またはヘッダ）を読み始めた後の閉じフェンス以降は、AIの後書き等なので打ち切る
      if (lines.length > 0) break
      continue
    }
    lines.push(trimmed)
  }
  return lines
}

function parseDelimitedLine(line: string, delimiter: ',' | '\t'): string[] {
  if (delimiter === '\t') {
    return line.split('\t').map(cell => cell.trim())
  }
  const cells: string[] = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        current += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      cells.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  cells.push(current.trim())
  return cells
}

function detectDelimiter(lines: readonly string[]): ',' | '\t' {
  for (const line of lines) {
    const tabCount = (line.match(/\t/g) ?? []).length
    const commaCount = (line.match(/,/g) ?? []).length
    if (tabCount > 0 && tabCount >= commaCount) return '\t'
    if (commaCount > 0) return ','
  }
  return ','
}

/**
 * CSV またはタブ区切りテキストから追加仕訳をパースする。
 * - コードブロック（```csv ... ```）が付いていても自動除去
 * - 1行目がヘッダ行ならフォーム項目名／英語名から列位置を自動マッピング
 * - ヘッダ行がなければ「日付, 借方勘定科目, 貸方勘定科目, 金額, 摘要」の順として解釈
 */
export function parseCustomJournalText(
  rawText: string,
  sheetId: string = DEFAULT_CUSTOM_SHEET_ID,
): ParsedCustomJournalImport {
  const rawLines = stripCodeFenceLines(rawText)

  if (rawLines.length === 0) {
    return { entries: [], errors: ['取り込むテキストを入力してください。'] }
  }

  const delimiter = detectDelimiter(rawLines)
  const parsedRows = rawLines.map(line => parseDelimitedLine(line, delimiter))

  const firstRowMatches = parsedRows[0].map(matchHeaderField)
  const recognizedCount = firstRowMatches.filter(Boolean).length

  let colMap: Partial<Record<FieldKey, number>>
  let startIndex = 0

  if (recognizedCount >= 3) {
    colMap = {}
    firstRowMatches.forEach((field, idx) => {
      if (field && colMap[field] === undefined) {
        colMap[field] = idx
      }
    })
    startIndex = 1
  } else {
    colMap = {
      date: 0,
      debitAccount: 1,
      creditAccount: 2,
      amount: 3,
      description: 4,
    }
  }

  const missingRequired: string[] = []
  if (colMap.date === undefined) missingRequired.push('日付')
  if (colMap.debitAccount === undefined) missingRequired.push('借方勘定科目')
  if (colMap.creditAccount === undefined) missingRequired.push('貸方勘定科目')
  if (colMap.amount === undefined) missingRequired.push('金額')
  if (missingRequired.length > 0) {
    return {
      entries: [],
      errors: [`ヘッダ行に必要な列が見つかりません: ${missingRequired.join('・')}`],
    }
  }

  const entries: CustomJournalEntry[] = []
  const errors: string[] = []

  for (let i = startIndex; i < parsedRows.length; i++) {
    const row = parsedRows[i]
    const lineNo = i + 1
    const rawDate = row[colMap.date!] ?? ''
    const date = normalizeFlexibleDate(rawDate)
    if (!date) {
      errors.push(`${lineNo}行目: 日付を解釈できません（"${rawDate}"）`)
      continue
    }

    const debitAccount = (row[colMap.debitAccount!] ?? '').trim()
    const creditAccount = (row[colMap.creditAccount!] ?? '').trim()
    if (!debitAccount || !creditAccount) {
      errors.push(`${lineNo}行目: 借方勘定科目と貸方勘定科目は必須です`)
      continue
    }

    const rawAmount = row[colMap.amount!] ?? ''
    const amountNum = Number(rawAmount.replace(/[,円¥￥\s]/g, ''))
    if (!rawAmount.trim() || !Number.isFinite(amountNum) || amountNum <= 0) {
      errors.push(`${lineNo}行目: 金額は1円以上の数値にしてください（"${rawAmount}"）`)
      continue
    }

    const description = colMap.description !== undefined ? (row[colMap.description] ?? '').trim() : ''

    entries.push({
      id: createCustomJournalId(),
      sheetId,
      date,
      debitAccount,
      debitSubAccount: '',
      creditAccount,
      creditSubAccount: '',
      amount: Math.round(amountNum),
      description,
      debitTax: 'auto',
      creditTax: 'auto',
    })
  }

  if (entries.length === 0 && errors.length === 0) {
    errors.push('データ行が見つかりませんでした。')
  }

  return { entries, errors }
}
