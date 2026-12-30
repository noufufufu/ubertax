import {
  createDefaultCustomSheet,
  ensureCustomSheets,
  normalizeCustomJournalEntry,
  normalizeCustomJournalSheet,
  sortCustomJournalEntries,
  type CustomJournalEntry,
  type CustomJournalSheet,
} from '../../domain/customJournal/index.ts'
import { reportStorageError, storageSubKey } from './appStorage.ts'

export interface LoadedCustomJournalData {
  sheets: CustomJournalSheet[]
  entries: CustomJournalEntry[]
  lastModified: number
}

const STORAGE_PREFIX = storageSubKey('custom-journal:')

function keyForYear(year: number): string {
  return `${STORAGE_PREFIX}${year}`
}

export function loadCustomJournalEntries(year: number): LoadedCustomJournalData {
  try {
    const raw = localStorage.getItem(keyForYear(year))
    if (raw) {
      const parsed = JSON.parse(raw) as {
        sheets?: unknown
        entries?: unknown
        lastModified?: unknown
      } | null
      const entries = Array.isArray(parsed?.entries)
        ? sortCustomJournalEntries(
            parsed.entries
              .map((item, idx) => (
                item && typeof item === 'object'
                  ? normalizeCustomJournalEntry(item as Partial<CustomJournalEntry>, `cj-${year}-${idx + 1}`)
                  : null
              ))
              .filter((item): item is CustomJournalEntry => item !== null),
          )
        : []
      const rawSheets = Array.isArray(parsed?.sheets)
        ? parsed.sheets
            .map((item, idx) => (
              item && typeof item === 'object'
                ? normalizeCustomJournalSheet(item as Partial<CustomJournalSheet>, idx + 1)
                : null
            ))
            .filter((item): item is CustomJournalSheet => item !== null)
        : []
      return {
        sheets: ensureCustomSheets(rawSheets, entries),
        entries,
        lastModified: typeof parsed?.lastModified === 'number' ? parsed.lastModified : 0,
      }
    }
  } catch {
    // 破損時は初期状態として扱う
  }
  return {
    sheets: [createDefaultCustomSheet()],
    entries: [],
    lastModified: 0,
  }
}

export function saveCustomJournalEntries(
  year: number,
  entries: readonly CustomJournalEntry[],
  sheets?: readonly CustomJournalSheet[],
): LoadedCustomJournalData {
  const normalizedEntries = sortCustomJournalEntries(
    entries
      .map((item, idx) => normalizeCustomJournalEntry(item, `cj-${year}-${idx + 1}`))
      .filter((item): item is CustomJournalEntry => item !== null),
  )
  const rawSheets = sheets
    ? sheets
        .map((item, idx) => normalizeCustomJournalSheet(item, idx + 1))
        .filter((item): item is CustomJournalSheet => item !== null)
    : loadCustomJournalEntries(year).sheets
  const normalizedSheets = ensureCustomSheets(rawSheets, normalizedEntries)
  const lastModified = Date.now()
  try {
    localStorage.setItem(
      keyForYear(year),
      JSON.stringify({
        sheets: normalizedSheets,
        entries: normalizedEntries,
        lastModified,
      }),
    )
  } catch (error) {
    reportStorageError(`customJournal:${STORAGE_PREFIX}${year}`, error)
  }
  return {
    sheets: normalizedSheets,
    entries: normalizedEntries,
    lastModified,
  }
}

export function deleteCustomJournalYearEntries(year: number): void {
  try {
    localStorage.removeItem(keyForYear(year))
  } catch {
    // 無視
  }
}
