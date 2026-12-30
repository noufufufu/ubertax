import type { PageRawInput, PdfDocumentLike, RunStencilResult, StencilRule } from 'pdfstencil'
import uberRule from '../uberPdf/stencil-rule.json'
import dmcRule from '../dmc/stencil-rule.json'

export type StatementFormat = 'uber' | 'dmc' | 'unknown'

export interface RawStringBox {
  id: string
  kind: 'string'
  label: string
  fontKey?: string
  left: number
  right: number
  top: number
  bottom: number
  lineHeight?: number
}

export interface RawGraphicChild {
  kind?: string
  commands?: Array<[string, number[]]>
}

export interface RawGraphicBox {
  id?: string
  kind: string
  left: number
  right: number
  top: number
  bottom: number
  fillColor?: string | null
  strokeColor?: string | null
  children?: RawGraphicChild[]
}

export interface FormatDetectionResult {
  format: StatementFormat
  label: string
  matchedAnchors: string[]
}

export interface AutoRedactionOptions {
  maskDmcDetails: boolean
}

export interface StencilVerificationSummary {
  ok: boolean
  score: number
  pageCount: number
  totalValidations: number
  failedValidations: Array<{ label: string; expr: string; error?: string }>
  extractedSummary: Record<string, unknown> | null
  errorMessage: string | null
}

export interface RedactedReportPayload {
  schemaVersion: 1
  createdAt: string
  appVersion: string
  format: Exclude<StatementFormat, 'unknown'>
  errorContext: string
  userComment: string
  originalFileSizeBytes: number
  pageCount: number
  redactedBoxCount: number
  redactedPages: PageRawInput[]
  clientVerification: {
    score: number
    failedValidations: Array<{ label: string; expr: string; error?: string }>
  }
  turnstileToken?: string
}

let runtimePromise: Promise<{
  getDocument: typeof import('pdfjs-dist').getDocument
  extractPdfInputs: typeof import('pdfstencil').extractPdfInputs
  runStencil: typeof import('pdfstencil').runStencil
}> | null = null

async function loadPdfRuntime() {
  if (!runtimePromise) {
    runtimePromise = (async () => {
      const [pdfjs, workerModule, stencil] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
        import('pdfstencil'),
      ])
      pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default
      return {
        getDocument: pdfjs.getDocument,
        extractPdfInputs: stencil.extractPdfInputs,
        runStencil: stencil.runStencil,
      }
    })()
  }
  return runtimePromise
}

function getPdfAssetBaseUrl(): string {
  const base = import.meta.env.BASE_URL || '/'
  if (import.meta.env.DEV) {
    return new URL(`${base}node_modules/pdfjs-dist/`, document.baseURI).href
  }
  return new URL(`${base}pdf-assets/`, document.baseURI).href
}

export function getStringBoxes(page: PageRawInput): RawStringBox[] {
  return (page.strings as RawStringBox[]).filter(
    (item): item is RawStringBox =>
      Boolean(item) && typeof item.id === 'string' && typeof item.label === 'string',
  )
}

export function getGraphicBoxes(page: PageRawInput): RawGraphicBox[] {
  return (page.graphics as RawGraphicBox[]).filter(
    (item): item is RawGraphicBox =>
      Boolean(item) && typeof item.left === 'number' && typeof item.top === 'number',
  )
}

export function makeBoxKey(pageNumber: number, boxId: string): string {
  return `${pageNumber}:${boxId}`
}

/**
 * ブラウザ内で PDF から pdfstencil 用の PageRawInput[] を抽出する。
 */
export async function extractRawPdfPages(file: File): Promise<PageRawInput[]> {
  const { getDocument, extractPdfInputs } = await loadPdfRuntime()
  const data = new Uint8Array(await file.arrayBuffer())
  const assets = getPdfAssetBaseUrl()

  const loadingTask = getDocument({
    data,
    fontExtraProperties: true,
    cMapUrl: `${assets}cmaps/`,
    cMapPacked: true,
  })

  try {
    const doc = await loadingTask.promise
    return await extractPdfInputs(doc as unknown as PdfDocumentLike)
  } finally {
    await loadingTask.destroy()
  }
}

