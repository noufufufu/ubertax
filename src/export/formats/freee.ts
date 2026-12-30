import type { CustomTaxCategory } from '../../domain/customJournal/index.ts'
import { col, constCol, emptyCol, expanders, rowRules, rules, types } from '../dsl.ts'
import type { ExportAccountKey, ExportContext, ExportFormatDefinition } from '../types.ts'
import { buildStandardExportFilename, STANDARD_ACCOUNTS } from './shared.ts'

function freeeTax(
  accountId: ExportAccountKey | null,
  taxOverride: CustomTaxCategory | undefined,
  ctx: ExportContext,
): string {
  if (ctx.taxMode === 'blank') return ''
  if (taxOverride) {
    if (ctx.taxMode === 'exempt') return '対象外'
    switch (taxOverride) {
      case 'exempt': return '対象外'
      case 'taxable_sales_10': return '課税売上10%'
      case 'taxable_purchase_10': return '課対仕入10%'
      case 'taxable_purchase_8': return '課対仕入8%（軽）'
      case 'auto': return ''
    }
  }
  if (!accountId) return ''
  if (ctx.taxMode === 'exempt') return '対象外'
  if (accountId === 'sales') return '課税売上10%'
  if (accountId === 'transferFee') return '課対仕入10%'
  return '対象外'
}

function freeeTaxAmount(
  accountId: ExportAccountKey | null,
  taxOverride: CustomTaxCategory | undefined,
  amount: bigint | null,
  ctx: ExportContext,
): string {
  if (amount === null || ctx.taxMode === 'blank') return ''
  if (taxOverride) {
    if (ctx.taxMode === 'exempt' || taxOverride === 'exempt') return '0'
    if (taxOverride === 'auto') return ''
    if (taxOverride === 'taxable_purchase_8') return ((amount * 8n) / 108n).toString()
    return ((amount * 10n) / 110n).toString()
  }
  if (!accountId) return ''
  if ((accountId === 'sales' || accountId === 'transferFee') && (ctx.taxMode === 'taxable' || ctx.taxMode === 'simplified')) {
    return ((amount * 10n) / 110n).toString()
  }
  return '0'
}

/**
 * freee 会計（仕訳インポート・振替伝票形式：公式標準33列テンプレート準拠・UTF-8 BOM）
 * - 1行目ヘッダ先頭列は `[表題行]`、データ行先頭列は `[明細行]` 必須
 * - 複合仕訳の空側は科目・金額・税区分・税額とも空欄
 * - 金額がある側で `対象外` の場合は税額に `0` を設定（公式サンプル準拠）
 */
