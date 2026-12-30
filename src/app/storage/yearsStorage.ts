import {
  initialCommonLedgerSettings,
  type CommonLedgerSettings,
} from '../../domain/ledger/index.ts'
import type { UberPdfYearBoundaryMode } from '../../domain/uberPdf/index.ts'
import {
  defaultServiceId,
  getServiceDefinition,
  isServiceId,
  normalizeServiceTag,
  serviceIds,
  type ServiceId,
} from '../services.ts'
import { readAppStorageContainer, writeAppStorageSection } from './appStorage.ts'

export interface BankSettings {
  /** 締め確定時に中間科目（未収入金・未払金）へ振り替えるか */
  useIntermediateAccount: boolean
}

export type CarryoverMode = 'auto' | 'manual'

export interface OpeningBalanceSettings {
  mode: CarryoverMode
  receivable: number
  advance: number
  depositsHeld: number
}

export interface ServiceYearSettings {
  descriptionTag: string
  /** 現金代引相殺分を「現金／売上」として省略圧縮記帳するか（Uber PDF / 出前館共通） */
  omitCashOffsetAsCashSale: boolean
  openingSettings: OpeningBalanceSettings
  /** Uber 週明細 PDF の年またぎ週の扱い ('split': 12/31境界按分 / 'closing-date': 締め日基準) */
  uberPdfYearBoundaryMode?: UberPdfYearBoundaryMode
}

export type ServiceSettingsByService = Partial<Record<ServiceId, ServiceYearSettings>>

export interface YearsState {
  list: number[]
  selected: number | null
  enabledServices: Record<number, ServiceId[]>
  commonLedgerSettings: Record<number, CommonLedgerSettings>
  bankSettings: Record<number, BankSettings>
  serviceSettings: Record<number, ServiceSettingsByService>
}

export function getCommonLedgerSettings(years: YearsState, year: number): CommonLedgerSettings {
  return initialCommonLedgerSettings(years.commonLedgerSettings[year])
}

export function initialEnabledServices(previous?: unknown): ServiceId[] {
  if (Array.isArray(previous)) {
    const valid = previous.filter((id): id is ServiceId => isServiceId(id))
    return serviceIds.filter(id => valid.includes(id))
  }
  return []
}

export function getEnabledServices(years: YearsState, year: number): ServiceId[] {
  return initialEnabledServices(years.enabledServices[year])
}

export function initialBankSettings(previous?: Partial<BankSettings> | null): BankSettings {
  return {
    useIntermediateAccount:
      typeof previous?.useIntermediateAccount === 'boolean' ? previous.useIntermediateAccount : true,
  }
}

export function initialOpeningSettings(
  previous?: Partial<OpeningBalanceSettings> | null,
  defaultMode: CarryoverMode = 'auto',
): OpeningBalanceSettings {
  const normalizeAmount = (value: unknown): number => (
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
  )
  const mode: CarryoverMode = previous?.mode === 'manual'
    ? 'manual'
    : previous?.mode === 'auto'
      ? 'auto'
      : defaultMode
  return {
    mode,
    receivable: normalizeAmount(previous?.receivable),
    advance: normalizeAmount(previous?.advance),
    depositsHeld: normalizeAmount(previous?.depositsHeld),
  }
}

interface LegacyServiceYearSettingsInput extends Partial<ServiceYearSettings> {
  ledgerSettings?: { descriptionTag?: string }
  dmcSettings?: { omitCashOffsetAsCashSale?: boolean }
}

export function initialServiceYearSettings(
  previous?: LegacyServiceYearSettingsInput | null,
  options?: { carryOpeningAmounts?: boolean; serviceId?: ServiceId },
): ServiceYearSettings {
  const carryAmounts = options?.carryOpeningAmounts ?? true
  const serviceId = options?.serviceId ?? defaultServiceId
  const usesManualOpeningByDefault = serviceId === 'demaekan' || serviceId === 'rocketnow'
  const defaultOpeningMode: CarryoverMode = usesManualOpeningByDefault ? 'manual' : 'auto'

  const rawTag = previous?.descriptionTag ?? previous?.ledgerSettings?.descriptionTag
  const descriptionTag = normalizeServiceTag(rawTag, serviceId) || getServiceDefinition(serviceId).defaultTag

  const omitCashOffsetAsCashSale = typeof previous?.omitCashOffsetAsCashSale === 'boolean'
    ? previous.omitCashOffsetAsCashSale
    : Boolean(previous?.dmcSettings?.omitCashOffsetAsCashSale)

  return {
    descriptionTag,
    omitCashOffsetAsCashSale,
    openingSettings: initialOpeningSettings(
      carryAmounts
        ? previous?.openingSettings
        : previous?.openingSettings
          ? { mode: previous.openingSettings.mode }
          : undefined,
      defaultOpeningMode,
    ),
    uberPdfYearBoundaryMode: previous?.uberPdfYearBoundaryMode === 'closing-date' ? 'closing-date' : 'split',
  }
}

export function getServiceSettings(
  years: YearsState,
  year: number,
  serviceId: ServiceId = defaultServiceId,
): ServiceYearSettings {
  return initialServiceYearSettings(years.serviceSettings[year]?.[serviceId], { serviceId })
}

export function getServiceTagsMap(years: YearsState, year: number): Record<ServiceId, string> {
  return Object.fromEntries(
    serviceIds.map(sid => [
      sid,
      normalizeServiceTag(getServiceSettings(years, year, sid).descriptionTag, sid),
    ]),
  ) as Record<ServiceId, string>
}

export function loadYears(): YearsState {
  const saved = readAppStorageContainer().years as Partial<YearsState> | null | undefined
  if (Array.isArray(saved?.list)) {
    const list = saved.list.filter((y): y is number => typeof y === 'number' && Number.isInteger(y))
    const enabledServices: Record<number, ServiceId[]> = {}
    const commonLedgerSettings: Record<number, CommonLedgerSettings> = {}
    const bankSettings: Record<number, BankSettings> = {}
    const serviceSettings: Record<number, ServiceSettingsByService> = {}

    for (const year of list) {
      enabledServices[year] = initialEnabledServices(saved.enabledServices?.[year])
      bankSettings[year] = initialBankSettings(saved.bankSettings?.[year])
      commonLedgerSettings[year] = initialCommonLedgerSettings(saved.commonLedgerSettings?.[year])

      const perService: ServiceSettingsByService = {}
      const savedPerService = saved.serviceSettings?.[year]
      for (const sid of serviceIds) {
        perService[sid] = initialServiceYearSettings(savedPerService?.[sid], { serviceId: sid })
      }
      serviceSettings[year] = perService
    }

    return {
      list,
      selected: typeof saved.selected === 'number' ? saved.selected : null,
      enabledServices,
      commonLedgerSettings,
      bankSettings,
      serviceSettings,
    }
  }
  return { list: [], selected: null, enabledServices: {}, commonLedgerSettings: {}, bankSettings: {}, serviceSettings: {} }
}

export function saveYears(years: YearsState): void {
  writeAppStorageSection('years', years)
}
