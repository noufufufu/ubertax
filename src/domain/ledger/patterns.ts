import type { AccountId } from './accounts.ts'
import type { JournalEntry } from './journal.ts'
import type { JournalIssue, LedgerAccountsMap, PostingLine } from './types.ts'

export type PatternCategory = 'error' | 'edge' | 'normal'

export type EdgeCaseKind =
  | 'needs-review'
  | 'overpayment'
  | 'advance-increase'
  | 'advance-decrease'
  | 'deposit-increase'
  | 'deposit-decrease'
  | 'pre-close-return'
  | 'negative-amount'

export interface JournalPatternGroup {
  /** 借方科目×貸方科目（＋分類種別）の一意キー */
  readonly key: string
  /** 借方の勘定科目 ID 一覧 */
  readonly debitAccounts: readonly AccountId[]
  /** 貸方の勘定科目 ID 一覧 */
  readonly creditAccounts: readonly AccountId[]
  /** 表示用タイトル（例: "売掛金 ／ 売上"） */
  readonly title: string
  /** このパターンに該当する仕訳件数 */
  readonly count: number
  /** 3分類：エラーケース / エッジケース / 通常ケース */
  readonly category: PatternCategory
  /** エラーまたはエッジケースかどうか（後方互換） */
  readonly isEdgeCase: boolean
  /** 分類種別（通常パターンは undefined） */
  readonly edgeKind?: EdgeCaseKind
  /** 人間向け理由ラベル */
  readonly edgeReason?: string
  /** この仕訳パターンが発生する状況の簡単な説明 */
  readonly explanation: string
  /** 代表仕訳（1件目） */
  readonly sample: JournalEntry
  /** プレビュー・確認用の代表例一覧（最大 maxExamples 件） */
  readonly examples: readonly JournalEntry[]
}

export interface JournalPatternSummary {
  readonly totalEntries: number
  readonly errorPatterns: readonly JournalPatternGroup[]
  readonly edgePatterns: readonly JournalPatternGroup[]
  readonly normalPatterns: readonly JournalPatternGroup[]
  readonly allPatterns: readonly JournalPatternGroup[]
  readonly issues: readonly JournalIssue[]
  /** 全パターンの代表仕訳（各パターン1件ずつ・日付順）。CSV出力テストの網羅データとして利用可能。 */
  readonly representativeEntries: readonly JournalEntry[]
}

function uniqueAccountIds(lines: readonly PostingLine[]): AccountId[] {
  const seen = new Set<AccountId>()
  const result: AccountId[] = []
  for (const line of lines) {
    if (!seen.has(line.account)) {
      seen.add(line.account)
      result.push(line.account)
    }
  }
  return result
}

function classifyEntry(entry: JournalEntry): { category: PatternCategory; kind?: EdgeCaseKind; reason?: string } {
  const allLines = [...entry.debit, ...entry.credit]
  const debitSet = new Set<AccountId>(entry.debit.map(l => l.account))
  const creditSet = new Set<AccountId>(entry.credit.map(l => l.account))
  const accountSet = new Set<AccountId>(allLines.map(l => l.account))

  // 1. エラーケース
  if (entry.needsReview) {
    return { category: 'error', kind: 'needs-review', reason: '要確認（過入金・残高不整合など）' }
  }
  if (accountSet.has('settlementReceipts')) {
    return { category: 'error', kind: 'overpayment', reason: '過入金・仮受金' }
  }

  // 2. エッジケース（預り金・仮払金の発生／解消、週締め前留保、マイナス金額）
  if (allLines.some(l => l.amount < 0n)) {
    return { category: 'edge', kind: 'negative-amount', reason: 'マイナス金額・調整' }
  }
  if (debitSet.has('advance')) {
    return { category: 'edge', kind: 'advance-increase', reason: '仮払金の発生（過剰送金）' }
  }
  if (creditSet.has('advance')) {
    return { category: 'edge', kind: 'advance-decrease', reason: '仮払金の解消（回収）' }
  }
  if (accountSet.has('settlementPayments')) {
    return { category: 'edge', kind: 'pre-close-return', reason: '週締め前の返還送金（留保・振替）' }
  }
  if (creditSet.has('depositsHeld')) {
    return { category: 'edge', kind: 'deposit-increase', reason: '預り金の発生' }
  }
  if (debitSet.has('depositsHeld')) {
    return { category: 'edge', kind: 'deposit-decrease', reason: '預り金の解消（相殺・返還）' }
  }

  // 3. 通常ケース（売上・売掛金・現金・普通預金・未収入金・支払手数料のみで閉じる仕訳）
  return { category: 'normal' }
}

function formatSideNames(accountIds: readonly AccountId[], accounts: LedgerAccountsMap): string {
  return accountIds.map(id => accounts[id]?.name ?? id).join(' ＋ ')
}

