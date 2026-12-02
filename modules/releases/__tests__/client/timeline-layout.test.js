import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { buildTimelineNodes, releaseSides } from '../../client/components/timeline-model.js'
import {
  DISTANCE_FONT_PX, TICK_FONT_PX, TICK_WEEK_Y, TIMELINE_HEIGHT, TODAY_LABEL_H, TODAY_LABEL_TOP, layoutTimeline, placeCards,
  truncateText
} from '../../client/components/timeline-layout.js'

const DAY = 86400000
const TODAY = new Date(2026, 11, 2).getTime()
const DEFAULT_RANGE = { min: TODAY - 9 * DAY, max: TODAY + 20 * DAY }

function release(id, milestones, estimatedMilestones) {
  return { id, displayName: id.toUpperCase(), milestones, estimatedMilestones }
}

// Back-to-back four-week releases with an estimated Plan Freeze the day before Release Start.
function cadence(name, planFreeze, releaseStart, ga) {
  return release(`osac-${name}`, { releaseStart, ga }, {
    planFreeze: { date: planFreeze, anchor: 'releaseStart', offsetDays: -1 }
  })
}

const CADENCE = [
  cadence('1.0', '2027-03-20', '2027-03-21', '2027-04-17'),
  cadence('0.9', '2027-02-20', '2027-02-21', '2027-03-20'),
  cadence('0.8', '2027-01-23', '2027-01-24', '2027-02-20'),
  cadence('0.7', '2026-12-26', '2026-12-27', '2027-01-23'),
  cadence('0.6', '2026-11-28', '2026-11-29', '2026-12-26'),
  release('osac-0.5', { releaseStart: '2026-11-01', ga: '2026-11-28' })
]

function layoutFor(releases, options = {}) {
  const nodes = buildTimelineNodes(releases)
  const cardWidths = {}
  for (const n of nodes) cardWidths[n.key] = options.cardWidth || Math.max(n.groupLabel.length, n.msLabel.length, n.dateLabel.length) * 7 + 8
  return layoutTimeline(nodes, {
    range: options.range || DEFAULT_RANGE,
    width: options.width || 1200,
    height: TIMELINE_HEIGHT,
    todayTs: TODAY,
    sides: options.sides || releaseSides(nodes),
    cardWidths,
    measure: text => text.length * 6,
    showDistances: options.showDistances !== false
  })
}

const intersects = (a, b) => a.left < b.left + b.w && b.left < a.left + a.w && a.top < b.top + b.h && b.top < a.top + a.h

function expectReadable(layout) {
  const { cards } = layout
  expect(cards.length).toBeGreaterThan(0)
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) expect(intersects(cards[i], cards[j]), `${cards[i].key} / ${cards[j].key}`).toBe(false)
  }
  for (const card of cards) {
    expect(card.x).toBeGreaterThan(card.left)
    expect(card.x).toBeLessThan(card.left + card.w)
    expect(card.left).toBeGreaterThanOrEqual(0)
    expect(card.left + card.w).toBeLessThanOrEqual(layout.width)
    expect(card.top).toBeGreaterThanOrEqual(layout.top)
    expect(card.top + card.h).toBeLessThanOrEqual(layout.bottom)
    expect(card.stemTo).toBe(card.above ? card.top + card.h : card.top)
  }
  const labelBandBelow = layout.axisY + Math.max(TODAY_LABEL_TOP + TODAY_LABEL_H, TICK_WEEK_Y + TICK_FONT_PX)
  for (const seg of layout.distances) {
    if (seg.y > layout.axisY) expect(seg.y - DISTANCE_FONT_PX / 2).toBeGreaterThan(labelBandBelow)
    for (const card of cards) {
      const crossesY = seg.y >= card.top - 6 && seg.y <= card.top + card.h + 6
      expect(crossesY && seg.left < card.left + card.w && card.left < seg.right).toBe(false)
    }
  }
  // Every visible milestone is a card or sits in exactly one card's stack.
  for (const dot of layout.dots) {
    const card = cards.find(c => c.key === dot.cardKey)
    expect(card.key === dot.key || card.stack.includes(dot.node)).toBe(true)
  }
  expect(cards.length + cards.reduce((sum, c) => sum + c.stack.length, 0)).toBe(layout.dots.length)
}

