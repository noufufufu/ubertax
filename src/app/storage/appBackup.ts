import { APP_STORAGE_MAJOR, APP_VERSION, STORAGE_NAMESPACE } from './appStorage.ts'

export const APP_BACKUP_FORMAT = 'ubertax-backup' as const

export interface AppBackupPayload {
  format: typeof APP_BACKUP_FORMAT
  storageMajor: number
  appVersion: string
  exportedAt: string
  localStorage: Record<string, string>
  /** 旧バージョンのバックアップとの後方互換のため任意保持（復元時は無視） */
  indexedDB?: unknown
}

export type ParseAppBackupResult =
  | { ok: true; backup: AppBackupPayload }
  | { ok: false; error: string }

function isNamespaceKey(key: string): boolean {
  return key === STORAGE_NAMESPACE || key.startsWith(`${STORAGE_NAMESPACE}:`)
}

export function buildAppBackupFilename(now: Date = new Date()): string {
  const yyyy = now.getFullYear()
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  return `ubertax-backup-${yyyy}${mm}${dd}.json`
}

export async function exportAppBackup(now: Date = new Date()): Promise<AppBackupPayload> {
  const entries: Record<string, string> = {}
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key && isNamespaceKey(key)) {
      const value = localStorage.getItem(key)
      if (value !== null) entries[key] = value
    }
  }
  return {
    format: APP_BACKUP_FORMAT,
    storageMajor: APP_STORAGE_MAJOR,
    appVersion: APP_VERSION,
    exportedAt: now.toISOString(),
    localStorage: entries,
  }
}

export function parseAppBackup(jsonText: string): ParseAppBackupResult {
  let raw: unknown
  try {
    raw = JSON.parse(jsonText)
  } catch {
    return { ok: false, error: 'JSON ファイルを読み込めませんでした。' }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'バックアップファイルの形式が正しくありません。' }
  }
  const data = raw as Partial<AppBackupPayload>
  if (data.format !== APP_BACKUP_FORMAT) {
    return { ok: false, error: 'Uber Tax のバックアップファイルではありません。' }
  }
  if (data.storageMajor !== APP_STORAGE_MAJOR) {
    return { ok: false, error: '対応していないバージョンのバックアップファイルです。' }
  }
  if (!data.localStorage || typeof data.localStorage !== 'object' || Array.isArray(data.localStorage)) {
    return { ok: false, error: 'バックアップ内の設定データが不足しています。' }
  }
  return { ok: true, backup: data as AppBackupPayload }
}

export async function restoreAppBackup(backup: AppBackupPayload): Promise<void> {
  const existingKeys: string[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key && isNamespaceKey(key)) existingKeys.push(key)
  }
  for (const key of existingKeys) localStorage.removeItem(key)
  for (const [key, value] of Object.entries(backup.localStorage)) {
    if (isNamespaceKey(key) && typeof value === 'string') {
      localStorage.setItem(key, value)
    }
  }
}
