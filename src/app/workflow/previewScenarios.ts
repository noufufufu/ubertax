import {
  buildDmcPreviewScenarios,
  buildRocketNowPreviewScenarios,
  buildUberPreviewScenarios,
  type ActivityScenarioCase,
} from '../../domain/scenarios.ts'
import type { ServiceId } from '../services.ts'
import {
  getCommonLedgerSettings,
  getServiceSettings,
  initialBankSettings,
  type YearsState,
} from '../storage/yearsStorage.ts'

export function buildPreviewScenariosForService(
  years: YearsState,
  year: number,
  serviceId: ServiceId,
): ActivityScenarioCase[] {
  const common = getCommonLedgerSettings(years, year)
  const svcSettings = getServiceSettings(years, year, serviceId)
  const useIntermediate = initialBankSettings(years.bankSettings[year]).useIntermediateAccount

  if (serviceId === 'demaekan') {
    return buildDmcPreviewScenarios(
      year,
      {
        ...common,
        descriptionTag: svcSettings.descriptionTag,
      },
      { omitCashOffsetAsCashSale: svcSettings.omitCashOffsetAsCashSale },
      useIntermediate,
    )
  }

  if (serviceId === 'rocketnow') {
    return buildRocketNowPreviewScenarios(
      year,
      {
        ...common,
        descriptionTag: svcSettings.descriptionTag,
      },
      useIntermediate,
    )
  }

  return buildUberPreviewScenarios(
    year,
    {
      ...common,
      descriptionTag: svcSettings.descriptionTag,
    },
    {
      omitCashOffsetAsCashSale: svcSettings.omitCashOffsetAsCashSale,
      useIntermediateAccount: useIntermediate,
    },
  )
}

export function buildPreviewScenariosForYear(
  years: YearsState,
  year: number,
  serviceIds: readonly ServiceId[],
): ActivityScenarioCase[] {
  const list: ActivityScenarioCase[] = []
  for (const sid of serviceIds) {
    list.push(...buildPreviewScenariosForService(years, year, sid))
  }
  return list
}
