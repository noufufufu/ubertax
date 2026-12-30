import { readViewingMonth, type CalendarMonth } from '../../util/periods.ts'
import { readAppStorageContainer, writeAppStorageSection } from './appStorage.ts'

export function loadLastViewingMonth(): CalendarMonth | null {
  const saved = readAppStorageContainer().ui?.lastViewingMonth
  if (saved === null) return null
  if (saved !== undefined) {
    const parsed = readViewingMonth(String(saved))
    if (parsed !== null) return parsed
  }
  return null
}

export function saveLastViewingMonth(month: CalendarMonth | null): void {
  const currentUi = readAppStorageContainer().ui ?? {}
  writeAppStorageSection('ui', { ...currentUi, lastViewingMonth: month })
}
