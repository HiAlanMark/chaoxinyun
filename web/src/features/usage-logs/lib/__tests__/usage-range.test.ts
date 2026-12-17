import { describe, expect, it } from 'vitest'

import { rangeFor, selectedRange } from '../usage-range'

describe('Usage shortcuts', () => {
  const at = new Date(2026, 0, 2, 10, 12, 8)
  it('stops at now and includes the selected calendar days', () => {
    const seven = rangeFor('week', at)
    expect(seven).toEqual({ startTime: new Date(2025, 11, 27), endTime: at })
    expect(selectedRange(seven, at)).toBe('week')
    expect(
      selectedRange({ ...seven, startTime: new Date(2025, 11, 27, 7) }, at)
    ).toBeUndefined()
  })
  it('keeps yesterday disjoint from today and tags custom times honestly', () => {
    const yesterday = rangeFor('yesterday', at)
    expect(yesterday.startTime).toEqual(new Date(2026, 0, 1))
    expect(yesterday.endTime.getTime() + 1).toBe(
      rangeFor('today', at).startTime.getTime()
    )
    expect(selectedRange(yesterday, at)).toBe('yesterday')
    expect(
      selectedRange(
        { startTime: yesterday.startTime, endTime: new Date(2026, 0, 1, 8) },
        at
      )
    ).toBeUndefined()
  })
})
