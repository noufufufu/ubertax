import type { CommonLedgerSettings, Journal, JournalEntry } from '../../domain/ledger/index.ts'
import { monthOfDate } from '../../util/date.ts'
import type { ServiceId } from '../services.ts'
import {
  summarizeServiceHomeStat,
  type ServiceHomeStat,
  type YearDataState,
} from '../services/index.ts'
import {
  getCommonLedgerSettings,
  getEnabledServices,
  getServiceSettings,
  initialBankSettings,
  type BankSettings,
  type ServiceYearSettings,
  type YearsState,
} from '../storage/yearsStorage.ts'
import type { YearSuiteChecklistSummary } from '../workflow/checklist.ts'
import type { YearStoreContext } from './yearState.ts'

export interface YearLedgerSettingsSnapshot {
  year: number
  enabledServices: ServiceId[]
  commonLedgerSettings: CommonLedgerSettings
  bankSettings: BankSettings
  serviceSettings: Partial<Record<ServiceId, ServiceYearSettings>>
}

export interface ServiceLedgerIssueItem {
  serviceId: ServiceId
  issue: Journal['issues'][number]
}

export interface JournalEntrySearchFilter {
  serviceId?: ServiceId
  month?: number
  account?: string
  keyword?: string
  limit?: number
}

export interface ServiceJournalEntryHit {
  serviceId: ServiceId
  entry: JournalEntry
}

export function getCombinedExportEntries(
  years: YearsState,
  yearData: YearDataState | null,
  year: number,
  months: readonly number[],
): JournalEntry[] {
  if (!yearData || yearData.year !== year) return []
  const enabled = getEnabledServices(years, year)
  const entries: JournalEntry[] = []
  for (const sid of enabled) {
    const s = yearData.services[sid]
    if (!s) continue
    entries.push(...s.ledger.journal.entriesForMonths(months))
  }
  return entries.sort((a, b) => a.date.localeCompare(b.date))
}

export function getYearLedgerSettingsSnapshot(
  years: YearsState,
  year: number,
): YearLedgerSettingsSnapshot {
  const enabledServices = getEnabledServices(years, year)
  const serviceSettings: Partial<Record<ServiceId, ServiceYearSettings>> = {}
  for (const sid of enabledServices) {
    serviceSettings[sid] = getServiceSettings(years, year, sid)
  }
  return {
    year,
    enabledServices,
    commonLedgerSettings: getCommonLedgerSettings(years, year),
    bankSettings: initialBankSettings(years.bankSettings[year]),
    serviceSettings,
  }
}

export function getYearServiceStats(
  years: YearsState,
  yearData: YearDataState | null,
  year: number,
  suiteSummary?: YearSuiteChecklistSummary | null,
): ServiceHomeStat[] {
  const enabled = getEnabledServices(years, year)
  const activeServices = yearData?.year === year ? yearData.services : {}

  return enabled.map((sid) => {
    const serviceData = activeServices[sid]
    const stat = summarizeServiceHomeStat(year, sid, serviceData)
    const checklist = suiteSummary?.services[sid]
    return {
      serviceId: sid,
      label: stat.label,
      valueText: stat.valueText,
      sales: stat.sales,
      ledgerIssueCount: checklist?.ledgerIssueCount ?? serviceData?.ledger.journal.issues.length ?? 0,
    }
  })
}

export function getYearLedgerIssues(
  years: YearsState,
  yearData: YearDataState | null,
  year: number,
  serviceId?: ServiceId,
): ServiceLedgerIssueItem[] {
  if (!yearData || yearData.year !== year) return []
  const targets = serviceId ? [serviceId] : getEnabledServices(years, year)
  const items: ServiceLedgerIssueItem[] = []
  for (const sid of targets) {
    const detail = yearData.services[sid]?.ledger.journal
    if (!detail) continue
    for (const issue of detail.issues) {
      items.push({ serviceId: sid, issue })
    }
  }
  return items
}

export function searchYearJournalEntries(
  years: YearsState,
  yearData: YearDataState | null,
  year: number,
  filter: JournalEntrySearchFilter = {},
): ServiceJournalEntryHit[] {
  if (!yearData || yearData.year !== year) return []
  const targets = filter.serviceId ? [filter.serviceId] : getEnabledServices(years, year)
  const limit = filter.limit ?? 50
  const keyword = filter.keyword?.trim().toLowerCase() ?? ''
  const hits: ServiceJournalEntryHit[] = []

  for (const sid of targets) {
    const s = yearData.services[sid]
    if (!s) continue
    const journal = s.ledger.journal
    const accounts = s.ledger.accounts

    for (const entry of journal.entries) {
      if (filter.month !== undefined && monthOfDate(entry.date) !== filter.month) continue
      if (filter.account) {
        const hasAccount = [...entry.debit, ...entry.credit].some((line) => {
          const name = accounts[line.account]?.name ?? line.account
          return line.account === filter.account || name === filter.account
        })
        if (!hasAccount) continue
      }
      if (keyword && !entry.description.toLowerCase().includes(keyword)) continue
      hits.push({ serviceId: sid, entry })
    }
  }

  hits.sort((a, b) => a.entry.date.localeCompare(b.entry.date))
  return limit > 0 ? hits.slice(0, limit) : hits
}

export function createYearLedgerQueryActions(ctx: YearStoreContext) {
  return {
    getCombinedExportEntries: (year: number, months: readonly number[]): JournalEntry[] =>
      getCombinedExportEntries(ctx.years, ctx.yearData.value, year, months),
  }
}
