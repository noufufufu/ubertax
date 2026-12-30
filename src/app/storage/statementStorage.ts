import { reportStorageError } from './appStorage.ts'

export interface StatementPeriodLike {
  period?: { periodKey: string } | null
}

export interface LoadedStatements<T> {
  statements: T[]
  lastModified: number
}

export interface UpsertStatementsResult<T> {
  statements: T[]
  lastModified: number
  added: T[]
  updated: T[]
  skippedOtherYear: T[]
  skippedInvalid: T[]
}

export interface StatementStorageConfig<T extends StatementPeriodLike> {
  storagePrefix: string
  sortKey: (stmt: T) => string
  belongsToYear: (stmt: T, year: number) => boolean
  belongsToMonth: (stmt: T, year: number, month: number) => boolean
}

export function createStatementStorage<T extends StatementPeriodLike>(config: StatementStorageConfig<T>) {
  function keyForYear(year: number): string {
    return `${config.storagePrefix}${year}`
  }

  function sortStatements(list: readonly T[]): T[] {
    return [...list].sort((a, b) => config.sortKey(a).localeCompare(config.sortKey(b)))
  }

  function load(year: number): LoadedStatements<T> {
    try {
      const raw = localStorage.getItem(keyForYear(year))
      if (raw) {
        const parsed = JSON.parse(raw) as { statements?: unknown; lastModified?: unknown } | null
        if (Array.isArray(parsed?.statements)) {
          return {
            statements: sortStatements(parsed.statements as T[]),
            lastModified: typeof parsed.lastModified === 'number' ? parsed.lastModified : 0,
          }
        }
      }
    } catch {
      // 破損時は空データとして扱う
    }
    return { statements: [], lastModified: 0 }
  }

  function save(year: number, statements: T[]): number {
    const lastModified = Date.now()
    const payload = {
      statements: sortStatements(statements),
      lastModified,
    }
    try {
      localStorage.setItem(keyForYear(year), JSON.stringify(payload))
    } catch (error) {
      reportStorageError(`statement:${config.storagePrefix}${year}`, error)
    }
    return lastModified
  }

  function upsert(year: number, incoming: readonly T[]): UpsertStatementsResult<T> {
    const current = load(year)
    const byKey = new Map<string, T>()
    for (const stmt of current.statements) {
      if (stmt.period?.periodKey) byKey.set(stmt.period.periodKey, stmt)
    }

    const added: T[] = []
    const updated: T[] = []
    const skippedOtherYear: T[] = []
    const skippedInvalid: T[] = []

    for (const stmt of incoming) {
      if (!stmt.period?.periodKey) {
        skippedInvalid.push(stmt)
        continue
      }
      if (!config.belongsToYear(stmt, year)) {
        skippedOtherYear.push(stmt)
        continue
      }
      if (byKey.has(stmt.period.periodKey)) {
        updated.push(stmt)
      } else {
        added.push(stmt)
      }
      byKey.set(stmt.period.periodKey, stmt)
    }

    const nextList = sortStatements([...byKey.values()])
    const lastModified = added.length > 0 || updated.length > 0
      ? save(year, nextList)
      : current.lastModified

    return {
      statements: nextList,
      lastModified,
      added,
      updated,
      skippedOtherYear,
      skippedInvalid,
    }
  }

  function deleteByKey(
    year: number,
    periodKey: string,
  ): { statements: T[]; lastModified: number; deleted: boolean } {
    const current = load(year)
    const next = current.statements.filter(s => s.period?.periodKey !== periodKey)
    if (next.length === current.statements.length) {
      return { statements: current.statements, lastModified: current.lastModified, deleted: false }
    }
    const lastModified = save(year, next)
    return { statements: next, lastModified, deleted: true }
  }

  function deleteByMonth(
    year: number,
    month: number,
  ): { statements: T[]; lastModified: number; deletedCount: number } {
    const current = load(year)
    const next = current.statements.filter(s => !config.belongsToMonth(s, year, month))
    const deletedCount = current.statements.length - next.length
    if (deletedCount === 0) {
      return { statements: current.statements, lastModified: current.lastModified, deletedCount: 0 }
    }
    const lastModified = save(year, next)
    return { statements: next, lastModified, deletedCount }
  }

  function deleteYear(year: number): void {
    try {
      localStorage.removeItem(keyForYear(year))
    } catch {
      // 無視
    }
  }

  return { load, upsert, deleteByKey, deleteByMonth, deleteYear }
}
