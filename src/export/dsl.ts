import type { AccountId, JournalEntry } from '../domain/ledger/index.ts'
import { findNonShiftJisChars } from './encoding.ts'
import { isBankAccountId } from './formats/shared.ts'
import type {
  ColumnDef,
  EntryExpander,
  ExpandedLine,
  ExportContext,
  ExportValidationIssue,
  FieldType,
  RowRule,
  ValueRule,
} from './types.ts'

export function col<T>(spec: {
  key: string
  header: string
  map: (line: ExpandedLine, ctx: ExportContext) => T
  type?: FieldType<T>
  rules?: readonly ValueRule[]
}): ColumnDef {
  return {
    kind: 'map',
    key: spec.key,
    header: spec.header,
    map: spec.map,
    type: spec.type as FieldType<never> | undefined,
    rules: spec.rules,
  }
}

export function constCol(key: string, header: string, value: string): ColumnDef {
  return { kind: 'const', key, header, value }
}

export function emptyCol(key: string, header: string): ColumnDef {
  return { kind: 'empty', key, header }
}

export const rules = {
  required: (label?: string): ValueRule => value => (
    value.trim().length > 0 ? null : `${label ?? '値'}は必須です`
  ),

  maxLen: (max: number): ValueRule => value => (
    value.length <= max ? null : `${max}文字以内である必要があります（現在 ${value.length}文字）`
  ),

  maxDigits: (max: number): ValueRule => value => (
    value === '' || (/^\d+$/.test(value) && value.length <= max)
      ? null
      : `${max}桁以内の半角整数である必要があります`
  ),

  fixedDigits: (len: number): ValueRule => value => (
    new RegExp(`^\\d{${len}}$`).test(value)
      ? null
      : `${len}桁の半角数字である必要があります（現在: "${value}"）`
  ),

  oneOf: (allowed: readonly string[]): ValueRule => value => (
    allowed.includes(value) ? null : `許可されていない値です: "${value}"`
  ),

  digitsOnly: (value => (
    /^\d+$/.test(value) ? null : '半角数字のみ指定できます'
  )) satisfies ValueRule,

  optionalNonNegativeInt: (value => (
    value === '' || /^\d+$/.test(value) ? null : '0以上の整数または空欄である必要があります'
  )) satisfies ValueRule,

  noComma: (value => (
    value.includes(',') ? '半角カンマ(,)は使用できません' : null
  )) satisfies ValueRule,

  noDoubleQuote: (value => (
    value.includes('"') ? 'ダブルクォーテーション(")は使用できません' : null
  )) satisfies ValueRule,

  noNewline: (value => (
    /[\r\n]/.test(value) ? 'セル内改行は使用できません' : null
  )) satisfies ValueRule,

  shiftJisSafe: (value => {
    const invalid = findNonShiftJisChars(value)
    return invalid.length === 0 ? null : `Shift-JISで表現できない文字が含まれています: ${invalid.join('')}`
  }) satisfies ValueRule,

  dateSlash: (value => (
    /^\d{4}\/\d{2}\/\d{2}$/.test(value) ? null : '日付は YYYY/MM/DD 形式である必要があります'
  )) satisfies ValueRule,

  inFiscalYear: ((value, _row, ctx) => {
    const match = /^(\d{4})[-/]/.exec(value)
    if (!match) return null
    return Number(match[1]) === ctx.year
      ? null
      : `対象年度（${ctx.year}年）以外の取引日付です: ${value}`
  }) satisfies ValueRule,

  inAllowedAccounts: ((value, _row, ctx) => (
    value === '' || ctx.allowedAccountNames.has(value) || value === '諸口'
      ? null
      : `帳簿設定に存在しない勘定科目です: "${value}"`
  )) satisfies ValueRule,

  requiredIfPresent: (otherKey: string, label: string): ValueRule => (value, row) => (
    row[otherKey] && row[otherKey] !== '0' && !value ? `${label}が必要です` : null
  ),
}

export const types = {
  dateSlash: {
    format: (isoDate: string) => isoDate.replaceAll('-', '/'),
    rules: [rules.dateSlash],
  } satisfies FieldType<string>,

  optionalAmount: {
    format: (amount: bigint | null) => (amount !== null ? amount.toString() : ''),
    rules: [rules.optionalNonNegativeInt],
  } satisfies FieldType<bigint | null>,

  /** 弥生形式のように、複合仕訳の片側空行でも金額列に '0' が必須な金額型 */
  requiredAmountOrZero: {
    format: (amount: bigint | null) => (amount !== null ? amount.toString() : '0'),
    rules: [rules.digitsOnly],
  } satisfies FieldType<bigint | null>,

  int: {
    format: (n: number) => String(n),
    rules: [rules.digitsOnly],
  } satisfies FieldType<number>,
}