const UBER_PRIMARY_ANCHORS = [
  '週ごとの概要',
  '開始残高',
  '最終残高',
  '売り上げの明細',
  '受け取った現金',
  '銀行口座に振り込まれました',
]

const UBER_SECONDARY_ANCHORS = [
  'Uber',
  '過去の週のイベント',
  '返金と経費',
  '配達調整金額',
  'プロモーション',
  'クエスト',
]

const DMC_PRIMARY_ANCHORS = [
  '出前館',
  '通常報酬額',
  '【内訳】基本報酬',
  '【内訳】ブースト報酬',
  '報酬のうち現金代引で相殺した金額',
  '代引配達預り金',
  '商品代金補填料',
]

const DMC_SECONDARY_ANCHORS = [
  '支払通知書',
  'キャンペーン報酬',
  '修正調整分',
  '振込手数料',
  'ブースト報酬',
]

/**
 * 抽出した PageRawInput[] から Uber Eats / 出前館 / 未知の書式 を判別する。
 */
export function detectPdfStatementFormat(pages: readonly PageRawInput[]): FormatDetectionResult {
  const allText = pages
    .flatMap((page) => getStringBoxes(page).map((box) => box.label.normalize('NFKC')))
    .join('\n')

  const uberPrimary = UBER_PRIMARY_ANCHORS.filter((kw) => allText.includes(kw))
  const uberSecondary = UBER_SECONDARY_ANCHORS.filter((kw) => allText.includes(kw))
  const dmcPrimary = DMC_PRIMARY_ANCHORS.filter((kw) => allText.includes(kw))
  const dmcSecondary = DMC_SECONDARY_ANCHORS.filter((kw) => allText.includes(kw))

  const uberScore = uberPrimary.length * 2 + uberSecondary.length
  const dmcScore = dmcPrimary.length * 2 + dmcSecondary.length

  const isUber = uberPrimary.length >= 1 && uberScore >= 3
  const isDmc = dmcPrimary.length >= 1 && dmcScore >= 3

  if (isUber && uberScore >= dmcScore) {
    return {
      format: 'uber',
      label: 'Uber Eats 週次売上明細',
      matchedAnchors: [...uberPrimary, ...uberSecondary],
    }
  }
  if (isDmc) {
    return {
      format: 'dmc',
      label: '出前館 支払通知書',
      matchedAnchors: [...dmcPrimary, ...dmcSecondary],
    }
  }
  return {
    format: 'unknown',
    label: '未知の書式',
    matchedAnchors: [],
  }
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i
const PHONE_RE = /(?:\+81[-\s]?\d{1,4}[-\s]?\d{1,4}[-\s]?\d{3,4}|0\d{1,4}[-\s(]\d{1,4}[-\s)]\d{3,4}|0[5789]0\d{8})/
const POSTAL_RE = /〒\s*\d{3}[-ー−]?\d{4}|\b\d{3}-\d{4}\b/
const INVOICE_NO_RE = /\bT\d{13}\b/i
const ACCOUNT_MASK_RE = /\*{2,}\d{3,4}|口座番号|口座名義|支店名|支店コード|(?:普通|当座)\s*\d{4,8}/
const HONORIFIC_RE = /(?:様|殿|御中)\s*$/
const PREFECTURE_RE = /^(?:北海道|青森県|岩手県|宮城県|秋田県|山形県|福島県|茨城県|栃木県|群馬県|埼玉県|千葉県|東京都|神奈川県|新潟県|富山県|石川県|福井県|山梨県|長野県|岐阜県|静岡県|愛知県|三重県|滋賀県|京都府|大阪府|兵庫県|奈良県|和歌山県|鳥取県|島根県|岡山県|広島県|山口県|徳島県|香川県|愛媛県|高知県|福岡県|佐賀県|長崎県|熊本県|大分県|宮崎県|鹿児島県|沖縄県)/

const DATE_OR_RANGE_RE =
  /(?:19|20)\d{2}\s*[年/.-]\s*\d{1,2}\s*[月/.-]\s*\d{1,2}|^\d{1,2}\s*月\s*\d{1,2}\s*日|^\d{1,2}\s*\/\s*\d{1,2}(?:\s|$)|(?:午前|午後)\s*\d{1,2}:\d{2}|[～〜]/
const PAGE_NUM_RE = /^(?:page\s*)?\d+\s*[/／]\s*\d+$|^-\s*\d+\s*-$|^p\.?\s*\d+$/i
const PURE_MONEY_RE = /^[¥￥\-−+,.\d\s円()（）]+$/

const UBER_HEADER_KEEP_KEYWORDS = [
  'uber',
  '週ごとの概要',
  '週次',
  '売上明細',
  '売り上げ',
  '明細',
  '期間',
  'ステートメント',
  'statement',
  '税務',
  'サマリー',
  '概要',
  'ページ',
  '開始残高',
  '最終残高',
]

const DMC_HEADER_KEEP_KEYWORDS = [
  '支払通知書',
  '御支払通知書',
  '出前館',
  '対象期間',
  '支払日',
  '支払予定日',
  'お支払予定日',
  '振込予定日',
  '発行日',
  '適格請求書',
  '登録番号',
  '通常報酬額',
  '項目',
  '摘要',
  '品名',
  '数量',
  '単価',
  '金額',
  '小計',
  '消費税',
  '対象外',
  '合計',
  '備考',
  '振込金額',
  'お支払金額',
  '軽減税率',
  'インボイス',
  'ページ',
]

function detectGlobalPiiReason(rawLabel: string): string | null {
  const text = rawLabel.normalize('NFKC').trim()
  if (!text) return null
  if (EMAIL_RE.test(text)) return 'メールアドレス'
  if (PHONE_RE.test(text)) return '電話番号'
  if (INVOICE_NO_RE.test(text)) return 'インボイス登録番号'
  if (POSTAL_RE.test(text)) return '郵便番号'
  if (ACCOUNT_MASK_RE.test(text)) return '口座情報'
  if (PREFECTURE_RE.test(text) && !text.includes('出前館')) return '住所'
  if (HONORIFIC_RE.test(text) && !text.includes('出前館') && !text.toLowerCase().includes('uber')) {
    return '宛名・氏名'
  }
  return null
}

function isAllowedInHeader(rawLabel: string, keepKeywords: readonly string[]): boolean {
  const text = rawLabel.normalize('NFKC').trim()
  if (!text) return true
  if (DATE_OR_RANGE_RE.test(text)) return true
  if (PAGE_NUM_RE.test(text)) return true
  if (PURE_MONEY_RE.test(text)) return true

  const lower = text.toLowerCase()
  return keepKeywords.some((kw) => lower.includes(kw.toLowerCase()))
}

function findAnchorTop(boxes: readonly RawStringBox[], keywords: readonly string[]): number | null {
  let minTop: number | null = null
  for (const box of boxes) {
    const normalized = box.label.normalize('NFKC')
    if (keywords.some((kw) => normalized.includes(kw))) {
      if (minTop === null || box.top < minTop) {
        minTop = box.top
      }
    }
  }
  return minTop
}

/**
 * 書式ごとの自動マスク対象ボックス ID（"pageNumber:boxId" -> 理由）を算出する。
 */
export function computeAutoRedactions(
  pages: readonly PageRawInput[],
  format: Exclude<StatementFormat, 'unknown'>,
  options: AutoRedactionOptions,
): Map<string, string> {
  const reasons = new Map<string, string>()

  for (const page of pages) {
    const boxes = getStringBoxes(page)

    // 1. 全ページ共通の個人情報パターン
    for (const box of boxes) {
      const piiReason = detectGlobalPiiReason(box.label)
      if (piiReason) {
        reasons.set(makeBoxKey(page.pageNumber, box.id), piiReason)
      }
    }

    // 2. 1ページ目のヘッダー領域（ホワイトリスト以外はすべてマスク）
    if (page.pageNumber === 1) {
      if (format === 'uber') {
        const anchorTop = findAnchorTop(boxes, ['週ごとの概要', '開始残高'])
        const headerBottom = anchorTop !== null ? anchorTop - 4 : page.viewport.height * 0.22
        for (const box of boxes) {
          const key = makeBoxKey(page.pageNumber, box.id)
          if (reasons.has(key)) continue
          if (box.bottom <= headerBottom && !isAllowedInHeader(box.label, UBER_HEADER_KEEP_KEYWORDS)) {
            reasons.set(key, 'ヘッダー情報（氏名・連絡先等）')
          }
        }
      } else if (format === 'dmc') {
        const anchorTop = findAnchorTop(boxes, ['通常報酬額', '【内訳】基本報酬'])
        const headerBottom = anchorTop !== null ? anchorTop - 16 : page.viewport.height * 0.34
        for (const box of boxes) {
          const key = makeBoxKey(page.pageNumber, box.id)
          if (reasons.has(key)) continue
          if (box.bottom <= headerBottom && !isAllowedInHeader(box.label, DMC_HEADER_KEEP_KEYWORDS)) {
            reasons.set(key, 'ヘッダー情報（宛名・住所・振込先等）')
          }
        }
      }
    }

    // 3. 出前館 2ページ目以降の明細テーブル（注文ID・配達エリア）の任意マスク
    if (format === 'dmc' && options.maskDmcDetails) {
      const noHeader = boxes.find((box) => box.label.normalize('NFKC').trim() === 'No')
      if (noHeader) {
        const rowMidY = (noHeader.top + noHeader.bottom) / 2
        const headerTolerance = Math.max(10, (noHeader.bottom - noHeader.top) * 1.4)
        const headerRow = boxes
          .filter((box) => Math.abs((box.top + box.bottom) / 2 - rowMidY) <= headerTolerance)
          .sort((a, b) => a.left - b.left)

        const idCol = headerRow[1]
        const areaCol = headerRow[3]
        const tableDataTop = noHeader.bottom + 2

        const colSpan = (colIndex: number): [number, number] | null => {
          const target = headerRow[colIndex]
          if (!target) return null
          const prev = headerRow[colIndex - 1]
          const next = headerRow[colIndex + 1]
          const leftBound = prev ? (prev.right + target.left) / 2 : target.left - 12
          const rightBound = next ? (target.right + next.left) / 2 : target.right + 12
          return [leftBound, rightBound]
        }

        const idRange = idCol ? colSpan(1) : null
        const areaRange = areaCol ? colSpan(3) : null

        for (const box of boxes) {
          if (box.top < tableDataTop) continue
          const centerX = (box.left + box.right) / 2
          const key = makeBoxKey(page.pageNumber, box.id)
          if (reasons.has(key)) continue
          if (idRange && centerX >= idRange[0] && centerX <= idRange[1]) {
            reasons.set(key, '明細・注文ID')
          } else if (areaRange && centerX >= areaRange[0] && centerX <= areaRange[1]) {
            reasons.set(key, '明細・配達エリア')
          }
        }
      }
    }
  }

  return reasons
}

function makeTofuMask(originalLabel: string): string {
  const len = [...originalLabel.trim()].length
  const count = Math.max(2, Math.min(len, 14))
  return '█'.repeat(count)
}

/**
 * 選択されたマスク対象を物理的に「█」へ置換した新しい PageRawInput[] を生成する。
 * 元の文字列は返り値に一切残らない。
 */
export function buildRedactedPages(
  pages: readonly PageRawInput[],
  redactedKeys: ReadonlySet<string>,
): PageRawInput[] {
  return pages.map((page) => {
    const cleanStrings = getStringBoxes(page).map((box) => {
      const key = makeBoxKey(page.pageNumber, box.id)
      const isMasked = redactedKeys.has(key)
      return {
        id: box.id,
        kind: 'string' as const,
        label: isMasked ? makeTofuMask(box.label) : box.label,
        fontKey: box.fontKey,
        left: box.left,
        right: box.right,
        top: box.top,
        bottom: box.bottom,
        lineHeight: box.lineHeight,
      }
    })

    const cleanGraphics = structuredClone(page.graphics)

    return {
      pageNumber: page.pageNumber,
      viewport: {
        width: page.viewport.width,
        height: page.viewport.height,
      },
      strings: cleanStrings,
      graphics: cleanGraphics,
    }
  })
}

/**
 * マスク済みの PageRawInput[] をそのまま pdfstencil に通して再現検証する。
 */
export async function verifyRedactedWithStencil(
  redactedPages: PageRawInput[],
  format: Exclude<StatementFormat, 'unknown'>,
): Promise<StencilVerificationSummary> {
  const { runStencil } = await loadPdfRuntime()
  const rule = (format === 'uber' ? uberRule : dmcRule) as unknown as StencilRule

  try {
    const result: RunStencilResult<Record<string, unknown>, unknown> = await runStencil(
      redactedPages,
      rule,
    )
    const failed = result.validations
      .filter((v) => !v.ok)
      .map((v) => ({
        label: v.label || v.expr,
        expr: v.expr,
        ...(v.error ? { error: v.error } : {}),
      }))

    return {
      ok: failed.length === 0 && result.extracted !== null,
      score: result.score,
      pageCount: result.pageCount,
      totalValidations: result.validations.length,
      failedValidations: failed,
      extractedSummary: result.extracted,
      errorMessage: null,
    }
  } catch (err) {
    return {
      ok: false,
      score: 0,
      pageCount: redactedPages.length,
      totalValidations: 0,
      failedValidations: [],
      extractedSummary: null,
      errorMessage: err instanceof Error ? err.message : String(err),
    }
  }
}

export interface DragRect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface RenderPreviewOptions {
  scale: number
  hoveredBoxId: string | null
  dragRect: DragRect | null
}

/**
 * 送信されるマスク済み PageRawInput のみから Canvas にページを再描画する。
 * 元の PDF 画像は一切描画しないため、プレビューと送信データが 100% 一致する。
 */
export function renderRedactedPageToCanvas(
  canvas: HTMLCanvasElement,
  redactedPage: PageRawInput,
  redactedKeys: ReadonlySet<string>,
  options: RenderPreviewOptions,
): void {
  const { scale, hoveredBoxId, dragRect } = options
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const cssWidth = Math.max(1, Math.round(redactedPage.viewport.width * scale))
  const cssHeight = Math.max(1, Math.round(redactedPage.viewport.height * scale))

  canvas.width = Math.round(cssWidth * dpr)
  canvas.height = Math.round(cssHeight * dpr)
  canvas.style.width = `${cssWidth}px`
  canvas.style.height = `${cssHeight}px`

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.save()
  ctx.scale(scale * dpr, scale * dpr)

  // 1. 白紙背景
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, redactedPage.viewport.width, redactedPage.viewport.height)

  // 2. 罫線・矩形などの graphics を薄いグレーで再描画
  const graphics = getGraphicBoxes(redactedPage)
  for (const g of graphics) {
    const w = Math.max(0, g.right - g.left)
    const h = Math.max(0, g.bottom - g.top)
    if (w <= 0 && h <= 0) continue

    if (g.kind === 'clip') continue

    if (g.fillColor && g.fillColor !== '#ffffff' && g.fillColor !== '#000000' && w > 6 && h > 6) {
      ctx.fillStyle = 'rgba(241, 245, 249, 0.7)'
      ctx.fillRect(g.left, g.top, w, h)
    }

    if (g.kind === 'rule' || g.kind === 'line' || w <= 2 || h <= 2) {
      ctx.fillStyle = '#cbd5e1'
      ctx.fillRect(g.left, g.top, Math.max(w, 0.75), Math.max(h, 0.75))
    } else if (g.kind === 'rect' || g.kind === 'frame') {
      ctx.strokeStyle = '#cbd5e1'
      ctx.lineWidth = 0.75
      ctx.strokeRect(g.left, g.top, w, h)
    }
  }

  // 3. マスク済みテキスト（または黒豆腐）を再描画
  const strings = getStringBoxes(redactedPage)
  for (const box of strings) {
    const key = makeBoxKey(redactedPage.pageNumber, box.id)
    const isMasked = redactedKeys.has(key)
    const isHovered = hoveredBoxId === box.id
    const w = Math.max(4, box.right - box.left)
    const h = Math.max(6, box.bottom - box.top)

    if (isMasked) {
      const padX = 1.5
      const padY = 1
      ctx.fillStyle = isHovered ? '#374151' : '#111827'
      ctx.fillRect(box.left - padX, box.top - padY, w + padX * 2, h + padY * 2)

      if (isHovered) {
        ctx.strokeStyle = '#05944f'
        ctx.lineWidth = 1.5 / scale
        ctx.strokeRect(box.left - padX - 1, box.top - padY - 1, w + padX * 2 + 2, h + padY * 2 + 2)
      }
    } else {
      if (isHovered) {
        ctx.fillStyle = 'rgba(220, 38, 38, 0.12)'
        ctx.fillRect(box.left - 1.5, box.top - 1, w + 3, h + 2)
        ctx.strokeStyle = '#dc2626'
        ctx.lineWidth = 1.2 / scale
        ctx.strokeRect(box.left - 1.5, box.top - 1, w + 3, h + 2)
      }

      const fontSize = Math.max(6, Math.min((box.lineHeight || h) * 0.88, 24))
      ctx.font = `${fontSize}px "Segoe UI", "BIZ UDPGothic", "Hiragino Sans", sans-serif`
      ctx.fillStyle = '#0f172a'
      ctx.textBaseline = 'top'
      ctx.fillText(box.label, box.left, box.top + Math.max(0, (h - fontSize) * 0.2), w + 6)
    }
  }

  // 4. ドラッグ範囲選択中のガイド矩形
  if (dragRect) {
    const x = Math.min(dragRect.left, dragRect.right)
    const y = Math.min(dragRect.top, dragRect.bottom)
    const w = Math.abs(dragRect.right - dragRect.left)
    const h = Math.abs(dragRect.bottom - dragRect.top)
    ctx.fillStyle = 'rgba(17, 24, 39, 0.2)'
    ctx.fillRect(x, y, w, h)
    ctx.strokeStyle = '#111827'
    ctx.lineWidth = 1.5 / scale
    ctx.setLineDash([4 / scale, 3 / scale])
    ctx.strokeRect(x, y, w, h)
    ctx.setLineDash([])
  }

  ctx.restore()
}

export function findHitStringBox(
  page: PageRawInput,
  pdfX: number,
  pdfY: number,
): RawStringBox | null {
  const pad = 2
  const strings = getStringBoxes(page)
  for (let i = strings.length - 1; i >= 0; i--) {
    const b = strings[i]
    if (pdfX >= b.left - pad && pdfX <= b.right + pad && pdfY >= b.top - pad && pdfY <= b.bottom + pad) {
      return b
    }
  }
  return null
}

export function findIntersectingStringBoxes(page: PageRawInput, rect: DragRect): RawStringBox[] {
  const minX = Math.min(rect.left, rect.right)
  const maxX = Math.max(rect.left, rect.right)
  const minY = Math.min(rect.top, rect.bottom)
  const maxY = Math.max(rect.top, rect.bottom)

  return getStringBoxes(page).filter(
    (b) => b.right >= minX && b.left <= maxX && b.bottom >= minY && b.top <= maxY,
  )
}
