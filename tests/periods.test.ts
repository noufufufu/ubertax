import { describe, expect, it } from 'vitest'
import {
  calendarMonths,
  formatPeriodRange,
  formatTokyoDate,
  periods,
  readPeriodSelection,
  readViewingMonth,
  viewingPeriodLabel,
} from '../src/util/periods.ts'

describe('periods', () => {
  it('reads viewing month strictly within 1..12', () => {
    expect(calendarMonths).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(periods).toHaveLength(12)
    expect(readViewingMonth('1')).toBe(1)
    expect(readViewingMonth('12')).toBe(12)
    expect(readViewingMonth('0')).toBeNull()
    expect(readViewingMonth('13')).toBeNull()
    expect(readViewingMonth('abc')).toBeNull()
    expect(readViewingMonth(undefined)).toBeNull()
  })

  it('formats viewing period label', () => {
    expect(viewingPeriodLabel(null)).toBe('年間表示')
    expect(viewingPeriodLabel(1)).toBe('1月')
    expect(viewingPeriodLabel(12)).toBe('12月')
  })

  it('formats dates in Asia/Tokyo timezone', () => {
    // 2026-01-01 00:30 JST = 2025-12-31 15:30 UTC
    expect(formatTokyoDate(new Date('2025-12-31T15:30:00Z'))).toBe('2026-01-01')
    // 2025-12-31 23:30 JST = 2025-12-31 14:30 UTC
    expect(formatTokyoDate(new Date('2025-12-31T14:30:00Z'))).toBe('2025-12-31')
  })

  it('reads and formats period selections', () => {
    expect(readPeriodSelection('1,2,2,12')).toEqual([1, 2, 12])
    expect(readPeriodSelection('0,1')).toEqual([])
    expect(readPeriodSelection('13')).toEqual([])
    expect(readPeriodSelection(undefined)).toEqual([])

    expect(formatPeriodRange([])).toBe('未選択')
    expect(formatPeriodRange([3])).toBe('3月')
    expect(formatPeriodRange([1, 3, 5])).toBe('1月〜5月')
    expect(formatPeriodRange([1, 12])).toBe('1月〜12月')
  })
})
