import type { DmcPaymentStatement } from '../../domain/dmc/index.ts'
import type { RocketNowStatement } from '../../domain/rocketnow/index.ts'
import type { UberWeeklyStatement } from '../../domain/uberPdf/index.ts'
import type { ServiceId } from '../services.ts'
import type { ServiceWorkflowState } from '../storage/workflowStorage.ts'
import {
  analyzeDmcMonthsWorkflow,
  markDmcMissingPeriodsInactive,
  summarizeDmcHomeStat,
} from './demaekan.ts'
import {
  analyzeRocketNowMonthsWorkflow,
  markRocketNowMissingPeriodsInactive,
  summarizeRocketNowHomeStat,
} from './rocketnow.ts'
import {
  analyzeUberMonthsWorkflow,
  markUberMissingPeriodsInactive,
  summarizeUberHomeStat,
} from './uber.ts'
import type { MonthWorkflowStatus, ServiceDataState } from './types.ts'

export * from './types.ts'
export * from './uber.ts'
export * from './demaekan.ts'
export * from './rocketnow.ts'

export interface AnalyzeServiceMonthsInput {
  dmcStatements?: readonly DmcPaymentStatement[]
  uberStatements?: readonly UberWeeklyStatement[]
  rocketNowStatements?: readonly RocketNowStatement[]
}

export function analyzeServiceMonthsWorkflow(
  year: number,
  serviceId: ServiceId | undefined,
  input: AnalyzeServiceMonthsInput,
  serviceWorkflow: ServiceWorkflowState | undefined,
): MonthWorkflowStatus[] {
  if (serviceId === 'rocketnow') {
    return analyzeRocketNowMonthsWorkflow(year, input.rocketNowStatements, serviceWorkflow)
  }
  const isDmc = serviceId === 'demaekan' || (serviceId === undefined && input.dmcStatements !== undefined)
  if (isDmc) {
    return analyzeDmcMonthsWorkflow(year, input.dmcStatements, serviceWorkflow)
  }
  return analyzeUberMonthsWorkflow(year, input.uberStatements, serviceWorkflow)
}

export function markServiceMissingPeriodsInactive(
  year: number,
  serviceId: ServiceId,
  serviceData: ServiceDataState | undefined,
  swf: ServiceWorkflowState,
): void {
  if (serviceId === 'demaekan') {
    markDmcMissingPeriodsInactive(year, serviceData, swf)
    return
  }
  if (serviceId === 'rocketnow') {
    markRocketNowMissingPeriodsInactive(year, serviceData, swf)
    return
  }
  markUberMissingPeriodsInactive(year, serviceData, swf)
}

export function summarizeServiceHomeStat(
  year: number,
  serviceId: ServiceId,
  serviceData: ServiceDataState | undefined,
): { label: string; valueText: string; sales: bigint } {
  if (serviceId === 'demaekan') {
    return summarizeDmcHomeStat(serviceData)
  }
  if (serviceId === 'rocketnow') {
    return summarizeRocketNowHomeStat(serviceData)
  }
  return summarizeUberHomeStat(year, serviceData)
}
