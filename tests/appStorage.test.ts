import { beforeEach, describe, expect, it } from 'vitest'
import {
  buildAppBackupFilename,
  exportAppBackup,
  parseAppBackup,
  restoreAppBackup,
} from '../src/app/storage/appBackup.ts'
import {
  APP_VERSION,
  formatStorageErrorMessage,
  isQuotaExceededError,
  purgeStorageNamespace,
  readAppStorageContainer,
  STORAGE_NAMESPACE,
  storageSubKey,
  subscribeStorageError,
  writeAppStorageSection,
} from '../src/app/storage/appStorage.ts'
import { loadExportSettings, saveExportSettings, initialYearExportSettings } from '../src/app/storage/exportStorage.ts'
import { loadLastViewingMonth, saveLastViewingMonth } from '../src/app/storage/viewingMonthStorage.ts'
import { loadWorkflowStates, saveWorkflowStates, initialYearWorkflowState } from '../src/app/storage/workflowStorage.ts'
import { loadYears, saveYears } from '../src/app/storage/yearsStorage.ts'

function createMemoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear() {
      map.clear()
    },
    getItem(key: string) {
      return map.get(key) ?? null
    },
    key(index: number) {
      return [...map.keys()][index] ?? null
    },
    removeItem(key: string) {
      map.delete(key)
    },
    setItem(key: string, value: string) {
      map.set(key, value)
    },
  }
}

describe('appStorage (versioned namespace ubertax:v2026)', () => {
  beforeEach(() => {
    globalThis.localStorage = createMemoryStorage()
  })

  it('stores years, workflow, exportSettings, and ui preferences under a single versioned root key', () => {
    saveYears({
      list: [2026],
      selected: 2026,
      enabledServices: { 2026: ['uber'] },
      commonLedgerSettings: {},
      bankSettings: {},
      serviceSettings: {},
    })
    saveWorkflowStates({ 2026: initialYearWorkflowState({ exportSettingsUpdatedAt: 123 }) })
    saveExportSettings({ 2026: initialYearExportSettings({ enabledFormats: ['freee'] }) })
    saveLastViewingMonth(5)

    // すべて単一の STORAGE_NAMESPACE キーに格納されている
    expect(localStorage.length).toBe(1)
    expect(localStorage.key(0)).toBe(STORAGE_NAMESPACE)

    const container = readAppStorageContainer()
    expect(container.version).toBe(APP_VERSION)
    expect(loadYears().list).toEqual([2026])
    expect(loadWorkflowStates()[2026].exportSettingsUpdatedAt).toBe(123)
    expect(loadExportSettings()[2026].enabledFormats).toEqual(['freee'])
    expect(loadLastViewingMonth()).toBe(5)
  })

  it('purges all keys in a version namespace cleanly without touching other versions', async () => {
    writeAppStorageSection('years', { list: [2026] })
    localStorage.setItem(storageSubKey('dmc-statements:2026'), '{"statements":[]}')
    localStorage.setItem(storageSubKey('uber-pdf-statements:2026'), '{"statements":[]}')
    localStorage.setItem('ubertax:v2027', '{"version":"2027.0"}')

    await purgeStorageNamespace(STORAGE_NAMESPACE)

    expect(localStorage.getItem(STORAGE_NAMESPACE)).toBeNull()
    expect(localStorage.getItem(storageSubKey('dmc-statements:2026'))).toBeNull()
    expect(localStorage.getItem(storageSubKey('uber-pdf-statements:2026'))).toBeNull()
    expect(localStorage.getItem('ubertax:v2027')).toBe('{"version":"2027.0"}')
  })

  it('notifies subscribers and formats quota errors when storage writes fail', () => {
    const quotaError = Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' })
    const failingStorage: Storage = {
      ...createMemoryStorage(),
      setItem() {
        throw quotaError
      },
    }
    globalThis.localStorage = failingStorage

    const received: string[] = []
    const unsubscribe = subscribeStorageError((detail) => {
      received.push(formatStorageErrorMessage(detail))
    })

    try {
      const ok = writeAppStorageSection('years', { list: [2026] })
      expect(ok).toBe(false)
      expect(isQuotaExceededError(quotaError)).toBe(true)
      expect(received).toHaveLength(1)
      expect(received[0]).toContain('保存容量が上限に達したため')
    } finally {
      unsubscribe()
    }
  })

  it('exports and restores the entire app namespace via localStorage and accepts legacy backups with indexedDB', async () => {
    writeAppStorageSection('years', { list: [2025] })
    localStorage.setItem(storageSubKey('dmc-statements:2025'), '{"statements":[{"id":1}]}')
    localStorage.setItem('unrelated-key', 'keep')

    const payload = await exportAppBackup(new Date(2026, 11, 14))
    expect(buildAppBackupFilename(new Date(2026, 11, 14))).toBe('ubertax-backup-20261214.json')
    expect(payload.indexedDB).toBeUndefined()

    // データを消去・書き換え後に復元
    await purgeStorageNamespace(STORAGE_NAMESPACE)
    localStorage.setItem(storageSubKey('extra'), 'stale')

    const parsed = parseAppBackup(JSON.stringify(payload))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    await restoreAppBackup(parsed.backup)

    expect(readAppStorageContainer().years).toEqual({ list: [2025] })
    expect(localStorage.getItem(storageSubKey('dmc-statements:2025'))).toBe('{"statements":[{"id":1}]}')
    expect(localStorage.getItem(storageSubKey('extra'))).toBeNull()
    expect(localStorage.getItem('unrelated-key')).toBe('keep')

    // 旧バックアップ（indexedDB キー付き）の復元互換も維持
    const legacyParsed = parseAppBackup(JSON.stringify({
      ...payload,
      indexedDB: { records: [], yearMeta: [] },
    }))
    expect(legacyParsed.ok).toBe(true)

    // 不正ファイルの拒否
    expect(parseAppBackup('{invalid').ok).toBe(false)
    expect(parseAppBackup(JSON.stringify({ format: 'other' })).ok).toBe(false)
  })
})
