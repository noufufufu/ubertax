import { defaultServiceId, serviceIds, type ServiceId } from '../services.ts'
import { readAppStorageContainer, writeAppStorageSection } from './appStorage.ts'

export type HalfPeriod = 'early' | 'late'

export function halfPeriodKey(month: number, half: HalfPeriod): string {
  return `${month}-${half}`
}

export interface ServiceWorkflowState {
  /** 月別(1..12)の取引データ最終更新タイムスタンプ */
  recordsUpdatedAt: Record<number, number>
  /** サービス固有の帳簿設定・期首設定の最終更新タイムスタンプ */
  settingsUpdatedAt: number
  /** 月別(1..12)の帳簿確認完了タイムスタンプ */
  ledgerCheckedAt: Record<number, number>
  /** 12ヶ月取り込みチェックにおける「稼働なし（確認済み）」フラグ */
  inactiveMonths: Record<number, boolean>
  /** 半月スロット別（"${month}-early" | "${month}-late"）の「稼働なし（確認済み）」フラグ */
  inactivePeriods: Record<string, boolean>
}

export function isHalfPeriodInactive(
  serviceState: ServiceWorkflowState | undefined,
  month: number,
  half: HalfPeriod,
): boolean {
  if (!serviceState) return false
  return Boolean(serviceState.inactivePeriods[halfPeriodKey(month, half)] || serviceState.inactiveMonths[month])
}

export function isUberWeekInactive(
  serviceState: ServiceWorkflowState | undefined,
  weekStart: string,
  month?: number,
): boolean {
  if (!serviceState) return false
  if (serviceState.inactivePeriods[`week:${weekStart}`]) return true
  if (month !== undefined && serviceState.inactiveMonths[month]) return true
  return false
}

export interface BankReconciliationMeta {
  /** 突合確認を行ったタイムスタンプ */
  reconciledAt: number
  /** 突合時点の金額・相手科目内訳スナップショット */
  snapshot: string
}

export interface EdgeCaseCheckMeta {
  /** エッジケースパターンを確認したタイムスタンプ */
  checkedAt: number
  /** 確認時点のパターン内容スナップショット（件数・勘定科目構成など） */
  snapshot: string
}

export interface YearWorkflowState {
  /** サービス別の帳簿構築ワークフロー状態 */
  services: Partial<Record<ServiceId, ServiceWorkflowState>>
  /** 年度共通設定（中間仕訳設定・書き出し設定）の最終更新タイムスタンプ */
  exportSettingsUpdatedAt: number
  /** 月別(1..12)の会計ソフト一括書き出し完了タイムスタンプ */
  exportedAt: Record<number, number>
  /** 会計ソフト取り込み後の銀行取引突合チェック（"${serviceId}:${recordId}" -> 突合済み） */
  bankReconciliations: Record<string, boolean>
  /** 銀行取引突合のメタ情報（突合日時・突合時点スナップショット） */
  bankReconciliationMeta: Record<string, BankReconciliationMeta>
  /** エッジケースパターン別の確認メタ情報（patternKey -> 確認日時・スナップショット） */
  edgeCaseChecks: Record<string, EdgeCaseCheckMeta>
}

export type WorkflowStatesByYear = Record<number, YearWorkflowState>

export function initialServiceWorkflowState(previous?: Partial<ServiceWorkflowState> | null): ServiceWorkflowState {
  return {
    recordsUpdatedAt: { ...(previous?.recordsUpdatedAt ?? {}) },
    settingsUpdatedAt: typeof previous?.settingsUpdatedAt === 'number' ? previous.settingsUpdatedAt : 0,
    ledgerCheckedAt: { ...(previous?.ledgerCheckedAt ?? {}) },
    inactiveMonths: { ...(previous?.inactiveMonths ?? {}) },
    inactivePeriods: { ...(previous?.inactivePeriods ?? {}) },
  }
}

