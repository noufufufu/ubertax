import type { DmcPaymentStatement } from '../../domain/dmc/index.ts'
import { monthOfRocketNowStatement, type RocketNowStatement } from '../../domain/rocketnow/index.ts'
import { monthOfUberPdfStatement, type UberWeeklyStatement } from '../../domain/uberPdf/index.ts'
import { defaultServiceId, serviceBankKey, type ServiceId } from '../services.ts'
import {
  deleteDmcMonthStatements,
  deleteDmcStatement,
  upsertDmcStatements,
  type UpsertDmcStatementsResult,
} from '../storage/dmcStorage.ts'
import {
  loadRocketNowStatements,
  saveRocketNowStatements as persistRocketNowStatements,
} from '../storage/rocketNowStorage.ts'
import {
  deleteUberPdfMonthStatements,
  deleteUberPdfStatement,
  upsertUberPdfStatements,
  type UpsertUberPdfStatementsResult,
} from '../storage/uberPdfStorage.ts'
import type { YearStoreContext } from './yearState.ts'

export function createYearRecordActions(ctx: YearStoreContext) {
  const { yearData, ensureServiceWorkflow, rebuildYearDataPatch, touchWorkflow, pruneBankReconciliations } = ctx

  function importUberPdfStatements(
    year: number,
    incoming: readonly UberWeeklyStatement[],
  ): UpsertUberPdfStatementsResult {
    const result = upsertUberPdfStatements(year, incoming)
    const changed = [...result.added, ...result.updated]
    if (changed.length > 0) {
      touchWorkflow(year, (_wf, ts) => {
        const swf = ensureServiceWorkflow(year, 'uber')
        for (const stmt of changed) {
          const m = monthOfUberPdfStatement(stmt, year)
          if (m) swf.recordsUpdatedAt[m] = ts
        }
      })
      rebuildYearDataPatch(year, {
        uberStatements: result.statements,
        uberPdfLastModified: result.lastModified,
      })
    }
    return result
  }

  function removeUberPdfStatement(year: number, periodKey: string): boolean {
    const current = yearData.value.services.uber?.uberStatements.find(s => s.period?.periodKey === periodKey)
    const result = deleteUberPdfStatement(year, periodKey)
    if (!result.deleted) return false

    touchWorkflow(year, (wf, ts) => {
      const swf = ensureServiceWorkflow(year, 'uber')
      const m = current ? monthOfUberPdfStatement(current, year) : null
      if (m) swf.recordsUpdatedAt[m] = ts
      delete wf.bankReconciliations[serviceBankKey('uber', periodKey)]
    })
    rebuildYearDataPatch(year, {
      uberStatements: result.statements,
      uberPdfLastModified: result.lastModified,
    })
    return true
  }

  function importDmcStatements(
    year: number,
    incoming: readonly DmcPaymentStatement[],
  ): UpsertDmcStatementsResult {
    const result = upsertDmcStatements(year, incoming)
    const changed = [...result.added, ...result.updated]
    if (changed.length > 0) {
      touchWorkflow(year, (_wf, ts) => {
        const swf = ensureServiceWorkflow(year, 'demaekan')
        for (const stmt of changed) {
          if (stmt.period?.month) swf.recordsUpdatedAt[stmt.period.month] = ts
        }
      })
      rebuildYearDataPatch(year, {
        dmcStatements: result.statements,
        dmcLastModified: result.lastModified,
      })
    }
    return result
  }

  function removeDmcStatement(year: number, periodKey: string): boolean {
    const current = yearData.value.services.demaekan?.dmcStatements.find(s => s.period?.periodKey === periodKey)
    const result = deleteDmcStatement(year, periodKey)
    if (!result.deleted) return false

    touchWorkflow(year, (wf, ts) => {
      const swf = ensureServiceWorkflow(year, 'demaekan')
      if (current?.period?.month) swf.recordsUpdatedAt[current.period.month] = ts
      delete wf.bankReconciliations[serviceBankKey('demaekan', periodKey)]
    })
    rebuildYearDataPatch(year, {
      dmcStatements: result.statements,
      dmcLastModified: result.lastModified,
    })
    return true
  }

  function saveRocketNowStatements(
    year: number,
    incoming: readonly RocketNowStatement[],
  ): { statements: RocketNowStatement[]; lastModified: number } {
    const previous = loadRocketNowStatements(year).statements
    const saved = persistRocketNowStatements(year, incoming)
    const touchedMonths = new Set<number>()
    for (const stmt of [...previous, ...saved.statements]) {
      const m = monthOfRocketNowStatement(stmt)
      if (m !== null) touchedMonths.add(m)
    }
    const remainingKeys = new Set(saved.statements.map(s => serviceBankKey('rocketnow', s.id)))
    touchWorkflow(year, (wf, ts) => {
      const swf = ensureServiceWorkflow(year, 'rocketnow')
      for (const m of touchedMonths) {
        swf.recordsUpdatedAt[m] = ts
      }
      for (const stmt of saved.statements) {
        const m = monthOfRocketNowStatement(stmt)
        if (m !== null) delete swf.inactiveMonths[m]
      }
      pruneBankReconciliations(wf, 'rocketnow', remainingKeys)
    })
    rebuildYearDataPatch(year, {
      rocketNowStatements: saved.statements,
      rocketNowLastModified: saved.lastModified,
    })
    return saved
  }

  async function resetMonth(
    year: number,
    month: number,
    serviceId: ServiceId = defaultServiceId,
  ): Promise<number> {
    if (serviceId === 'rocketnow') {
      const current = loadRocketNowStatements(year).statements
      const remaining = current.filter(s => monthOfRocketNowStatement(s) !== month)
      const deletedCount = current.length - remaining.length
      if (deletedCount > 0) {
        saveRocketNowStatements(year, remaining)
      }
      return deletedCount
    }
    if (serviceId === 'demaekan') {
      const { statements, lastModified, deletedCount } = deleteDmcMonthStatements(year, month)
      if (deletedCount > 0) {
        const remainingKeys = new Set(statements.map(s => serviceBankKey('demaekan', s.period?.periodKey ?? '')))
        touchWorkflow(year, (wf, ts) => {
          ensureServiceWorkflow(year, 'demaekan').recordsUpdatedAt[month] = ts
          pruneBankReconciliations(wf, 'demaekan', remainingKeys)
        })
        rebuildYearDataPatch(year, { dmcStatements: statements, dmcLastModified: lastModified })
      }
      return deletedCount
    }

    const { statements, lastModified, deletedCount } = deleteUberPdfMonthStatements(year, month)
    if (deletedCount > 0) {
      const remainingKeys = new Set(statements.map(s => serviceBankKey('uber', s.period?.periodKey ?? '')))
      touchWorkflow(year, (wf, ts) => {
        ensureServiceWorkflow(year, 'uber').recordsUpdatedAt[month] = ts
        pruneBankReconciliations(wf, 'uber', remainingKeys)
      })
      rebuildYearDataPatch(year, { uberStatements: statements, uberPdfLastModified: lastModified })
    }
    return deletedCount
  }

  return {
    importUberPdfStatements,
    removeUberPdfStatement,
    importDmcStatements,
    removeDmcStatement,
    saveRocketNowStatements,
    resetMonth,
  }
}
