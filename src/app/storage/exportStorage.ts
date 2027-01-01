import type { ExportAccountKey, ExportFormatId, ExportSubAccountMode } from '../../export/types.ts'
import type { ServiceId } from '../services.ts'
import { readAppStorageContainer, writeAppStorageSection } from './appStorage.ts'

export interface YayoiTagOption {
  readonly value: string
  readonly label: string
  readonly color?: string
}

export const YAYOI_TAG_OPTIONS: readonly YayoiTagOption[] = [
  { value: '0', label: 'なし' },
  { value: '1', label: '1: 赤', color: '#dc2626' },
  { value: '2', label: '2: 緑', color: '#16a34a' },
  { value: '3', label: '3: 青', color: '#2563eb' },
  { value: '4', label: '4: 橙', color: '#ea580c' },
  { value: '5', label: '5: 黄', color: '#ca8a04' },
] as const

export const defaultYayoiServiceTags: Readonly<Record<ServiceId, string>> = {
  uber: '2',
  demaekan: '1',
  rocketnow: '3',
}

export interface SoftwareExportSettings {
  configured?: boolean
  useTaxCategory: boolean
  bankAccountName: string
  useSubAccounts: boolean
  subAccountMode: ExportSubAccountMode
  includeServiceTagInDescription: boolean
  yayoiServiceTags: Partial<Record<ServiceId, string>>
  accountAliases: Partial<Record<ExportAccountKey, string>>
  subAccounts: Partial<Record<ExportAccountKey, string>>
  freewayCompanyCode: string
  freewayAccountCodes: Record<string, string>
}

export interface YearExportSettings {
  selectedFormat: ExportFormatId
  enabledFormats: ExportFormatId[]
  perFormat: Record<ExportFormatId, SoftwareExportSettings>
}

export type ExportSettingsByYear = Record<number, YearExportSettings>

export const defaultFreewayCodes: Readonly<Record<string, string>> = {
  cash: '1100',
  bank: '1120',
  bankIn: '1120',
  bankOut: '1120',
  receivable: '1160',
  advance: '1412',
  settlementPayments: '1412',
  bankTransit: '1450',
  bankReturnTransit: '4140',
  depositsHeld: '4170',
  settlementReceipts: '4190',
  sales: '8000',
  transferFee: '8581',
  事業主貸: '3180',
  店主貸: '3180',
  事業主借: '7320',
  店主借: '7320',
  元入金: '7330',
  shokuchi: '000',
}

const defaultAliasesByFormat: Record<ExportFormatId, Partial<Record<ExportAccountKey, string>>> = {
  yayoi: { bankTransit: '未収金', sales: '売上' },
  freee: { sales: '売上高' },
  moneyforward: { bankTransit: '未収金', sales: '売上高' },
  freeway: {},
}

const allFormatIds: readonly ExportFormatId[] = ['yayoi', 'freee', 'moneyforward', 'freeway']

function resolveSubAccountMode(
  formatId: ExportFormatId,
  previous?: Partial<SoftwareExportSettings> | null,
): ExportSubAccountMode {
  if (previous?.subAccountMode === 'service' || previous?.subAccountMode === 'custom' || previous?.subAccountMode === 'none') {
    return previous.subAccountMode
  }
  if (previous?.useSubAccounts === true) return 'custom'
  return formatId === 'freeway' ? 'none' : 'service'
}

export function initialSoftwareExportSettings(
  formatId: ExportFormatId,
  previous?: Partial<SoftwareExportSettings> | null,
): SoftwareExportSettings {
  const subAccountMode = resolveSubAccountMode(formatId, previous)
  return {
    configured: Boolean(previous?.configured),
    useTaxCategory: typeof previous?.useTaxCategory === 'boolean' ? previous.useTaxCategory : true,
    bankAccountName: typeof previous?.bankAccountName === 'string' ? previous.bankAccountName : '',
    useSubAccounts: subAccountMode !== 'none',
    subAccountMode,
    includeServiceTagInDescription:
      typeof previous?.includeServiceTagInDescription === 'boolean'
        ? previous.includeServiceTagInDescription
        : true,
    yayoiServiceTags: {
      ...defaultYayoiServiceTags,
      ...(previous?.yayoiServiceTags ?? {}),
    },
    accountAliases: previous?.accountAliases
      ? { ...previous.accountAliases }
      : { ...defaultAliasesByFormat[formatId] },
    subAccounts: { ...(previous?.subAccounts ?? {}) },
    freewayCompanyCode: typeof previous?.freewayCompanyCode === 'string' ? previous.freewayCompanyCode : '0',
    freewayAccountCodes: {
      ...defaultFreewayCodes,
      ...(previous?.freewayAccountCodes ?? {}),
    },
  }
}

export function initialYearExportSettings(previous?: Partial<YearExportSettings> | null): YearExportSettings {
  const enabledFormats: ExportFormatId[] = Array.isArray(previous?.enabledFormats)
    ? previous.enabledFormats.filter((id): id is ExportFormatId => allFormatIds.includes(id))
    : ['yayoi']

  const selectedFormat: ExportFormatId =
    previous?.selectedFormat && allFormatIds.includes(previous.selectedFormat)
      ? previous.selectedFormat
      : (enabledFormats[0] ?? 'yayoi')

  const perFormat = Object.fromEntries(
    allFormatIds.map(id => [id, initialSoftwareExportSettings(id, previous?.perFormat?.[id])]),
  ) as Record<ExportFormatId, SoftwareExportSettings>

  return {
    selectedFormat,
    enabledFormats,
    perFormat,
  }
}

export function loadExportSettings(): ExportSettingsByYear {
  const saved = readAppStorageContainer().exportSettings as Record<string, Partial<YearExportSettings>> | null | undefined
  if (saved && typeof saved === 'object') {
    const result: ExportSettingsByYear = {}
    for (const [yearKey, value] of Object.entries(saved)) {
      const year = Number(yearKey)
      if (Number.isInteger(year) && value && typeof value === 'object') {
        result[year] = initialYearExportSettings(value)
      }
    }
    return result
  }
  return {}
}

export function saveExportSettings(settings: ExportSettingsByYear): void {
  writeAppStorageSection('exportSettings', settings)
}
