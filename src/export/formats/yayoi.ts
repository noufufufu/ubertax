import type { CustomTaxCategory } from '../../domain/customJournal/index.ts'
import { col, constCol, emptyCol, expanders, rowRules, rules, types } from '../dsl.ts'
import type { ExpandedLine, ExportAccountKey, ExportContext, ExportFormatDefinition } from '../types.ts'
import { buildStandardExportFilename, KANJI_CLASS, sanitizeCommaText, STANDARD_ACCOUNTS } from './shared.ts'

function yayoiTax(
  accountId: ExportAccountKey | null,
  taxOverride: CustomTaxCategory | undefined,
  ctx: ExportContext,
): string {
  if (ctx.taxMode === 'blank') return ''
  if (taxOverride) {
    if (ctx.taxMode === 'exempt') return '対象外'
    switch (taxOverride) {
      case 'exempt': return '対象外'
      case 'taxable_sales_10': {
        if (ctx.taxMode === 'simplified') {
          const k = KANJI_CLASS[ctx.simplifiedClass] ?? '五'
          return `課税売上込${k}10%`
        }
        return '課税売上込10%'
      }
      case 'taxable_purchase_10': return '課対仕入込10%'
      case 'taxable_purchase_8': return '課対仕入込軽8%'
      case 'auto': return ''
    }
  }
  if (!accountId) return ''
  if (ctx.taxMode === 'exempt') return '対象外'
  if (accountId === 'sales') {
    if (ctx.taxMode === 'simplified') {
      const k = KANJI_CLASS[ctx.simplifiedClass] ?? '五'
      return `課税売上込${k}10%`
    }
    return '課税売上込10%'
  }
  if (accountId === 'transferFee') {
    return '課対仕入込10%'
  }
  return '対象外'
}

function yayoiFlag(line: ExpandedLine): string {
  if (line.lineCount === 1) return '2000'
  if (line.isFirst) return '2110'
  if (line.isLast) return '2101'
  return '2100'
}

/**
 * やよいの青色申告 オンライン（弥生データのインポート：標準25列・ヘッダなし・Shift-JIS）
 * - 複合仕訳の片側空行でも金額列には '0' を設定する
 * - 半角カンマ(,)はダブルクォートで囲ってもインポート不可のため禁止
 * - 1ファイル上限 1,000行（超過時は伝票境界を保って自動分割）
 */
export const yayoiFormat: ExportFormatDefinition = {
  id: 'yayoi',
  label: 'やよいの青色申告 オンライン',
  formatDescription: '弥生データのインポート（25列）',
  docsUrl: 'https://support.yayoi-kk.co.jp/product/aoiro_ol/import_m_01.html',
  encoding: 'shift-jis',
  lineEnding: '\r\n',
  hasHeader: false,
  quoting: 'no-comma',
  maxRowsPerFile: 1000,
  standardAccounts: new Set([...STANDARD_ACCOUNTS, '未収金', '売上']),
  filename: (ctx, partIndex = 1, totalParts = 1) => buildStandardExportFilename('yayoi', ctx, partIndex, totalParts),
  expand: expanders.pairedLines,

  columns: [
    col({
      key: 'flag',
      header: '識別フラグ',
      map: yayoiFlag,
      rules: [rules.oneOf(['2000', '2110', '2100', '2101'])],
    }),
    emptyCol('slipNo', '伝票No'),
    emptyCol('closing', '決算'),
    col({
      key: 'date',
      header: '取引日付',
      map: l => l.date,
      type: types.dateSlash,
      rules: [rules.inFiscalYear],
    }),

    // 借方（5〜10列目）
    col({
      key: 'debitAccount',
      header: '借方勘定科目',
      map: l => sanitizeCommaText(l.debitAccount, 10),
      rules: [
        rules.maxLen(10),
        rules.noComma,
        rules.shiftJisSafe,
        rules.requiredIfPresent('debitAmount', '借方金額がある場合は借方勘定科目'),
      ],
    }),
    col({
      key: 'debitSubAccount',
      header: '借方補助科目',
      map: l => sanitizeCommaText(l.debitSubAccount, 15),
      rules: [rules.maxLen(15), rules.noComma, rules.shiftJisSafe],
    }),
    emptyCol('debitDept', '借方部門'),
    col({
      key: 'debitTax',
      header: '借方税区分',
      map: (l, ctx) => yayoiTax(l.debitAccountId, l.debitTaxOverride, ctx),
      rules: [rules.noComma, rules.shiftJisSafe],
    }),
    col({
      key: 'debitAmount',
      header: '借方金額',
      map: l => l.debitAmount,
      type: types.requiredAmountOrZero,
      rules: [rules.maxDigits(9)],
    }),
    emptyCol('debitTaxAmount', '借方税金額'),

    // 貸方（11〜16列目）
    col({
      key: 'creditAccount',
      header: '貸方勘定科目',
      map: l => sanitizeCommaText(l.creditAccount, 10),
      rules: [
        rules.maxLen(10),
        rules.noComma,
        rules.shiftJisSafe,
        rules.requiredIfPresent('creditAmount', '貸方金額がある場合は貸方勘定科目'),
      ],
    }),
    col({
      key: 'creditSubAccount',
      header: '貸方補助科目',
      map: l => sanitizeCommaText(l.creditSubAccount, 15),
      rules: [rules.maxLen(15), rules.noComma, rules.shiftJisSafe],
    }),
    emptyCol('creditDept', '貸方部門'),
    col({
      key: 'creditTax',
      header: '貸方税区分',
      map: (l, ctx) => yayoiTax(l.creditAccountId, l.creditTaxOverride, ctx),
      rules: [rules.noComma, rules.shiftJisSafe],
    }),
    col({
      key: 'creditAmount',
      header: '貸方金額',
      map: l => l.creditAmount,
      type: types.requiredAmountOrZero,
      rules: [rules.maxDigits(9)],
    }),
    emptyCol('creditTaxAmount', '貸方税金額'),

    // 摘要・メタ列（17〜25列目）
    col({
      key: 'description',
      header: '摘要',
      map: l => sanitizeCommaText(l.description, 30),
      rules: [rules.maxLen(30), rules.noComma, rules.noNewline, rules.shiftJisSafe],
    }),
    emptyCol('number', '番号'),
    emptyCol('dueDate', '期日'),
    constCol('type', 'タイプ', '0'),
    emptyCol('origin', '生成元'),
    emptyCol('memo', '仕訳メモ'),
    col({
      key: 'tag1',
      header: '付箋1',
      map: (l, ctx) => {
        const value = l.serviceId ? ctx.yayoiServiceTags[l.serviceId]?.trim() : ''
        return value && ['0', '1', '2', '3', '4', '5'].includes(value) ? value : '0'
      },
      rules: [rules.oneOf(['0', '1', '2', '3', '4', '5'])],
    }),
    constCol('tag2', '付箋2', '0'),
    constCol('adjustment', '調整', 'no'),
  ],

  rowRules: [
    rowRules.yayoiFlagSequenceAndBalance('flag', 'debitAccount', 'creditAccount', 'debitAmount', 'creditAmount', 20),
  ],
}