function describePattern(
  debitAccounts: readonly AccountId[],
  creditAccounts: readonly AccountId[],
  classification: { category: PatternCategory; kind?: EdgeCaseKind },
): string {
  const d = debitAccounts.join('+')
  const c = creditAccounts.join('+')

  switch (classification.kind) {
    case 'needs-review':
      return '帳簿上の残高と入出金額が一致しない（過入金など）ため、内容の確認が必要なエラー仕訳です。'
    case 'overpayment':
      return '売掛金残高を上回る銀行入金があったため、超過分を仮受金（要確認）として計上しています。'
    case 'negative-amount':
      return '調整・取消などによりマイナス金額が発生した仕訳です。'
    case 'advance-increase':
      return '預り金残高を上回って返還送金した差額が、将来の精算待ち（仮払金）として発生しました。'
    case 'advance-decrease':
      return '過剰送金で発生していた仮払金が、銀行入金または現金配達によって回収・解消されました。'
    case 'pre-close-return':
      return debitAccounts.includes('settlementPayments')
        ? '週締め確定前に返還送金を行ったため、締め確定まで一時科目に留保しています。'
        : '週締め確定時に、留保していた返還送金を預り金・仮払金へ振り替えています。'
    case 'deposit-increase':
      return '配達先から受け取った現金が報酬を上回る（または一時受け皿経由の）ため、預り金が発生しました。'
    case 'deposit-decrease':
      return creditAccounts.includes('bank') || creditAccounts.includes('bankOut') || creditAccounts.includes('bankReturnTransit')
        ? '発生していた預り金を銀行口座からの返還送金によって解消しました。'
        : '発生していた預り金を配達報酬（売掛金・売上）と相殺して解消しました。'
  }

  if (d === 'receivable' && c === 'sales') {
    return '配達報酬が確定し、サービス側からの入金待ち（売掛金）として計上する基本仕訳です。'
  }
  if (d === 'cash' && c === 'sales') {
    return '現金受取額と報酬が相殺された分を直接「現金売上」として記帳します。'
  }
  if (d === 'bankTransit' && c === 'receivable') {
    return '締め確定時に銀行振込予定額を中間科目へ振り替えます。'
  }
  if ((d === 'bank' || d === 'bankIn') && (c === 'receivable' || c === 'bankTransit')) {
    return 'サービス側からの銀行入金により売掛金・未収入金を回収します。'
  }
  if (d === 'transferFee' && c === 'receivable') {
    return '振込手数料を総額主義で経費（支払手数料）として計上します。'
  }
  return '設定された記帳ルールに基づいて自動生成された仕訳パターンです。'
}

const EDGE_PRIORITY: Record<EdgeCaseKind, number> = {
  'needs-review': 1,
  overpayment: 2,
  'negative-amount': 3,
  'advance-increase': 4,
  'advance-decrease': 5,
  'pre-close-return': 6,
  'deposit-increase': 7,
  'deposit-decrease': 8,
}

/**
 * 仕訳一覧を「エラーケース」「エッジケース（預り金・仮払金の発生／解消）」「通常ケース」の3分類へ抽出する。
 */
export function analyzeJournalPatterns(
  entries: readonly JournalEntry[],
  accounts: LedgerAccountsMap,
  issues: readonly JournalIssue[] = [],
  maxExamples = 5,
): JournalPatternSummary {
  const groups = new Map<string, {
    key: string
    debitAccounts: AccountId[]
    creditAccounts: AccountId[]
    classification: { category: PatternCategory; kind?: EdgeCaseKind; reason?: string }
    count: number
    examples: JournalEntry[]
    seenDescriptions: Set<string>
  }>()

  for (const entry of entries) {
    const debitAccounts = uniqueAccountIds(entry.debit)
    const creditAccounts = uniqueAccountIds(entry.credit)
    const classification = classifyEntry(entry)
    const key = `${classification.kind ?? 'normal'}|D:${debitAccounts.join('+')}|C:${creditAccounts.join('+')}`

    let group = groups.get(key)
    if (!group) {
      group = {
        key,
        debitAccounts,
        creditAccounts,
        classification,
        count: 0,
        examples: [],
        seenDescriptions: new Set(),
      }
      groups.set(key, group)
    }
    group.count += 1
    if (group.examples.length < maxExamples) {
      if (group.examples.length === 0 || !group.seenDescriptions.has(entry.description)) {
        group.examples.push(entry)
        group.seenDescriptions.add(entry.description)
      }
    }
  }

  const errorPatterns: JournalPatternGroup[] = []
  const edgePatterns: JournalPatternGroup[] = []
  const normalPatterns: JournalPatternGroup[] = []

  for (const group of groups.values()) {
    const item: JournalPatternGroup = {
      key: group.key,
      debitAccounts: group.debitAccounts,
      creditAccounts: group.creditAccounts,
      title: `${formatSideNames(group.debitAccounts, accounts)} ／ ${formatSideNames(group.creditAccounts, accounts)}`,
      count: group.count,
      category: group.classification.category,
      isEdgeCase: group.classification.category !== 'normal',
      edgeKind: group.classification.kind,
      edgeReason: group.classification.reason,
      explanation: describePattern(group.debitAccounts, group.creditAccounts, group.classification),
      sample: group.examples[0],
      examples: group.examples,
    }
    if (item.category === 'error') {
      errorPatterns.push(item)
    } else if (item.category === 'edge') {
      edgePatterns.push(item)
    } else {
      normalPatterns.push(item)
    }
  }

  const sortByPriority = (a: JournalPatternGroup, b: JournalPatternGroup) => {
    const pa = a.edgeKind ? EDGE_PRIORITY[a.edgeKind] : 99
    const pb = b.edgeKind ? EDGE_PRIORITY[b.edgeKind] : 99
    return pa - pb || b.count - a.count || a.title.localeCompare(b.title)
  }
  errorPatterns.sort(sortByPriority)
  edgePatterns.sort(sortByPriority)
  normalPatterns.sort((a, b) => b.count - a.count || a.title.localeCompare(b.title))

  const allPatterns = [...errorPatterns, ...edgePatterns, ...normalPatterns]
  const representativeEntries = allPatterns
    .map(p => p.sample)
    .sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq)

  return {
    totalEntries: entries.length,
    errorPatterns,
    edgePatterns,
    normalPatterns,
    allPatterns,
    issues: [...issues],
    representativeEntries,
  }
}
