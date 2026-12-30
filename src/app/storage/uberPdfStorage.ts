import { monthOfUberPdfStatement, type UberWeeklyStatement } from '../../domain/uberPdf/index.ts'
import { storageSubKey } from './appStorage.ts'
import {
  createStatementStorage,
  type LoadedStatements,
  type UpsertStatementsResult,
} from './statementStorage.ts'

export type LoadedUberPdfStatements = LoadedStatements<UberWeeklyStatement>
export type UpsertUberPdfStatementsResult = UpsertStatementsResult<UberWeeklyStatement>

export function belongsToUberPdfYear(stmt: UberWeeklyStatement, year: number): boolean {
  if (!stmt.period) return false
  return stmt.period.startYear === year || stmt.period.endYear === year
}

const storage = createStatementStorage<UberWeeklyStatement>({
  storagePrefix: storageSubKey('uber-pdf-statements:'),
  sortKey: stmt => stmt.period?.startDate ?? stmt.sourceFileName,
  belongsToYear: belongsToUberPdfYear,
  belongsToMonth: (stmt, year, month) => monthOfUberPdfStatement(stmt, year) === month,
})

export const loadUberPdfStatements = storage.load
export const upsertUberPdfStatements = storage.upsert
export const deleteUberPdfStatement = storage.deleteByKey
export const deleteUberPdfMonthStatements = storage.deleteByMonth
export const deleteUberPdfYearStatements = storage.deleteYear