function normalizeBankReconciliations(
  raw?: Record<string, boolean> | null,
): Record<string, boolean> {
  const result: Record<string, boolean> = {}
  if (!raw || typeof raw !== 'object') return result
  for (const [key, value] of Object.entries(raw)) {
    if (!value) continue
    result[key] = true
  }
  return result
}

function normalizeBankReconciliationMeta(
  raw?: Record<string, BankReconciliationMeta> | null,
): Record<string, BankReconciliationMeta> {
  const result: Record<string, BankReconciliationMeta> = {}
  if (!raw || typeof raw !== 'object') return result
  for (const [key, value] of Object.entries(raw)) {
    if (!value || typeof value !== 'object' || typeof value.reconciledAt !== 'number') continue
    result[key] = {
      reconciledAt: value.reconciledAt,
      snapshot: typeof value.snapshot === 'string' ? value.snapshot : '',
    }
  }
  return result
}

function normalizeEdgeCaseChecks(
  raw?: Record<string, EdgeCaseCheckMeta> | null,
): Record<string, EdgeCaseCheckMeta> {
  const result: Record<string, EdgeCaseCheckMeta> = {}
  if (!raw || typeof raw !== 'object') return result
  for (const [key, value] of Object.entries(raw)) {
    if (!value || typeof value !== 'object' || typeof value.checkedAt !== 'number') continue
    result[key] = {
      checkedAt: value.checkedAt,
      snapshot: typeof value.snapshot === 'string' ? value.snapshot : '',
    }
  }
  return result
}

export function initialYearWorkflowState(previous?: Partial<YearWorkflowState> | null): YearWorkflowState {
  const services: Partial<Record<ServiceId, ServiceWorkflowState>> = {}
  for (const sid of serviceIds) {
    services[sid] = initialServiceWorkflowState(previous?.services?.[sid])
  }

  return {
    services,
    exportSettingsUpdatedAt:
      typeof previous?.exportSettingsUpdatedAt === 'number' ? previous.exportSettingsUpdatedAt : 0,
    exportedAt: { ...(previous?.exportedAt ?? {}) },
    bankReconciliations: normalizeBankReconciliations(previous?.bankReconciliations),
    bankReconciliationMeta: normalizeBankReconciliationMeta(previous?.bankReconciliationMeta),
    edgeCaseChecks: normalizeEdgeCaseChecks(previous?.edgeCaseChecks),
  }
}

export function getServiceWorkflow(
  state: YearWorkflowState | undefined,
  serviceId: ServiceId = defaultServiceId,
): ServiceWorkflowState | undefined {
  return state?.services[serviceId]
}

export function loadWorkflowStates(): WorkflowStatesByYear {
  const saved = readAppStorageContainer().workflow as Record<string, Partial<YearWorkflowState>> | null | undefined
  if (saved && typeof saved === 'object') {
    const result: WorkflowStatesByYear = {}
    for (const [yearKey, value] of Object.entries(saved)) {
      const year = Number(yearKey)
      if (Number.isInteger(year) && value && typeof value === 'object') {
        result[year] = initialYearWorkflowState(value)
      }
    }
    return result
  }
  return {}
}

export function saveWorkflowStates(states: WorkflowStatesByYear): void {
  writeAppStorageSection('workflow', states)
}

/**
 * 既存のタイムスタンプ群より必ず大きい単調増加タイムスタンプを返す。
 * 同一ミリ秒内の連続更新でもタイムスタンプ比較による鮮度判定が破綻しないようにする。
 */
export function nextWorkflowTimestamp(...previous: (number | null | undefined)[]): number {
  const maxPrev = previous.reduce<number>((max, v) => (typeof v === 'number' && v > max ? v : max), 0)
  return Math.max(Date.now(), maxPrev + 1)
}

function maxServiceUpstreamTimestamp(serviceState: ServiceWorkflowState, month: number): number {
  let max = serviceState.settingsUpdatedAt
  for (let m = 1; m <= month; m++) {
    const updatedAt = serviceState.recordsUpdatedAt[m] ?? 0
    if (updatedAt > max) max = updatedAt
  }
  return max
}