function accountNameOf(id: AccountId, ctx: ExportContext): string {
  const alias = ctx.accountAliases[id]?.trim()
  return alias || ctx.accounts[id]?.name || id
}

function subAccountOf(
  id: AccountId | 'shokuchi',
  accountName: string,
  serviceId: string | undefined,
  ctx: ExportContext,
): string {
  if (isBankAccountId(id) && accountName === '普通預金' && ctx.bankAccountName.trim()) {
    return ctx.bankAccountName.trim()
  }
  if (ctx.subAccountMode === 'service') {
    if (id === 'cash' || id === 'shokuchi' || isBankAccountId(id)) return ''
    if (!serviceId) return ''
    return ctx.serviceTags[serviceId]?.trim() ?? ''
  }
  if (ctx.subAccountMode === 'custom') {
    const explicit = ctx.subAccounts[id]?.trim()
    if (explicit) return explicit
  }
  return ''
}

function descriptionOf(entry: JournalEntry, ctx: ExportContext): string {
  if (!ctx.includeServiceTagInDescription || !entry.serviceId) return entry.description
  const rawTag = ctx.serviceTags[entry.serviceId]?.trim()
  if (!rawTag) return entry.description
  const prefix = rawTag.startsWith('[') && rawTag.endsWith(']') ? rawTag : `[${rawTag}]`
  if (entry.description.startsWith(`${prefix} `) || entry.description === prefix) {
    return entry.description
  }
  return `${prefix} ${entry.description}`
}

export const expanders = {
  /** 1つの仕訳エントリ（複合仕訳を含む）を借方・貸方ペア行（1:n）に展開する */
  pairedLines: ((entry: JournalEntry, entryNo: number, ctx: ExportContext): ExpandedLine[] => {
    const lineCount = Math.max(entry.debit.length, entry.credit.length, 1)
    const description = descriptionOf(entry, ctx)
    const lines: ExpandedLine[] = []
    for (let i = 0; i < lineCount; i++) {
      const debit = entry.debit[i]
      const credit = entry.credit[i]
      const debitName = debit ? accountNameOf(debit.account, ctx) : ''
      const creditName = credit ? accountNameOf(credit.account, ctx) : ''
      lines.push({
        entryNo,
        serviceId: entry.serviceId,
        lineIndex: i + 1,
        lineCount,
        isFirst: i === 0,
        isLast: i === lineCount - 1,
        date: entry.date,
        debitAccountId: debit ? debit.account : null,
        debitAccount: debitName,
        debitSubAccount: debit ? subAccountOf(debit.account, debitName, entry.serviceId, ctx) : '',
        debitAmount: debit ? debit.amount : null,
        creditAccountId: credit ? credit.account : null,
        creditAccount: creditName,
        creditSubAccount: credit ? subAccountOf(credit.account, creditName, entry.serviceId, ctx) : '',
        creditAmount: credit ? credit.amount : null,
        description,
      })
    }
    return lines
  }) satisfies EntryExpander,

  /**
   * 1行＝借方1・貸方1・単一金額列のソフト（フリーウェイ経理等）向けに、
   * 複合仕訳を「諸口」勘定経由の単一仕訳列へ分割展開する。
   */
  shokuchiLines: ((entry: JournalEntry, entryNo: number, ctx: ExportContext): ExpandedLine[] => {
    const description = descriptionOf(entry, ctx)
    if (entry.debit.length === 1 && entry.credit.length === 1) {
      const d = entry.debit[0]
      const c = entry.credit[0]
      const debitName = accountNameOf(d.account, ctx)
      const creditName = accountNameOf(c.account, ctx)
      return [{
        entryNo,
        serviceId: entry.serviceId,
        lineIndex: 1,
        lineCount: 1,
        isFirst: true,
        isLast: true,
        date: entry.date,
        debitAccountId: d.account,
        debitAccount: debitName,
        debitSubAccount: subAccountOf(d.account, debitName, entry.serviceId, ctx),
        debitAmount: d.amount,
        creditAccountId: c.account,
        creditAccount: creditName,
        creditSubAccount: subAccountOf(c.account, creditName, entry.serviceId, ctx),
        creditAmount: c.amount,
        description,
      }]
    }

    const totalLines = entry.debit.length + entry.credit.length
    const lines: ExpandedLine[] = []
    let lineIndex = 0

    for (const d of entry.debit) {
      lineIndex += 1
      const debitName = accountNameOf(d.account, ctx)
      lines.push({
        entryNo,
        serviceId: entry.serviceId,
        lineIndex,
        lineCount: totalLines,
        isFirst: lineIndex === 1,
        isLast: lineIndex === totalLines,
        date: entry.date,
        debitAccountId: d.account,
        debitAccount: debitName,
        debitSubAccount: subAccountOf(d.account, debitName, entry.serviceId, ctx),
        debitAmount: d.amount,
        creditAccountId: 'shokuchi',
        creditAccount: '諸口',
        creditSubAccount: '',
        creditAmount: d.amount,
        description,
      })
    }
    for (const c of entry.credit) {
      lineIndex += 1
      const creditName = accountNameOf(c.account, ctx)
      lines.push({
        entryNo,
        serviceId: entry.serviceId,
        lineIndex,
        lineCount: totalLines,
        isFirst: lineIndex === 1,
        isLast: lineIndex === totalLines,
        date: entry.date,
        debitAccountId: 'shokuchi',
        debitAccount: '諸口',
        debitSubAccount: '',
        debitAmount: c.amount,
        creditAccountId: c.account,
        creditAccount: creditName,
        creditSubAccount: subAccountOf(c.account, creditName, entry.serviceId, ctx),
        creditAmount: c.amount,
        description,
      })
    }
    return lines
  }) satisfies EntryExpander,
}

