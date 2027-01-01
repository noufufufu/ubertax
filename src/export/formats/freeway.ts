import { col, constCol, emptyCol, expanders, rowRules, rules, types } from '../dsl.ts'
import type { ExportAccountKey, ExportContext, ExportFormatDefinition, FieldType } from '../types.ts'
import { sanitizeCommaText } from './shared.ts'

/**
 * フリーウェイ経理 Lite 固有の和暦6桁日付型（YYMMDD）。
 * 平成通算年（令和の年数 + 30 ＝ 西暦 - 1988）を使用する（例：2026-12-06 → 381206）。
 */
export const freewayWarekiDate: FieldType<string> = {
  format: (isoDate: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate)
    if (!match) return ''
    const yy = Number(match[1]) - 1988
    return `${String(yy).padStart(2, '0')}${match[2]}${match[3]}`
  },
  rules: [
    rules.fixedDigits(6),
    (value, _row, ctx) => {
      const expectedYy = String(ctx.year - 1988).padStart(2, '0')
      return value.slice(0, 2) === expectedYy
        ? null
        : `対象年度（${ctx.year}年＝${expectedYy}）以外の和暦日付です: ${value}`
    },
  ],
}

export function formatFreewayFilename(companyCode: string): string {
  const digits = companyCode.replace(/\D/g, '') || '0'
  if (digits.length >= 5) {
    return `KAI-${digits.padStart(10, '0')}-Shiwake.csv`
  }
  return `KAI${digits.padStart(4, '0')}-Shiwake.csv`
}

function resolveFreewayCode(
  accountId: ExportAccountKey | null,
  accountName: string,
  ctx: ExportContext,
): string {
  const trimmedName = accountName.trim()
  if (
    (accountId === 'bank' || accountId === 'bankIn' || accountId === 'bankOut')
    && trimmedName
    && trimmedName !== '普通預金'
    && ctx.freewayAccountCodes[trimmedName]
    && ctx.freewayAccountCodes[accountId] === '1120'
  ) {
    return ctx.freewayAccountCodes[trimmedName]
  }
  if (accountId && ctx.freewayAccountCodes[accountId]) {
    return ctx.freewayAccountCodes[accountId]
  }
  if (trimmedName && ctx.freewayAccountCodes[trimmedName]) {
    return ctx.freewayAccountCodes[trimmedName]
  }
  return ''
}

const freewayAccountCodeRule = (value: string): string | null => (
  /^(?:000|\d{4})$/.test(value)
    ? null
    : `4桁の半角数字または諸口コード(000)である必要があります（現在: "${value}"）`
)

/**
 * フリーウェイ経理 Lite（602 テキストファイル変換：Ver7.3以降 全17列 A〜Q列・ヘッダなし・Shift-JIS）
 * - ファイル名は会社コードに応じた固定名（無料版は KAI0000-Shiwake.csv）
 * - 複合仕訳は「諸口」勘定を経由した単一仕訳（金額1列）へ分割展開
 * - A列(伝票番号)と P列(手形期日)は不使用でも '0' 必須、Q列(控除区分)は対象外・売上のため空欄
 */
export const freewayFormat: ExportFormatDefinition = {
  id: 'freeway',
  label: 'フリーウェイ経理 Lite',
  formatDescription: '602 テキストファイル変換',
  docsUrl: 'https://faq.freeway-japan.com/faq/show/365',
  encoding: 'shift-jis',
  lineEnding: '\r\n',
  hasHeader: false,
  quoting: 'no-comma',
  filename: ctx => formatFreewayFilename(ctx.freewayCompanyCode),
  expand: expanders.shokuchiLines,

  columns: [
    constCol('slipNo', '伝票番号', '0'),
    emptyCol('deptCode', '部門コード'),
    emptyCol('projectNo', '工事番号'),
    col({
      key: 'date',
      header: '日付',
      map: l => l.date,
      type: freewayWarekiDate,
    }),
    col({
      key: 'debitCode',
      header: '借方科目コード',
      map: (l, ctx) => resolveFreewayCode(l.debitAccountId, l.debitAccount, ctx),
      rules: [freewayAccountCodeRule],
    }),
    col({
      key: 'debitName',
      header: '借方科目名',
      map: l => sanitizeCommaText(l.debitAccount, 4),
      rules: [rules.maxLen(4), rules.noComma, rules.shiftJisSafe],
    }),
    col({
      key: 'debitSubCode',
      header: '借方補助コード',
      map: l => (l.isCustom && !/^\d*$/.test(l.debitSubAccount) ? '' : l.debitSubAccount),
      rules: [rules.optionalNonNegativeInt, rules.maxDigits(4)],
    }),
    col({
      key: 'creditCode',
      header: '貸方科目コード',
      map: (l, ctx) => resolveFreewayCode(l.creditAccountId, l.creditAccount, ctx),
      rules: [freewayAccountCodeRule],
    }),
    col({
      key: 'creditName',
      header: '貸方科目名',
      map: l => sanitizeCommaText(l.creditAccount, 4),
      rules: [rules.maxLen(4), rules.noComma, rules.shiftJisSafe],
    }),
    col({
      key: 'creditSubCode',
      header: '貸方補助コード',
      map: l => (l.isCustom && !/^\d*$/.test(l.creditSubAccount) ? '' : l.creditSubAccount),
      rules: [rules.optionalNonNegativeInt, rules.maxDigits(4)],
    }),
    col({
      key: 'amount',
      header: '金額',
      map: l => l.debitAmount ?? l.creditAmount,
      type: types.optionalAmount,
      rules: [rules.required('金額'), rules.maxDigits(11)],
    }),
    col({
      key: 'description',
      header: '摘要',
      map: l => sanitizeCommaText(l.description, 32),
      rules: [rules.maxLen(32), rules.noComma, rules.noNewline, rules.shiftJisSafe],
    }),
    emptyCol('taxCategoryCode', '課税区分'),
    emptyCol('taxRateCode', '税率区分'),
    emptyCol('cashFlowCode', '資金繰り科目コード'),
    constCol('billDueDate', '手形期日', '0'),
    emptyCol('deductionCode', '控除区分'),
  ],

  rowRules: [
    rowRules.shokuchiBalanced('debitCode', 'creditCode', 'amount', ctx => ctx.freewayAccountCodes.shokuchi ?? '000'),
  ],
}
