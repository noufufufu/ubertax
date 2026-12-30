import type { CustomTaxCategory } from '../../domain/customJournal/index.ts'
import { col, emptyCol, expanders, rowRules, rules, types } from '../dsl.ts'
import type { ExportAccountKey, ExportContext, ExportFormatDefinition } from '../types.ts'
import { buildStandardExportFilename, KANJI_CLASS, STANDARD_ACCOUNTS } from './shared.ts'

function mfTax(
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
          return `課売 10% ${k}種`
        }
        return '課売 10%'
      }
      case 'taxable_purchase_10': return '課仕 10%'
      case 'taxable_purchase_8': return '課仕 8%（軽減）'
      case 'auto': return ''
    }
  }
  if (!accountId) return ''
  if (ctx.taxMode === 'exempt') return '対象外'
  if (accountId === 'sales') {
    if (ctx.taxMode === 'simplified') {
      const k = KANJI_CLASS[ctx.simplifiedClass] ?? '五'
      return `課売 10% ${k}種`
    }
    return '課売 10%'
  }
  if (accountId === 'transferFee') {
    return '課仕 10%'
  }
  return '対象外'
}

function sanitizeMfText(text: string, maxLen: number): string {
  return text.replaceAll('"', '').replace(/[\r\n]+/g, ' ').slice(0, maxLen)
}

/**
 * マネーフォワード クラウド確定申告／会計（仕訳帳インポート：最新27列 A〜AA列・UTF-8 BOM）
 * - インボイス列（H列・P列）を含む最新27列形式が必須（旧形式はインポートエラー）
 * - 摘要・メモ内のダブルクォーテーション(")と改行は禁止
 * - 1ファイル上限 10,000行、1複合仕訳上限 300行（連続配置＆同一取引日）
 */
export const moneyForwardFormat: ExportFormatDefinition = {
  id: 'moneyforward',
  label: 'マネーフォワード クラウド確定申告',
  formatDescription: '仕訳帳インポート（27列）',
  docsUrl: 'https://biz.moneyforward.com/support/account/guide/import-books/ib01.html',
  encoding: 'utf-8-bom',
  lineEnding: '\r\n',
  hasHeader: true,
  quoting: 'rfc4180',
  maxRowsPerFile: 10000,
  standardAccounts: new Set([...STANDARD_ACCOUNTS, '未収金']),
  filename: (ctx, partIndex = 1, totalParts = 1) => buildStandardExportFilename('moneyforward', ctx, partIndex, totalParts),
  expand: expanders.pairedLines,

  columns: [
    col({
      key: 'transactionNo',
      header: '取引No',
      map: l => l.entryNo,
      type: types.int,
      rules: [rules.maxDigits(9)],
    }),
    col({
      key: 'date',
      header: '取引日',
      map: l => l.date,
      type: types.dateSlash,
      rules: [rules.inFiscalYear],
    }),

    // 借方（C〜J列）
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
    col({
      key: 'debitSubAccount',
      header: '借方補助科目',
      map: l => sanitizeMfText(l.debitSubAccount, 30),
      rules: [rules.maxLen(30), rules.noDoubleQuote, rules.noNewline],
    }),
    emptyCol('debitDept', '借方部門'),
    emptyCol('debitPartner', '借方取引先'),
    col({
      key: 'debitTax',
      header: '借方税区分',
      map: (l, ctx) => mfTax(l.debitAccountId, l.debitTaxOverride, ctx),
      rules: [rules.maxLen(32)],
    }),
    emptyCol('debitInvoice', '借方インボイス'),
    col({
      key: 'debitAmount',
      header: '借方金額(円)',
      map: l => l.debitAmount,
      type: types.optionalAmount,
    }),
    emptyCol('debitTaxAmount', '借方税額'),

    // 貸方（K〜R列）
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
    col({
      key: 'creditSubAccount',
      header: '貸方補助科目',
      map: l => sanitizeMfText(l.creditSubAccount, 30),
      rules: [rules.maxLen(30), rules.noDoubleQuote, rules.noNewline],
    }),
    emptyCol('creditDept', '貸方部門'),
    emptyCol('creditPartner', '貸方取引先'),
    col({
      key: 'creditTax',
      header: '貸方税区分',
      map: (l, ctx) => mfTax(l.creditAccountId, l.creditTaxOverride, ctx),
      rules: [rules.maxLen(32)],
    }),
    emptyCol('creditInvoice', '貸方インボイス'),
    col({
      key: 'creditAmount',
      header: '貸方金額(円)',
      map: l => l.creditAmount,
      type: types.optionalAmount,
    }),
    emptyCol('creditTaxAmount', '貸方税額'),

    // 摘要・メタ列（S〜AA列）
    col({
      key: 'description',
      header: '摘要',
      map: l => sanitizeMfText(l.description, 200),
      rules: [rules.maxLen(200), rules.noDoubleQuote, rules.noNewline],
    }),
    emptyCol('memo', '仕訳メモ'),
    emptyCol('tag', 'タグ'),
    emptyCol('mfJournalType', 'MF仕訳タイプ'),
    emptyCol('closingAdjustment', '決算整理仕訳'),
    emptyCol('createdAt', '作成日時'),
    emptyCol('createdBy', '作成者'),
    emptyCol('updatedAt', '最終更新日時'),
    emptyCol('updatedBy', '最終更新者'),
  ],

  rowRules: [
    rowRules.balancedByGroupKey('transactionNo', 'debitAmount', 'creditAmount'),
    rowRules.contiguousGroups('transactionNo'),
    rowRules.maxLinesPerGroup('transactionNo', 300),
    rowRules.sameValueInGroup('transactionNo', 'date', '取引日'),
  ],
}
