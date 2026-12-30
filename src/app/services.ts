export const serviceIds = ['uber', 'demaekan', 'rocketnow'] as const
export type ServiceId = (typeof serviceIds)[number]

export const defaultServiceId: ServiceId = 'uber'

export interface ServiceDefinition {
  id: ServiceId
  label: string
  shortLabel: string
  description: string
  defaultTag: string
}

export const services: readonly ServiceDefinition[] = [
  {
    id: 'uber',
    label: 'Uber Eats',
    shortLabel: 'Uber',
    description: '週ごとの売上明細（PDF）から、売上・現金相殺・銀行振込の帳簿を構築します。',
    defaultTag: 'Uber',
  },
  {
    id: 'demaekan',
    label: '出前館',
    shortLabel: '出前館',
    description: '半月ごとの支払通知書（PDF）から締め日相殺・総額主義の帳簿を構築します。',
    defaultTag: '出前館',
  },
  {
    id: 'rocketnow',
    label: 'RocketNow',
    shortLabel: 'Rocket',
    description: '支払明細書（週ごとの一覧）をもとに明細を入力して帳簿を構築します。',
    defaultTag: 'Rocket',
  },
] as const

export function isServiceId(value: unknown): value is ServiceId {
  return typeof value === 'string' && (serviceIds as readonly string[]).includes(value)
}

export function getServiceDefinition(id: ServiceId): ServiceDefinition {
  return services.find(s => s.id === id) ?? services[0]
}

export function normalizeServiceTag(raw: string | undefined, serviceId?: ServiceId): string {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return serviceId ? getServiceDefinition(serviceId).defaultTag : ''
  const unwrapped = trimmed.replace(/^\[+/, '').replace(/\]+$/, '').trim()
  if (serviceId === 'demaekan' && unwrapped === 'DMC') return getServiceDefinition('demaekan').defaultTag
  return unwrapped
}

export function formatServiceDescriptionTag(tag: string): string {
  const cleaned = normalizeServiceTag(tag)
  return cleaned ? `[${cleaned}]` : ''
}

export function serviceBankKey(serviceId: ServiceId, recordId: string): string {
  return `${serviceId}:${recordId}`
}

export interface BankBreakdownItem {
  accountName: string
  amount: bigint
}

export interface BankTransactionEvent {
  key: string
  serviceId: ServiceId
  serviceLabel: string
  recordId: string
  settlementDate: string
  kind: '入金' | '返還送金'
  amount: number
  breakdown: BankBreakdownItem[]
}
