import {
  buildRocketNowPeriodKey,
  isValidIsoDate,
  type RocketNowStatement,
} from '../../domain/rocketnow/index.ts'
import { reportStorageError, storageSubKey } from './appStorage.ts'

export interface LoadedRocketNowStatements {
  statements: RocketNowStatement[]
  lastModified: number
}

const STORAGE_PREFIX = storageSubKey('rocketnow-statements:')

function keyForYear(year: number): string {
  return `${STORAGE_PREFIX}${year}`
}

function normalizeStatement(raw: Partial<RocketNowStatement>, index: number): RocketNowStatement | null {
  const startDate = typeof raw.startDate === 'string' ? raw.startDate.trim() : ''
  const endDate = typeof raw.endDate === 'string' ? raw.endDate.trim() : ''
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) return null
  const amount = typeof raw.amount === 'number' && Number.isFinite(raw.amount) ? Math.round(raw.amount) : 0
  const deliveryCount = typeof raw.deliveryCount === 'number' && Number.isFinite(raw.deliveryCount)
    ? Math.max(0, Math.round(raw.deliveryCount))
    : null
  const payoutDate = typeof raw.payoutDate === 'string' && isValidIsoDate(raw.payoutDate.trim())
    ? raw.payoutDate.trim()
    : ''
  const detail = typeof raw.detail === 'string' ? raw.detail.trim() : '配達'
  const id = typeof raw.id === 'string' && raw.id.trim()
    ? raw.id.trim()
    : `${buildRocketNowPeriodKey(startDate, endDate)}#${index + 1}`

  return { id, startDate, endDate, detail, payoutDate, deliveryCount, amount }
}

function sortStatements(list: readonly RocketNowStatement[]): RocketNowStatement[] {
  return [...list].sort(
    (a, b) => a.endDate.localeCompare(b.endDate) || a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id),
  )
}

export function loadRocketNowStatements(year: number): LoadedRocketNowStatements {
  try {
    const raw = localStorage.getItem(keyForYear(year))
    if (raw) {
      const parsed = JSON.parse(raw) as { statements?: unknown; lastModified?: unknown } | null
      if (Array.isArray(parsed?.statements)) {
        const normalized = parsed.statements
          .map((item, idx) => (item && typeof item === 'object' ? normalizeStatement(item as Partial<RocketNowStatement>, idx) : null))
          .filter((item): item is RocketNowStatement => item !== null)
        return {
          statements: sortStatements(normalized),
          lastModified: typeof parsed.lastModified === 'number' ? parsed.lastModified : 0,
        }
      }
    }
  } catch {
    // 破損時は空データとして扱う
  }
  return { statements: [], lastModified: 0 }
}

export function saveRocketNowStatements(
  year: number,
  statements: readonly RocketNowStatement[],
): LoadedRocketNowStatements {
  const normalized = sortStatements(
    statements
      .map((item, idx) => normalizeStatement(item, idx))
      .filter((item): item is RocketNowStatement => item !== null),
  )
  const lastModified = Date.now()
  try {
    localStorage.setItem(keyForYear(year), JSON.stringify({ statements: normalized, lastModified }))
  } catch (error) {
    reportStorageError(`statement:${STORAGE_PREFIX}${year}`, error)
  }
  return { statements: normalized, lastModified }
}

export function deleteRocketNowYearStatements(year: number): void {
  try {
    localStorage.removeItem(keyForYear(year))
  } catch {
    // 無視
  }
}