/**
 * 指定サービスの月 m の帳簿確認が有効（最新）かどうかをタイムスタンプ比較で判定する。
 * 当該サービスの settingsUpdatedAt および 1..m 月のすべての recordsUpdatedAt より新しい場合のみ有効。
 */
export function isServiceMonthLedgerCheckValid(
  serviceState: ServiceWorkflowState | undefined,
  month: number,
): boolean {
  if (!serviceState) return false
  const checkedAt = serviceState.ledgerCheckedAt[month] ?? 0
  if (checkedAt <= 0) return false
  return checkedAt > maxServiceUpstreamTimestamp(serviceState, month)
}

export function isMonthLedgerCheckValid(
  state: YearWorkflowState | undefined,
  month: number,
  serviceId: ServiceId = defaultServiceId,
): boolean {
  return isServiceMonthLedgerCheckValid(state?.services[serviceId], month)
}

export interface MonthExportFreshness {
  status: 'none' | 'valid' | 'stale'
  exportedAt: number | null
  upstreamUpdatedAt: number
}

export function getMonthExportFreshness(
  state: YearWorkflowState | undefined,
  month: number,
): MonthExportFreshness {
  if (!state) return { status: 'none', exportedAt: null, upstreamUpdatedAt: 0 }
  const exportedAt = state.exportedAt[month] ?? 0
  let upstream = state.exportSettingsUpdatedAt
  for (const serviceState of Object.values(state.services)) {
    if (!serviceState) continue
    const serviceMax = maxServiceUpstreamTimestamp(serviceState, month)
    if (serviceMax > upstream) upstream = serviceMax
  }
  if (exportedAt <= 0) {
    return { status: 'none', exportedAt: null, upstreamUpdatedAt: upstream }
  }
  return {
    status: exportedAt > upstream ? 'valid' : 'stale',
    exportedAt,
    upstreamUpdatedAt: upstream,
  }
}

/**
 * 月 m の会計ソフト一括書き出しが有効（最新）かどうかをタイムスタンプ比較で判定する。
 * 全サービスの settingsUpdatedAt・1..m 月の recordsUpdatedAt および exportSettingsUpdatedAt より新しい場合のみ有効。
 */
export function isMonthExportValid(state: YearWorkflowState | undefined, month: number): boolean {
  return getMonthExportFreshness(state, month).status === 'valid'
}

export interface BankReconciliationFreshness {
  status: 'none' | 'valid' | 'changed'
  reconciledAt: number | null
}

/**
 * 銀行取引の突合状態と、突合時点からの内容変更有無を判定する。
 * スナップショット未保存（旧データ）は内容変更なし（valid）として扱う。
 */
export function getBankReconciliationFreshness(
  state: YearWorkflowState | undefined,
  bankEventKey: string,
  currentSnapshot?: string,
): BankReconciliationFreshness {
  if (!state?.bankReconciliations[bankEventKey]) {
    return { status: 'none', reconciledAt: null }
  }
  const meta = state.bankReconciliationMeta[bankEventKey]
  const reconciledAt = meta?.reconciledAt ?? null
  if (meta?.snapshot && currentSnapshot !== undefined && meta.snapshot !== currentSnapshot) {
    return { status: 'changed', reconciledAt }
  }
  return { status: 'valid', reconciledAt }
}

export interface EdgeCaseCheckFreshness {
  status: 'none' | 'valid' | 'changed'
  checkedAt: number | null
}

/**
 * エッジケースパターンの確認状態と、確認時点からの内容変更有無を判定する。
 */
export function getEdgeCaseCheckFreshness(
  state: YearWorkflowState | undefined,
  patternKey: string,
  currentSnapshot?: string,
): EdgeCaseCheckFreshness {
  const meta = state?.edgeCaseChecks[patternKey]
  if (!meta) return { status: 'none', checkedAt: null }
  if (meta.snapshot && currentSnapshot !== undefined && meta.snapshot !== currentSnapshot) {
    return { status: 'changed', checkedAt: meta.checkedAt }
  }
  return { status: 'valid', checkedAt: meta.checkedAt }
}
