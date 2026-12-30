import type { DmcPaymentStatement } from '../../domain/dmc/index.ts'
import { storageSubKey } from './appStorage.ts'
import {
  createStatementStorage,
  type LoadedStatements,
  type UpsertStatementsResult,
} from './statementStorage.ts'

export type LoadedDmcStatements = LoadedStatements<DmcPaymentStatement>
export type UpsertDmcStatementsResult = UpsertStatementsResult<DmcPaymentStatement>

const storage = createStatementStorage<DmcPaymentStatement>({
  storagePrefix: storageSubKey('dmc-statements:'),
  sortKey: stmt => stmt.period?.endDate ?? stmt.sourceFileName,
  belongsToYear: (stmt, year) => stmt.period?.year === year,
  belongsToMonth: (stmt, year, month) => stmt.period?.year === year && stmt.period?.month === month,
})

export const loadDmcStatements = storage.load
export const upsertDmcStatements = storage.upsert
export const deleteDmcStatement = storage.deleteByKey
export const deleteDmcMonthStatements = storage.deleteByMonth
export const deleteDmcYearStatements = storage.deleteYear