export const freeeFormat: ExportFormatDefinition = {
  id: 'freee',
  label: 'freee 会計',
  formatDescription: '仕訳インポート（標準33列）',
  docsUrl: 'https://support.freee.co.jp/hc/ja/articles/204847430-%E3%81%9D%E3%81%AE%E4%BB%96%E3%81%AE%E4%BC%9A%E8%A8%88%E3%82%BD%E3%83%95%E3%83%88%E3%81%8B%E3%82%89%E4%BB%95%E8%A8%B3%E3%83%87%E3%83%BC%E3%82%BF%E3%82%92%E7%A7%BB%E8%A1%8C%E3%81%99%E3%82%8B',
  encoding: 'utf-8-bom',
  lineEnding: '\r\n',
  hasHeader: true,
  quoting: 'rfc4180',
  maxRowsPerFile: 50000,
  standardAccounts: STANDARD_ACCOUNTS,
  filename: (ctx, partIndex = 1, totalParts = 1) => buildStandardExportFilename('freee', ctx, partIndex, totalParts),
  expand: expanders.pairedLines,

  columns: [
    constCol('rowType', '[表題行]', '[明細行]'),
    col({
      key: 'date',
      header: '日付',
      map: l => l.date,
      type: types.dateSlash,
      rules: [rules.inFiscalYear],
    }),
    col({
      key: 'slipNo',
      header: '伝票番号',
      map: l => l.entryNo,
      type: types.int,
      rules: [rules.maxDigits(20)],
    }),
    emptyCol('closingAdjustment', '決算整理仕訳'),

    // 借方（5〜18列目）
    col({
      key: 'debitAccount',
      header: '借方勘定科目',
      map: l => l.debitAccount,
      rules: [
        rules.maxLen(30),
        rules.inAllowedAccounts,
        rules.requiredIfPresent('debitAmount', '借方金額がある場合は借方勘定科目'),
      ],
    }),
    emptyCol('debitAccountCode', '借方科目コード'),
    col({
      key: 'debitSubAccount',
      header: '借方補助科目',
      map: l => l.debitSubAccount,
      rules: [rules.maxLen(30)],
    }),
    emptyCol('debitPartner', '借方取引先'),
    emptyCol('debitPartnerCode', '借方取引先コード'),
    emptyCol('debitDept', '借方部門'),
    emptyCol('debitItem', '借方品目'),
    emptyCol('debitMemoTag', '借方メモタグ'),
    emptyCol('debitSegment1', '借方セグメント1'),
    emptyCol('debitSegment2', '借方セグメント2'),
    emptyCol('debitSegment3', '借方セグメント3'),
    col({
      key: 'debitAmount',
      header: '借方金額',
      map: l => l.debitAmount,
      type: types.optionalAmount,
    }),
    col({
      key: 'debitTax',
      header: '借方税区分',
      map: (l, ctx) => freeeTax(l.debitAccountId, l.debitTaxOverride, ctx),
      rules: [rules.maxLen(32)],
    }),
    col({
      key: 'debitTaxAmount',
      header: '借方税額',
      map: (l, ctx) => freeeTaxAmount(l.debitAccountId, l.debitTaxOverride, l.debitAmount, ctx),
      rules: [rules.optionalNonNegativeInt, rules.maxDigits(12)],
    }),

    // 貸方（19〜32列目）
    col({
      key: 'creditAccount',
      header: '貸方勘定科目',
      map: l => l.creditAccount,
      rules: [
        rules.maxLen(30),
        rules.inAllowedAccounts,
        rules.requiredIfPresent('creditAmount', '貸方金額がある場合は貸方勘定科目'),
      ],
    }),
    emptyCol('creditAccountCode', '貸方科目コード'),
    col({
      key: 'creditSubAccount',
      header: '貸方補助科目',
      map: l => l.creditSubAccount,
      rules: [rules.maxLen(30)],
    }),
    emptyCol('creditPartner', '貸方取引先'),
    emptyCol('creditPartnerCode', '貸方取引先コード'),
    emptyCol('creditDept', '貸方部門'),
    emptyCol('creditItem', '貸方品目'),
    emptyCol('creditMemoTag', '貸方メモタグ'),
    emptyCol('creditSegment1', '貸方セグメント1'),
    emptyCol('creditSegment2', '貸方セグメント2'),
    emptyCol('creditSegment3', '貸方セグメント3'),
    col({
      key: 'creditAmount',
      header: '貸方金額',
      map: l => l.creditAmount,
      type: types.optionalAmount,
    }),
    col({
      key: 'creditTax',
      header: '貸方税区分',
      map: (l, ctx) => freeeTax(l.creditAccountId, l.creditTaxOverride, ctx),
      rules: [rules.maxLen(32)],
    }),
    col({
      key: 'creditTaxAmount',
      header: '貸方税額',
      map: (l, ctx) => freeeTaxAmount(l.creditAccountId, l.creditTaxOverride, l.creditAmount, ctx),
      rules: [rules.optionalNonNegativeInt, rules.maxDigits(12)],
    }),

    // 摘要（33列目）
    col({
      key: 'description',
      header: '摘要',
      map: l => l.description,
      rules: [rules.maxLen(1024)],
    }),
  ],

  rowRules: [
    rowRules.balancedByGroupKey('slipNo', 'debitAmount', 'creditAmount'),
    rowRules.contiguousGroups('slipNo'),
  ],

  warnRules: [
    (rows, ctx) => {
      if (ctx.excludeBank || ctx.bankAccountName.trim()) return []
      const usesBank = rows.some(r => r.debitAccount === '普通預金' || r.creditAccount === '普通預金')
      if (!usesBank) return []
      return [{
        row: 1,
        field: 'debitSubAccount',
        message: 'freee に登録済みの銀行口座名を設定してください（普通預金の補助科目として口座紐付けに使われます）',
      }]
    },
  ],
}