export const rowRules = {
  /** 伝票番号（groupKey）ごとに借方合計＝貸方合計（かつ > 0）を検証する */
  balancedByGroupKey: (groupKey: string, debitKey: string, creditKey: string): RowRule => (rows) => {
    const issues: ExportValidationIssue[] = []
    const groups = new Map<string, { debit: bigint; credit: bigint; firstRow: number }>()

    rows.forEach((row, index) => {
      const key = row[groupKey] ?? ''
      const d = row[debitKey] ? BigInt(row[debitKey]) : 0n
      const c = row[creditKey] ? BigInt(row[creditKey]) : 0n
      const existing = groups.get(key)
      if (existing) {
        existing.debit += d
        existing.credit += c
      } else {
        groups.set(key, { debit: d, credit: c, firstRow: index + 1 })
      }
    })

    for (const [key, { debit, credit, firstRow }] of groups) {
      if (debit !== credit) {
        issues.push({
          row: firstRow,
          field: debitKey,
          message: `伝票(${key})の借方合計(${debit})と貸方合計(${credit})が一致しません`,
        })
      } else if (debit <= 0n) {
        issues.push({
          row: firstRow,
          field: debitKey,
          message: `伝票(${key})の金額が0以下です`,
        })
      }
    }
    return issues
  },

  /** 同一伝票番号がCSV内で連続して並んでいることを検証する */
  contiguousGroups: (groupKey: string): RowRule => (rows) => {
    const issues: ExportValidationIssue[] = []
    const closed = new Set<string>()
    let current: string | null = null

    rows.forEach((row, index) => {
      const key = row[groupKey] ?? ''
      if (key !== current) {
        if (current !== null) closed.add(current)
        if (closed.has(key)) {
          issues.push({
            row: index + 1,
            field: groupKey,
            message: `伝票(${key})の行が連続していません`,
          })
        }
        current = key
      }
    })
    return issues
  },

  /** 同一伝票内の最大行数制限を検証する */
  maxLinesPerGroup: (groupKey: string, maxLines: number): RowRule => (rows) => {
    const issues: ExportValidationIssue[] = []
    const counts = new Map<string, { count: number; firstRow: number }>()

    rows.forEach((row, index) => {
      const key = row[groupKey] ?? ''
      const info = counts.get(key)
      if (info) info.count += 1
      else counts.set(key, { count: 1, firstRow: index + 1 })
    })

    for (const [key, { count, firstRow }] of counts) {
      if (count > maxLines) {
        issues.push({
          row: firstRow,
          field: groupKey,
          message: `伝票(${key})の行数が上限（${maxLines}行）を超えています（${count}行）`,
        })
      }
    }
    return issues
  },

  /** 同一伝票内で指定フィールド（取引日など）が一致していることを検証する */
  sameValueInGroup: (groupKey: string, fieldKey: string, label: string): RowRule => (rows) => {
    const issues: ExportValidationIssue[] = []
    const firstValue = new Map<string, string>()

    rows.forEach((row, index) => {
      const key = row[groupKey] ?? ''
      const value = row[fieldKey] ?? ''
      const expected = firstValue.get(key)
      if (expected === undefined) {
        firstValue.set(key, value)
      } else if (expected !== value) {
        issues.push({
          row: index + 1,
          field: fieldKey,
          message: `伝票(${key})内で${label}が一致しません（${expected} ≠ ${value}）`,
        })
      }
    })
    return issues
  },

  /** 弥生形式の識別フラグ遷移（2000 / 2110→2100*→2101）・1行目借貸必須・20行上限・貸借一致を検証する */
  yayoiFlagSequenceAndBalance: (
    flagKey: string,
    debitAccountKey: string,
    creditAccountKey: string,
    debitAmountKey: string,
    creditAmountKey: string,
    maxCompoundLines = 20,
  ): RowRule => (rows) => {
    const issues: ExportValidationIssue[] = []
    let inCompound = false
    let compoundLines = 0
    let compoundStartRow = 0
    let debitSum = 0n
    let creditSum = 0n

    rows.forEach((row, index) => {
      const rowNo = index + 1
      const flag = row[flagKey]
      const d = row[debitAmountKey] ? BigInt(row[debitAmountKey]) : 0n
      const c = row[creditAmountKey] ? BigInt(row[creditAmountKey]) : 0n

      if (flag === '2000') {
        if (inCompound) {
          issues.push({ row: rowNo, field: flagKey, message: '複合仕訳が2101で閉じる前に単一仕訳(2000)が出現しました' })
        }
        if (!row[debitAccountKey] || !row[creditAccountKey]) {
          issues.push({ row: rowNo, field: debitAccountKey, message: '単一仕訳(2000)は借方・貸方勘定科目ともに必須です' })
        }
        if (d !== c || d <= 0n) {
          issues.push({ row: rowNo, field: debitAmountKey, message: '単一仕訳の借方・貸方金額が一致しません' })
        }
      } else if (flag === '2110') {
        if (inCompound) {
          issues.push({ row: rowNo, field: flagKey, message: '前の複合仕訳が2101で閉じていません' })
        }
        if (!row[debitAccountKey] || !row[creditAccountKey]) {
          issues.push({ row: rowNo, field: debitAccountKey, message: '複合仕訳の1行目(2110)は借方・貸方勘定科目ともに必須です' })
        }
        inCompound = true
        compoundLines = 1
        compoundStartRow = rowNo
        debitSum = d
        creditSum = c
      } else if (flag === '2100') {
        if (!inCompound) {
          issues.push({ row: rowNo, field: flagKey, message: '開始行(2110)なしで中間行(2100)が出現しました' })
        }
        compoundLines += 1
        debitSum += d
        creditSum += c
      } else if (flag === '2101') {
        if (!inCompound) {
          issues.push({ row: rowNo, field: flagKey, message: '開始行(2110)なしで末尾行(2101)が出現しました' })
        }
        compoundLines += 1
        debitSum += d
        creditSum += c
        if (compoundLines > maxCompoundLines) {
          issues.push({
            row: compoundStartRow,
            field: flagKey,
            message: `複合仕訳の行数が上限（${maxCompoundLines}行）を超えています（${compoundLines}行）`,
          })
        }
        if (debitSum !== creditSum || debitSum <= 0n) {
          issues.push({ row: rowNo, field: debitAmountKey, message: '複合仕訳の借方合計と貸方合計が一致しません' })
        }
        inCompound = false
      }
    })

    if (inCompound) {
      issues.push({ row: rows.length, field: flagKey, message: '最後の複合仕訳が2101で閉じていません' })
    }
    return issues
  },

  /** 諸口分割形式（単一金額列）で、諸口勘定の借方合計＝貸方合計（相殺ゼロ）を検証する */
  shokuchiBalanced: (debitCodeKey: string, creditCodeKey: string, amountKey: string, shokuchiCodeGetter: (ctx: ExportContext) => string): RowRule => (rows, ctx) => {
    const shokuchiCode = shokuchiCodeGetter(ctx)
    let debitShokuchi = 0n
    let creditShokuchi = 0n
    for (const row of rows) {
      const amt = row[amountKey] ? BigInt(row[amountKey]) : 0n
      if (row[debitCodeKey] === shokuchiCode) debitShokuchi += amt
      if (row[creditCodeKey] === shokuchiCode) creditShokuchi += amt
    }
    if (debitShokuchi !== creditShokuchi) {
      return [{
        row: 1,
        field: amountKey,
        message: `諸口勘定の借方合計(${debitShokuchi})と貸方合計(${creditShokuchi})が一致しません`,
      }]
    }
    return []
  },
}
