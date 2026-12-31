import { describe, expect, it } from 'vitest'
import changelogData from '../src/app/changelog.json'
import { hasRemoteUpdate, type ChangelogEntry } from '../src/app/composables/useAppUpdate.ts'

describe('アプリ更新検知・更新履歴', () => {
  it('hasRemoteUpdate はビルドIDが一致・空・null のとき false、異なるとき true を返す', () => {
    expect(hasRemoteUpdate('2026-12-31T00:00:00.000Z', { buildId: '2026-12-31T00:00:00.000Z' })).toBe(false)
    expect(hasRemoteUpdate('', { buildId: '2026-12-31T00:00:00.000Z' })).toBe(false)
    expect(hasRemoteUpdate('2026-12-31T00:00:00.000Z', null)).toBe(false)
    expect(hasRemoteUpdate('2026-12-31T00:00:00.000Z', { buildId: '' })).toBe(false)
    expect(hasRemoteUpdate('2026-12-31T00:00:00.000Z', { buildId: '2026-12-31T01:00:00.000Z' })).toBe(true)
  })

  it('changelog.json が降順の日付と更新内容を持つ', () => {
    const entries = changelogData as readonly ChangelogEntry[]
    expect(Array.isArray(entries)).toBe(true)
    expect(entries.length).toBeGreaterThanOrEqual(1)

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i]
      expect(entry.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(Array.isArray(entry.items)).toBe(true)
      expect(entry.items.length).toBeGreaterThan(0)
      for (const item of entry.items) {
        expect(typeof item).toBe('string')
        expect(item.trim().length).toBeGreaterThan(0)
      }
      if (i > 0) {
        expect(entries[i - 1].date >= entry.date).toBe(true)
      }
    }
  })
})