describe('layoutTimeline', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 2, 12))
  })
  afterEach(() => vi.useRealTimers())

  it('keeps cards apart, on their dates and inside the plot at any zoom and width', () => {
    expectReadable(layoutFor(CADENCE))
    const wide = { min: TODAY - 30 * DAY, max: TODAY + 150 * DAY }
    for (const width of [1200, 900, 700]) expectReadable(layoutFor(CADENCE, { range: wide, width }))
  })

  it('caps cards wider than the plot at its width', () => {
    const layout = layoutFor(CADENCE, { width: 280, cardWidth: 360, range: { min: TODAY - 9 * DAY, max: TODAY + 3 * DAY } })
    expect(layout.cards.length).toBeGreaterThan(0)
    for (const card of layout.cards) {
      expect(card.w).toBe(280)
      expect(card.left).toBe(0)
    }
  })

  it('keeps release ids that match inherited object keys apart', () => {
    for (const id of ['constructor', '__proto__', 'toString']) {
      const releases = [
        release(id, { releaseStart: '2026-12-05', ga: '2026-12-20' }),
        release('other', { releaseStart: '2026-12-06', ga: '2026-12-21' })
      ]
      const sides = releaseSides(buildTimelineNodes(releases))
      expect(sides[id]).toBe(true)
      expect(sides.other).toBe(false)
      const layout = layoutFor(releases)
      expect(layout.dots).toHaveLength(4)
      expect(layout.distances.length).toBeGreaterThan(0)
    }
  })

  it('stacks same-day milestones that exceed the lanes instead of covering them', () => {
    const sameDay = Array.from({ length: 6 }, (_, i) => release(`r${i}`, { ga: '2026-12-10' }))
    const alternating = layoutFor(sameDay)
    expectReadable(alternating)
    expect(alternating.cards.filter(c => c.stack.length)).toHaveLength(2)

    // With every release above, the axis drops to make room for more lanes.
    const allAbove = layoutFor(sameDay, { sides: {} })
    expectReadable(allAbove)
    expect(allAbove.axisY).toBeGreaterThan(alternating.axisY)
    expect(allAbove.cards.length).toBeGreaterThan(alternating.cards.filter(c => c.above).length)
  })

  it('lays out a milestone on the last visible day like any other', () => {
    const layout = layoutFor([release('edge', { ga: '2026-12-22' })])
    expect(layout.dots).toHaveLength(1)
    expect(layout.cards).toHaveLength(1)
    expectReadable(layout)
  })

  it('keeps distance lines in their band, one row per release, and drops those without a row', () => {
    const crowded = Array.from({ length: 6 }, (_, i) =>
      release(`r${i}`, { releaseStart: `2026-12-0${i + 3}`, ga: `2026-12-${20 + i}` }))
    const layout = layoutFor(crowded, { sides: {} })
    expectReadable(layout)
    const rows = new Set(layout.distances.map(seg => seg.y))
    expect(rows.size).toBe(2)
    for (const y of rows) expect(layout.axisY - y).toBeLessThan(68)
    expect(new Set(layout.distances.map(seg => seg.key.split('|')[0])).size).toBeLessThan(crowded.length)
    expect(layoutFor(crowded, { showDistances: false }).distances).toEqual([])
  })

  it('keeps distance lines below the axis clear of the tick and today labels', () => {
    const layout = layoutFor([
      release('a', { releaseStart: '2026-11-28', ga: '2026-12-08' }),
      release('b', { releaseStart: '2026-11-30', ga: '2026-12-12' })
    ])
    expect(layout.todayX).not.toBe(null)
    expect(layout.distances.some(seg => seg.y > layout.axisY)).toBe(true)
    expectReadable(layout)
  })

  it('places the axis from the data only, so panning and zooming do not move it', () => {
    const near = layoutFor(CADENCE)
    const later = layoutFor(CADENCE, { range: { min: TODAY + 100 * DAY, max: TODAY + 120 * DAY } })
    expect(later.axisY).toBe(near.axisY)
  })

  it('names the release on a distance only where another release shares the span', () => {
    const layout = layoutFor([
      release('a', { releaseStart: '2026-12-04', ga: '2026-12-20' }),
      release('b', { releaseStart: '2026-12-06', ga: '2026-12-18' })
    ], { sides: {} })
    expect(layout.distances.some(seg => seg.label && seg.label.includes('(A)'))).toBe(true)
    const alone = layoutFor([release('a', { releaseStart: '2026-12-04', ga: '2026-12-20' })])
    expect(alone.distances.map(seg => seg.label)).toEqual(['2d', '16d'])
  })

  it('emits one tick per real day, skipping days that roll into the next month', () => {
    const feb = { min: new Date(2027, 1, 1).getTime(), max: new Date(2027, 1, 28).getTime() }
    const layout = layoutFor([release('x', { ga: '2027-06-01' })], { range: feb })
    expect(layout.ticks.map(t => t.week)).toEqual(['Week 1', 'Week 2', 'Week 3', 'Week 4'])
    expect(layout.todayX).toBe(null)
  })

  it('keeps tick labels apart on wide ranges and shows every later year', () => {
    const years = { min: new Date(2026, 11, 1).getTime(), max: new Date(2029, 5, 1).getTime() }
    const layout = layoutFor([release('x', { ga: '2030-01-01' })], { range: years, width: 500 })
    const halfW = tick => (tick.label.length * 6) / 2
    for (let i = 1; i < layout.ticks.length; i++) {
      expect(layout.ticks[i].x - halfW(layout.ticks[i])).toBeGreaterThan(layout.ticks[i - 1].x + halfW(layout.ticks[i - 1]))
    }
    const labelled = layout.ticks.filter(t => / \d{4}$/.test(t.label)).map(t => t.label.slice(-4))
    expect(labelled).toEqual(['2027', '2028', '2029'])
  })

  it('moves the year to the next drawn tick when January is skipped', () => {
    const range = { min: new Date(2026, 10, 1).getTime(), max: new Date(2027, 2, 31).getTime() }
    const layout = layoutFor([release('jan', { ga: '2027-01-01' })], { range })
    // Dec gives way to today (Dec 2) and Jan to the milestone on Jan 1.
    expect(layout.ticks.map(t => t.label)).toEqual(['Nov', 'Feb 2027', 'Mar'])
  })
})

