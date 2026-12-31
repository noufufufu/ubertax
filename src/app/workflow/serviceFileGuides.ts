export type ServiceFileGuideKind = 'uber-pdf' | 'demaekan-pdf' | 'rocketnow-manual'

const baseUrl = import.meta.env?.BASE_URL ?? '/'

/**
 * 自動化ブックマークレット（nekonote）ガイドページの公開 URL。
 * ルート相対パスで同一オリジンの `/nekonote/` を参照する。
 */
export const BOOKMARKLET_GUIDE_URL = `${baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`}nekonote/`

export interface ServiceFileGuideMeta {
  badge: string
  title: string
  fileExample: string
  shortSummary: string
  summary: string
  subNote?: string
  officialDomains?: readonly string[]
  noDirectLinkNote?: string
  steps: readonly string[]
  bookmarkletNote?: string
  automationHint?: string
}

export const SERVICE_FILE_GUIDES: Record<ServiceFileGuideKind, ServiceFileGuideMeta> = {
  'uber-pdf': {
    badge: 'PDF（週単位・最大53通）',
    title: 'Uber Eats 週ごとの売上明細 (PDF)',
    fileExample: 'statement_2025_01_06.pdf',
    shortSummary: '週ごとの売上明細 PDF から、売上・現金・振込を取り込みます。',
    summary: '毎週（月曜 04:00 〜 翌月曜 04:00）ごとに発行される公式の精算明細書です。その週の売上・現金受取・銀行振込・開始/最終残高が記載されています。',
    subNote: '※ 年またぎ週のみ個別取引の抽出にも利用します。',
    officialDomains: ['www.uber.com', 'drivers.uber.com'],
    noDirectLinkNote: 'セキュリティ保護（フィッシング対策）のため、ログイン先への直リンクは設けていません。検索や普段お使いのブックマークからご自身でアクセスしてください。',
    steps: [
      'Uber 公式サイト（www.uber.com）を開き、「稼ぐ」メニューからサインインします（ログイン済みの場合はスキップされます）。',
      '「Uber | お支払い」画面（drivers.uber.com/earnings/activities）が開いたら、「売り上げ」メニューの「毎週の明細」タブを開きます。',
      '対象年度の週ごとの明細 PDF をダウンロードします（複数週まとめて取り込み可能）。',
    ],
    bookmarkletNote: '毎週の明細 PDF を手作業で 1 年分ダウンロードするのが大変な場合、PC ブラウザ用ブックマークレットで一括ダウンロードを補助できます。',
  },
  'demaekan-pdf': {
    badge: 'PDF（半月単位・最大24通）',
    title: '出前館 支払通知書 (PDF)',
    fileExample: '202501前半_支払通知書.pdf',
    shortSummary: '毎月 2 回（前半・後半）の支払通知書 PDF を取り込みます。',
    summary: '毎月 2 回（前半：1〜15日／後半：16日〜末日）発行される報酬明細 PDF です。集計期間の売上の総計と個々の取引記録が記載されています。',
    subNote: '※ 読み取り精度の安定を優先し、期間の集計値のみを読み取ります。',
    officialDomains: ['delivery-portal.demae-can.com', 'payment-notification.demae-can-delivery.com'],
    noDirectLinkNote: 'セキュリティ保護（フィッシング対策）のため、公式フォーム等への直リンクは設けていません。検索や普段お使いのブックマークからご自身でアクセスしてください。',
    steps: [
      '出前館配達員ポータル（delivery-portal.demae-can.com）を開きます。',
      '「報酬・代引き」メニューを開き、「報酬確認・支払通知書のダウンロード方法」→「支払通知書をダウンロード用フォームからダウンロードする」を開きます。',
      '「支払通知書ダウンロード受付用フォームはこちら」のリンクから受付用フォーム（payment-notification.demae-can-delivery.com/personal）を開きます。',
      'ドライバー ID・メールアドレス・ダウンロードする時期を選んで PDF をダウンロードします（1 年分で最大 24 回行います）。',
    ],
  },
  'rocketnow-manual': {
    badge: '支払明細書（週単位・一括貼付／AI補助）',
    title: 'RocketNow 支払明細書',
    fileExample: 'Rocketnow.png',
    shortSummary: '支払明細書の画像から、週次の売上を取り込みます。',
    summary: 'サポートへの問い合わせ等で入手する支払明細書の画像から、各週の開始日（日付）と総支払額（売上・10%税込）をまとめて取り込みます。現金取引・振込手数料はありません。',
    steps: [
      'サポートへの問い合わせ等により、対象期間の「支払明細書」（画像）を入手します（※ 入手方法は変更される場合があるため、最新の案内は RocketNow 公式サポートをご確認ください）。',
      '明細書の画像をブラウザのサイドバー AI（Gemini / Copilot 等）に添付し、取り込み画面の指示例を使って「日付,売上」形式の CSV を作成します（スプレッドシートからのタブ区切りコピーにも対応）。',
      '作成した CSV / タブ区切りテキストを「一覧に追記」欄へ貼り付けて一括取り込みします（WebMCP 対応ブラウザなら明細書画像を貼って直接登録を依頼することもできます）。',
    ],
  },
}
