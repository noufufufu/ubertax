import type { DmcPaymentStatement } from '../../domain/dmc/index.ts'
import type { RocketNowStatement } from '../../domain/rocketnow/index.ts'
import type { UberWeeklyStatement } from '../../domain/uberPdf/index.ts'
import type { CalendarMonth } from '../../util/periods.ts'
import {
  serviceIds,
  type BankTransactionEvent,
  type ServiceId,
} from '../services.ts'
import {
  analyzeServiceMonthsWorkflow,
  type MonthWorkflowStatus,
  type ServiceLedger,
} from '../services/index.ts'
import {
  getServiceWorkflow,
  isMonthExportValid,
  type ServiceWorkflowState,
  type YearWorkflowState,
} from '../storage/workflowStorage.ts'

export interface SidebarTaskItem {
  id: string
  label: string
  count: number
  severity: 'error' | 'option'
  routeName: 'import' | 'settings' | 'review' | 'export' | 'ledger'
  serviceId?: ServiceId
  badgeTarget: 'import' | 'settings' | 'review' | 'export' | 'ledger'
}

export interface ServiceChecklistSummary {
  serviceId: ServiceId
  months: MonthWorkflowStatus[]
  missingMonthsCount: number
  importedMonthsCount: number
  inactiveMonthsCount: number
  ledgerIssueCount: number
  uncheckedActiveMonthsCount: number
  tasks: SidebarTaskItem[]
}

export interface YearSuiteChecklistSummary {
  services: Partial<Record<ServiceId, ServiceChecklistSummary>>
  activeMonthsCount: number
  unexportedActiveMonthsCount: number
  bankEventsCount: number
  bankReconciliationRemaining: number
  tasks: SidebarTaskItem[]
}

export function analyzeMonthsWorkflow(
  year: number,
  serviceWorkflow: ServiceWorkflowState | undefined,
  dmcStatements?: readonly DmcPaymentStatement[],
  serviceId?: ServiceId,
  uberStatements?: readonly UberWeeklyStatement[],
  rocketNowStatements?: readonly RocketNowStatement[],
): MonthWorkflowStatus[] {
  return analyzeServiceMonthsWorkflow(
    year,
    serviceId,
    {
      dmcStatements,
      uberStatements,
      rocketNowStatements,
    },
    serviceWorkflow,
  )
}

export function buildServiceChecklist(
  year: number,
  serviceId: ServiceId,
  ledger: ServiceLedger | undefined,
  serviceWorkflow: ServiceWorkflowState | undefined,
  dmcStatements?: readonly DmcPaymentStatement[],
  uberStatements?: readonly UberWeeklyStatement[],
  rocketNowStatements?: readonly RocketNowStatement[],
): ServiceChecklistSummary {
  const months = analyzeMonthsWorkflow(
    year,
    serviceWorkflow,
    dmcStatements,
    serviceId,
    uberStatements,
    rocketNowStatements,
  )
  const importedMonthsCount = months.filter(m => m.importStatus === 'imported').length
  const inactiveMonthsCount = months.filter(m => m.importStatus === 'inactive').length
  const missingMonthsCount = months.filter(m => m.importStatus === 'missing').length

  const ledgerIssueCount = ledger?.journal.issues.length ?? 0
  const activeMonths = months.filter(m => m.recordCount > 0)
  const uncheckedActiveMonthsCount = activeMonths.filter(m => !m.ledgerCheckValid).length

  const tasks: SidebarTaskItem[] = []
  if (missingMonthsCount > 0) {
    tasks.push({
      id: `${serviceId}:missing-months`,
      label: `未取込の月が ${missingMonthsCount} ヶ月あります`,
      count: missingMonthsCount,
      severity: 'option',
      routeName: 'import',
      serviceId,
      badgeTarget: 'import',
    })
  }
  if (ledgerIssueCount > 0) {
    tasks.push({
      id: `${serviceId}:ledger-issues`,
      label: `過入金などの要確認が ${ledgerIssueCount} 件あります`,
      count: ledgerIssueCount,
      severity: 'error',
      routeName: 'review',
      serviceId,
      badgeTarget: 'review',
    })
  }
  if (uncheckedActiveMonthsCount > 0) {
    tasks.push({
      id: `${serviceId}:ledger-check`,
      label: `月別帳簿の確認が ${uncheckedActiveMonthsCount} ヶ月残っています`,
      count: uncheckedActiveMonthsCount,
      severity: 'option',
      routeName: 'ledger',
      serviceId,
      badgeTarget: 'ledger',
    })
  }

  return {
    serviceId,
    months,
    missingMonthsCount,
    importedMonthsCount,
    inactiveMonthsCount,
    ledgerIssueCount,
    uncheckedActiveMonthsCount,
    tasks,
  }
}

export function buildYearSuiteChecklist(
  year: number,
  servicesInput: Partial<Record<ServiceId, {
    uberStatements?: readonly UberWeeklyStatement[]
    dmcStatements?: readonly DmcPaymentStatement[]
    rocketNowStatements?: readonly RocketNowStatement[]
    ledger?: ServiceLedger
  }>>,
  bankEvents: readonly BankTransactionEvent[],
  workflow: YearWorkflowState | undefined,
  enabledIds: readonly ServiceId[] = serviceIds,
): YearSuiteChecklistSummary {
  const serviceSummaries: Partial<Record<ServiceId, ServiceChecklistSummary>> = {}
  const activeMonthSet = new Set<CalendarMonth>()

  for (const sid of enabledIds) {
    const input = servicesInput[sid]
    const summary = buildServiceChecklist(
      year,
      sid,
      input?.ledger,
      getServiceWorkflow(workflow, sid),
      input?.dmcStatements,
      input?.uberStatements,
      input?.rocketNowStatements,
    )
    serviceSummaries[sid] = summary
    for (const m of summary.months) {
      if (m.recordCount > 0) activeMonthSet.add(m.month)
    }
  }

  const activeMonths = [...activeMonthSet]
  const unexportedActiveMonthsCount = activeMonths.filter(m => !isMonthExportValid(workflow, m)).length
  const bankEventsCount = bankEvents.length
  const bankReconciliationRemaining = bankEvents.filter(e => !workflow?.bankReconciliations[e.key]).length

  const tasks: SidebarTaskItem[] = []
  for (const sid of serviceIds) {
    const s = serviceSummaries[sid]
    if (s) tasks.push(...s.tasks)
  }
  if (bankReconciliationRemaining > 0) {
    tasks.push({
      id: 'bank-reconcile',
      label: `銀行取引の整合性確認が ${bankReconciliationRemaining} 件あります`,
      count: bankReconciliationRemaining,
      severity: 'option',
      routeName: 'export',
      badgeTarget: 'export',
    })
  }
  if (unexportedActiveMonthsCount > 0) {
    tasks.push({
      id: 'export-months',
      label: `会計ソフトへの書き出しが ${unexportedActiveMonthsCount} ヶ月残っています`,
      count: unexportedActiveMonthsCount,
      severity: 'option',
      routeName: 'export',
      badgeTarget: 'export',
    })
  }

  return {
    services: serviceSummaries,
    activeMonthsCount: activeMonths.length,
    unexportedActiveMonthsCount,
    bankEventsCount,
    bankReconciliationRemaining,
    tasks,
  }
}