describe('truncateText', () => {
  const measure = text => text.length * 10

  it('leaves text that fits unchanged', () => {
    expect(truncateText('abcde', 50, 13, false, measure)).toBe('abcde')
  })

  it('cuts the longest prefix that fits with an ellipsis', () => {
    expect(truncateText('abcdefghij', 55, 13, false, measure)).toBe('abcd\u2026')
    expect(truncateText('abcdefghij', 5, 13, false, measure)).toBe('\u2026')
  })
})

describe('placeCards', () => {
  const ROOMY = { above: 3, below: 3 }

  it('keeps cards that fit centred on their anchor in the first lane, per side', () => {
    const cards = [{ x: 100, w: 80, above: true }, { x: 200, w: 80, above: true }, { x: 100, w: 80, above: false }]
    expect(placeCards(cards, ROOMY, 1000)).toEqual([
      { lane: 0, left: 60 }, { lane: 0, left: 160 }, { lane: 0, left: 60 }
    ])
  })

  it('stacks near-day cards into lanes, then slides right within the stem inset', () => {
    const cards = [{ x: 100, w: 100, above: true }, { x: 110, w: 100, above: true }, { x: 200, w: 100, above: true }]
    expect(placeCards(cards, { above: 2, below: 2 }, 1000)).toEqual([
      { lane: 0, left: 50 }, { lane: 1, left: 60 }, { lane: 0, left: 156 }
    ])
  })

  it('hands a card that fits nowhere to the blocking card with the nearest anchor', () => {
    const cards = [{ x: 100, w: 100, above: true }, { x: 110, w: 100, above: true }, { x: 160, w: 100, above: true }]
    expect(placeCards(cards, { above: 2, below: 2 }, 1000)[2]).toEqual({ host: 1 })
  })

  it('keeps cards inside the drawing width', () => {
    const placements = placeCards([{ x: 10, w: 100, above: true }, { x: 990, w: 100, above: true }], ROOMY, 1000)
    expect(placements).toEqual([{ lane: 0, left: 0 }, { lane: 0, left: 900 }])
  })
})
