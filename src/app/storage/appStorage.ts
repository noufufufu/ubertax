import type { CalendarMonth } from '../../util/periods.ts'

/**
 * アプリのストレージメジャーバージョン（2026 → 2027 等のマイグレーション境界）。
 * すべての設定・ワークフロー・明細はこの名前空間配下に集約し、
 * 次期メジャーバージョン移行後は旧名前空間を丸ごと削除できるようにする。
 */
export const APP_STORAGE_MAJOR = 2026
export const APP_VERSION = '2026.alpha'

/** 設定一式を格納する localStorage ルートキー兼プレフィックス */
export const STORAGE_NAMESPACE = `ubertax:v${APP_STORAGE_MAJOR}`

export function storageSubKey(suffix: string): string {
  return `${STORAGE_NAMESPACE}:${suffix}`
}

export interface AppUiPreferences {
  lastViewingMonth?: CalendarMonth | null
}

/**
 * `localStorage[STORAGE_NAMESPACE]` に一塊で保存される設定・メタデータコンテナ。
 */
export interface AppStorageContainer {
  version: string
  years?: unknown
  workflow?: unknown
  exportSettings?: unknown
  ui?: AppUiPreferences
}

export type StorageErrorDetail = { context: string; error: unknown }
export type StorageErrorListener = (detail: StorageErrorDetail) => void

export function isQuotaExceededError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const name = 'name' in error ? String((error as { name?: unknown }).name) : ''
  const code = 'code' in error ? Number((error as { code?: unknown }).code) : 0
  return (
    name === 'QuotaExceededError'
    || name === 'NS_ERROR_DOM_QUOTA_REACHED'
    || code === 22
    || code === 1014
  )
}

export function formatStorageErrorMessage(detail: StorageErrorDetail): string {
  if (isQuotaExceededError(detail.error)) {
    return 'ブラウザの保存容量が上限に達したため、変更を保存できませんでした。不要な年度の削除やバックアップ書き出しをご検討ください。'
  }
  if (detail.context === 'read-container') {
    return '保存データの読み込みに失敗しました。ブラウザのストレージ設定をご確認ください。'
  }
  return '変更をブラウザへ保存できませんでした。プライベートブラウズ設定やストレージの空き容量をご確認ください。'
}

const errorListeners = new Set<StorageErrorListener>()

export function subscribeStorageError(listener: StorageErrorListener): () => void {
  errorListeners.add(listener)
  return () => errorListeners.delete(listener)
}

export function reportStorageError(context: string, error: unknown): void {
  console.error(`[ubertax storage:${context}]`, error)
  for (const listener of errorListeners) {
    try {
      listener({ context, error })
    } catch {
      // リスナー側の例外で保存呼び出し元を落とさない
    }
  }
}

export function readAppStorageContainer(): AppStorageContainer {
  try {
    const raw = localStorage.getItem(STORAGE_NAMESPACE)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppStorageContainer> | null
      if (parsed && typeof parsed === 'object') {
        return {
          version: typeof parsed.version === 'string' ? parsed.version : APP_VERSION,
          years: parsed.years,
          workflow: parsed.workflow,
          exportSettings: parsed.exportSettings,
          ui: parsed.ui && typeof parsed.ui === 'object' ? parsed.ui : undefined,
        }
      }
    }
  } catch (error) {
    reportStorageError('read-container', error)
  }
  return { version: APP_VERSION }
}

export function writeAppStorageSection<K extends keyof Omit<AppStorageContainer, 'version'>>(
  section: K,
  value: AppStorageContainer[K],
): boolean {
  const current = readAppStorageContainer()
  const next: AppStorageContainer = {
    ...current,
    version: APP_VERSION,
    [section]: value,
  }
  try {
    localStorage.setItem(STORAGE_NAMESPACE, JSON.stringify(next))
    return true
  } catch (error) {
    reportStorageError(`write-${section}`, error)
    return false
  }
}

/**
 * 指定バージョン名前空間に属する localStorage キーを一括削除する。
 * 将来のメジャーバージョン移行（例: 2026 -> 2027）完了後のクリーンアップ用。
 */
export async function purgeStorageNamespace(
  namespace: string = STORAGE_NAMESPACE,
): Promise<void> {
  try {
    const prefix = `${namespace}:`
    const keysToRemove: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key === namespace || (key !== null && key.startsWith(prefix))) {
        keysToRemove.push(key)
      }
    }
    for (const key of keysToRemove) {
      localStorage.removeItem(key)
    }
  } catch (error) {
    reportStorageError('purge-localStorage', error)
  }
}
