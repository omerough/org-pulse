import { describe, expect, it } from 'vitest'
import {
  DAY_MS as DAY,
  clampRange,
  computeDefaultRange,
  computeFocusRange,
  computeFullRange,
  computePanRange,
  computeWheelRange
} from '../../client/components/timeline-range.js'

const today = new Date(2026, 8, 21).getTime()
const full = { min: 0, max: 400 * DAY }
const LIMITS = { minSpan: 2 * DAY, maxSpan: 180 * DAY }
const span = range => range.max - range.min

describe('clampRange', () => {
  it('shifts a window back inside the bounds without changing its span', () => {
    expect(clampRange({ min: -5 * DAY, max: 25 * DAY }, full)).toEqual({ min: 0, max: 30 * DAY })
    expect(clampRange({ min: 390 * DAY, max: 420 * DAY }, full)).toEqual({ min: 370 * DAY, max: 400 * DAY })
    expect(clampRange({ min: 10 * DAY, max: 40 * DAY }, full)).toEqual({ min: 10 * DAY, max: 40 * DAY })
  })

  it('shrinks only a window wider than the bounds', () => {
    expect(clampRange({ min: -100 * DAY, max: 500 * DAY }, full)).toEqual(full)
  })
})

describe('computeWheelRange', () => {
  it('keeps the full maximum window when zooming out next to an edge', () => {
    // Pivots on the far side push the grown window past the edge, so it must shift rather than shrink.
    const nearLeft = computeWheelRange({ min: DAY, max: 171 * DAY }, full, 171 * DAY, false, LIMITS)
    expect(span(nearLeft)).toBe(180 * DAY)
    expect(nearLeft.min).toBe(0)
    const nearRight = computeWheelRange({ min: 229 * DAY, max: 399 * DAY }, full, 229 * DAY, false, LIMITS)
    expect(span(nearRight)).toBe(180 * DAY)
    expect(nearRight.max).toBe(400 * DAY)
  })

  it('zooms around the pivot', () => {
    const current = { min: 100 * DAY, max: 120 * DAY }
    const zoomed = computeWheelRange(current, full, 110 * DAY, true, LIMITS)
    expect(span(zoomed)).toBeCloseTo(20 * DAY * 0.87, 3)
    expect((zoomed.min + zoomed.max) / 2).toBeCloseTo(110 * DAY, 3)
  })

  it('returns the current window unchanged at either zoom limit', () => {
    const widest = { min: 100 * DAY, max: 280 * DAY }
    expect(computeWheelRange(widest, full, 150 * DAY, false, LIMITS)).toEqual(widest)
    const narrowest = { min: 100 * DAY, max: 102 * DAY }
    expect(computeWheelRange(narrowest, full, 101 * DAY, true, LIMITS)).toEqual(narrowest)
  })

  it('never narrows a window wider than the maximum when zooming out', () => {
    const fitted = { min: 50 * DAY, max: 300 * DAY }
    expect(computeWheelRange(fitted, full, 100 * DAY, false, LIMITS)).toEqual(fitted)
    expect(span(computeWheelRange(fitted, full, 100 * DAY, true, LIMITS))).toBeLessThan(span(fitted))
  })
})

describe('computePanRange', () => {
  it('moves with the pointer and stops at both edges with the same span', () => {
    const start = { min: 100 * DAY, max: 110 * DAY }
    expect(computePanRange(start, 0, 100, full)).toEqual(start)
    expect(computePanRange(start, 3000, 100, full)).toEqual({ min: 0, max: 10 * DAY })
    expect(computePanRange(start, -3000, 100, full)).toEqual({ min: 390 * DAY, max: 400 * DAY })
  })
})

describe('full, default and focus ranges', () => {
  it('spans every node, today and the history, with padding', () => {
    const nodes = [{ ts: today - 60 * DAY }, { ts: today + 40 * DAY }]
    const range = computeFullRange(nodes, today, 30)
    expect(range.min).toBeLessThan(today - 60 * DAY)
    expect(range.max).toBeGreaterThan(today + 40 * DAY)
    expect(computeFullRange([], today, 30)).toEqual({ min: today - 30 * DAY, max: today + 7 * DAY })
  })

  it('opens on a window around today, kept inside the full range', () => {
    const wide = { min: today - 100 * DAY, max: today + 100 * DAY }
    expect(computeDefaultRange(wide, today, 29, 9)).toEqual({ min: today - 9 * DAY, max: today + 20 * DAY })
    const endsSoon = { min: today - 100 * DAY, max: today + 5 * DAY }
    expect(computeDefaultRange(endsSoon, today, 29, 9)).toEqual({ min: today - 24 * DAY, max: today + 5 * DAY })
  })

  it('fits focused milestones and today with padding, beyond the manual zoom limit', () => {
    const wide = { min: today - 400 * DAY, max: today + 400 * DAY }
    const pads = { left: 7, right: 3 }
    expect(computeFocusRange([], today, wide, pads)).toBe(null)
    expect(computeFocusRange([today + 10 * DAY, today + 5 * DAY], today, wide, pads))
      .toEqual({ min: today - 7 * DAY, max: today + 13 * DAY })
    expect(span(computeFocusRange([today + 300 * DAY], today, wide, pads))).toBe(310 * DAY)
  })
})
