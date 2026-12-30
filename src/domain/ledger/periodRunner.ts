import { initialCommonLedgerSettings, type CommonLedgerSettings } from './accounts.ts'
import { groupActivitiesByPeriod, type Activity } from './activity.ts'
import { ChartOfAccounts } from './chartOfAccounts.ts'
import { postActivityPeriods, type GenericBankEvent, type GenericBookkeepingOptions } from './engine.ts'
import { Journal } from './journal.ts'
import type { BalanceMap, JournalIssue } from './types.ts'

export interface PeriodJournalSetup {
  year: number
  serviceId?: string
  settings?: Partial<CommonLedgerSettings> | null
  defaultDescriptionTag: string
  openingBalances?: Partial<BalanceMap>
  resolveOpeningBalances?: (baseOpening: BalanceMap) => BalanceMap
}

export interface PeriodBookkeepingResult {
  journal: Journal
  bankEvents: GenericBankEvent[]
  activities: Activity[]
}

/**
 * 期間明細（半月・週明細など）を共通の Journal / postActivityPeriods パイプラインで記帳するランナー。
 */
export function runPeriodBookkeeping(
  setup: PeriodJournalSetup,
  buildActivities: () => { activities: Activity[]; issues: readonly JournalIssue[] },
  options: GenericBookkeepingOptions,
): PeriodBookkeepingResult {
  const baseSettings = initialCommonLedgerSettings(setup.settings)
  const settings: CommonLedgerSettings = {
    ...baseSettings,
    descriptionTag: setup.settings?.descriptionTag !== undefined
      ? baseSettings.descriptionTag
      : (baseSettings.descriptionTag || setup.defaultDescriptionTag),
  }
  const chart = new ChartOfAccounts(settings.accountNames)
  const baseOpening: BalanceMap = {
    ...chart.createZeroBalances(),
    ...(setup.openingBalances ?? {}),
  }
  const openingBalances = setup.resolveOpeningBalances ? setup.resolveOpeningBalances(baseOpening) : baseOpening

  const { activities, issues } = buildActivities()
  const buckets = groupActivitiesByPeriod(activities)

  const journal = new Journal({
    year: setup.year,
    serviceId: setup.serviceId,
    chart,
    settings,
    openingBalances,
    issues,
  })

  const bankEvents = postActivityPeriods(journal, buckets, options)
  journal.reorderByDate()

  return { journal, bankEvents, activities }
}
