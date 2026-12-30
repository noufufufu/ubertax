import {
  estimateRocketNowEndDate,
  estimateRocketNowPayoutDate,
  isValidIsoDate,
} from './types.ts'

export interface ParsedRocketNowRow {
  startDate: string
  endDate: string
  payoutDate: string
  detail: string
  deliveryCount: number | null
  amount: number
}

export interface ParsedRocketNowImport {
  rows: ParsedRocketNowRow[]
  errors: string[]
}

type FieldKey = 'startDate' | 'endDate' | 'payoutDate' | 'amount' | 'detail' | 'deliveryCount'

const HEADER_ALIASES: Readonly<Record<FieldKey, readonly string[]>> = {
  startDate: ['開始日', '開始日（週の始まり）', '開始日(週の始まり)', '週の始まり', '精算期間', '期間', '日付', 'startdate', 'date'],
  endDate: ['終了日', '締め日', '精算終了日', 'enddate'],
  payoutDate: ['支払日', '入金日', '振込日', 'payoutdate'],
  amount: ['売上', '売上（円・税込）', '売上(円・税込)', '売上円税込', '総支払額', '支払額', '金額', 'amount', 'sales'],
  detail: ['詳細', '摘要', '内容', 'メモ', 'detail', 'description'],
  deliveryCount: ['配達件数', '件数', 'deliverycount', 'count'],
}

function normalizeHeaderToken(raw: string): string {
  return raw
    .trim()
    .replace(/^\uFEFF/, '')
    .replace(/[*＊必須・]/g, '')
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
  if (token.includes('開始日') || token.includes('週の始') || token.includes('精算期間')) return 'startDate'
  if (token.includes('終了日') || token.includes('締め日')) return 'endDate'
  if (token.includes('支払日') || token.includes('入金日') || token.includes('振込日')) return 'payoutDate'
  if (token.includes('売上') || token.includes('支払額') || token.includes('金額')) return 'amount'
  if (token.includes('件数')) return 'deliveryCount'
  if (token.includes('詳細') || token.includes('摘要')) return 'detail'
  return null
}

function normalizeSingleDate(raw: string): string {
  const trimmed = raw.trim()
  if (isValidIsoDate(trimmed)) return trimmed
  const compact = trimmed.match(/^(\d{4})(\d{2})(\d{2})$/)
  if (compact) {
    const iso = `${compact[1]}-${compact[2]}-${compact[3]}`
    return isValidIsoDate(iso) ? iso : ''
  }
  const sep = trimmed.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/)
  if (sep) {
    const iso = `${sep[1]}-${sep[2].padStart(2, '0')}-${sep[3].padStart(2, '0')}`
    return isValidIsoDate(iso) ? iso : ''
  }
  return ''
}

/** `2025/04/02〜2025/04/08` のような期間表記が来た場合は先頭の日付を抽出する */
function extractDateFromCell(raw: string): string {
  const direct = normalizeSingleDate(raw)
  if (direct) return direct
  const rangePart = raw.split(/[〜~～]|(?:\s+-\s+)/)[0] ?? ''
  return normalizeSingleDate(rangePart)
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
 * CSV またはタブ区切りテキストから RocketNow の週次明細をパースする。
 * - コードブロック（```csv ... ```）が付いていても自動除去
 * - 1行目がヘッダ行ならフォーム項目名／英語名から列位置を自動マッピング
 * - ヘッダ行がなければ「開始日, 売上」の2列順として解釈
 */
export function parseRocketNowText(rawText: string): ParsedRocketNowImport {
  const rawLines = stripCodeFenceLines(rawText)

  if (rawLines.length === 0) {
    return { rows: [], errors: ['取り込むテキストを入力してください。'] }
  }

  const delimiter = detectDelimiter(rawLines)
  const parsedRows = rawLines.map(line => parseDelimitedLine(line, delimiter))

  const firstRowMatches = parsedRows[0].map(matchHeaderField)
  const recognizedCount = firstRowMatches.filter(Boolean).length

  let colMap: Partial<Record<FieldKey, number>>
  let startIndex = 0

  if (recognizedCount >= 2) {
    colMap = {}
    firstRowMatches.forEach((field, idx) => {
      if (field && colMap[field] === undefined) {
        colMap[field] = idx
      }
    })
    startIndex = 1
  } else {
    colMap = {
      startDate: 0,
      amount: 1,
    }
  }

  const missingRequired: string[] = []
  if (colMap.startDate === undefined) missingRequired.push('開始日（週の始まり）')
  if (colMap.amount === undefined) missingRequired.push('売上')
  if (missingRequired.length > 0) {
    return {
      rows: [],
      errors: [`ヘッダ行に必要な列が見つかりません: ${missingRequired.join('・')}`],
    }
  }

  const rows: ParsedRocketNowRow[] = []
  const errors: string[] = []

  for (let i = startIndex; i < parsedRows.length; i++) {
    const row = parsedRows[i]
    const lineNo = i + 1
    const rawStart = row[colMap.startDate!] ?? ''
    const startDate = extractDateFromCell(rawStart)
    if (!startDate) {
      errors.push(`${lineNo}行目: 開始日を解釈できません（"${rawStart}"）`)
      continue
    }

    const rawAmount = row[colMap.amount!] ?? ''
    const amountNum = Number(rawAmount.replace(/[,円¥￥\s]/g, ''))
    if (!rawAmount.trim() || !Number.isFinite(amountNum) || amountNum <= 0) {
      errors.push(`${lineNo}行目: 売上は1円以上の数値にしてください（"${rawAmount}"）`)
      continue
    }

    const rawEnd = colMap.endDate !== undefined ? (row[colMap.endDate] ?? '') : ''
    const parsedEnd = normalizeSingleDate(rawEnd)
    const endDate = parsedEnd && parsedEnd >= startDate ? parsedEnd : estimateRocketNowEndDate(startDate)

    const rawPayout = colMap.payoutDate !== undefined ? (row[colMap.payoutDate] ?? '') : ''
    const parsedPayout = normalizeSingleDate(rawPayout)
    const payoutDate = parsedPayout || estimateRocketNowPayoutDate(endDate)

    const detail = colMap.detail !== undefined && (row[colMap.detail] ?? '').trim()
      ? (row[colMap.detail] ?? '').trim()
      : '配達'

    let deliveryCount: number | null = null
    if (colMap.deliveryCount !== undefined) {
      const rawCount = (row[colMap.deliveryCount] ?? '').replace(/[,件\s]/g, '')
      if (rawCount) {
        const countNum = Number(rawCount)
        if (Number.isFinite(countNum) && countNum >= 0) {
          deliveryCount = Math.round(countNum)
        }
      }
    }

    rows.push({
      startDate,
      endDate,
      payoutDate,
      detail,
      deliveryCount,
      amount: Math.round(amountNum),
    })
  }

  if (rows.length === 0 && errors.length === 0) {
    errors.push('データ行が見つかりませんでした。')
  }

  return { rows, errors }
}
