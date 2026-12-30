export interface SectionDefinition {
  label: string
  heading?: string
}

export const sections = {
  import: { label: '1. 明細を取り込む', heading: '1. 明細を取り込む' },
  settings: { label: '2. 記帳ルール', heading: '2. 記帳ルール' },
  review: { label: '3. 残高・銀行確認', heading: '3. 残高・銀行確認' },
  export: { label: '4. CSV 書き出し', heading: '4. CSV 書き出し' },
  'custom-journal': { label: '追加仕訳（CSV相乗り）', heading: '追加仕訳（CSV相乗り）' },
  ledger: { label: '仕訳日記帳・元帳', heading: '仕訳日記帳・総勘定元帳' },
  years: { label: '年度・バックアップ', heading: '年度・バックアップ管理' },
} as const satisfies Record<string, SectionDefinition>

export type SectionKey = keyof typeof sections
