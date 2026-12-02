import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest'
import { assignReleaseRows, buildTimelineNodes, releaseSides, staggerCards } from '../../client/components/timeline-model.js'

function release(name, milestones = {}, estimatedMilestones) {
  return { id: `proj-${name}`, displayName: `Proj ${name}`, fixVersions: [name], milestones, estimatedMilestones }
}

describe('buildTimelineNodes', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 2, 12))
  })
  afterEach(() => vi.useRealTimers())

  it('keeps one group per release id instead of parsing version names', () => {
    const nodes = buildTimelineNodes([
      release('0.2', { releaseStart: '2026-07-01', ga: '2026-08-31' }),
      release('0.2-M1', { releaseStart: '2026-07-01', ga: '2026-07-31' }),
      release('0.2-M2', { releaseStart: '2026-08-01', ga: '2026-08-31' })
    ])
    expect(new Set(nodes.map(n => n.groupId))).toEqual(new Set(['proj-0.2', 'proj-0.2-M1', 'proj-0.2-M2']))
    expect(nodes.filter(n => n.date === '2026-08-31').map(n => n.groupLabel)).toEqual(['Proj 0.2', 'Proj 0.2-M2'])
    expect(nodes.filter(n => n.date === '2026-07-01')).toHaveLength(2)
  })

  it('merges milestones of one release on the same date', () => {
    const nodes = buildTimelineNodes([release('1.0', { codeFreeze: '2027-01-20', ga: '2027-01-20' })])
    expect(nodes).toHaveLength(1)
    expect(nodes[0]).toMatchObject({ msLabel: 'Code Freeze · Release Date', isGa: true, estimated: false })
  })

  it('keeps milestones of different releases on the same date as separate nodes', () => {
    const nodes = buildTimelineNodes([
      release('0.7', { releaseStart: '2026-12-27', ga: '2027-01-23' }, {
        planFreeze: { date: '2026-12-26', anchor: 'releaseStart', offsetDays: -1 }
      }),
      release('0.6', { releaseStart: '2026-11-29', ga: '2026-12-26' })
    ])
    const overlap = nodes.filter(n => n.date === '2026-12-26')
    expect(overlap.map(n => [n.groupId, n.msLabel, n.estimated])).toEqual([
      ['proj-0.7', 'Plan Freeze (Est.)', true],
      ['proj-0.6', 'Release Date', false]
    ])
    expect(overlap[0].rules).toEqual(['Estimated: Release Start − 1d'])
    expect(overlap.map(n => n.key)).toEqual(['proj-0.7|2026-12-26', 'proj-0.6|2026-12-26'])
  })

  it('handles partial and missing data without inventing nodes', () => {
    const nodes = buildTimelineNodes([
      release('GA-only', { ga: '2027-01-20' }),
      release('Backlog'),
      { id: 'proj-x', milestones: { ga: 'not-a-date' } }
    ])
    expect(nodes.map(n => [n.groupLabel, n.msLabel, n.isPast])).toEqual([['Proj GA-only', 'Release Date', false]])
    expect(buildTimelineNodes([])).toEqual([])
  })

  it('uses a sourced milestone over an estimate and flags past dates', () => {
    const nodes = buildTimelineNodes([
      release('0.6', { ga: '2026-12-26', codeFreeze: '2026-11-30' }, {
        codeFreeze: { date: '2026-12-19', anchor: 'ga', offsetDays: -7 }
      })
    ])
    expect(nodes.map(n => [n.date, n.msLabel, n.isPast])).toEqual([
      ['2026-11-30', 'Code Freeze', true],
      ['2026-12-26', 'Release Date', false]
    ])
  })
})

describe('releaseSides and assignReleaseRows', () => {
  const nodes = buildTimelineNodes([
    release('0.6', { releaseStart: '2026-11-29', ga: '2026-12-26' }),
    release('0.7', { releaseStart: '2026-12-27', ga: '2027-01-23' }),
    release('0.8', { releaseStart: '2027-01-24', ga: '2027-02-20' }),
    release('0.9', { releaseStart: '2027-02-21', ga: '2027-03-20' })
  ])

  it('alternates sides by earliest milestone', () => {
    expect(releaseSides(nodes)).toEqual({ 'proj-0.6': true, 'proj-0.7': false, 'proj-0.8': true, 'proj-0.9': false })
  })

  it('reuses rows for releases that do not overlap and separates those that do', () => {
    const sides = releaseSides(nodes)
    const sequential = assignReleaseRows(nodes, id => sides[id], 14)
    expect(sequential).toEqual({
      rows: { 'proj-0.6': 0, 'proj-0.7': 0, 'proj-0.8': 0, 'proj-0.9': 0 },
      aboveRows: 1,
      belowRows: 1
    })
    const allAbove = assignReleaseRows(nodes, () => true, 14)
    expect(allAbove.rows).toEqual({ 'proj-0.6': 0, 'proj-0.7': 1, 'proj-0.8': 0, 'proj-0.9': 1 })
    expect(allAbove).toMatchObject({ aboveRows: 2, belowRows: 0 })
  })
})

describe('staggerCards', () => {
  const ROOMY = { above: 3, below: 3 }

  function overlaps(cards, placements) {
    const pairs = []
    for (let i = 0; i < cards.length; i++) {
      for (let j = i + 1; j < cards.length; j++) {
        const a = placements[i]
        const b = placements[j]
        if (cards[i].above !== cards[j].above || a.lane !== b.lane) continue
        if (a.left < b.left + cards[j].w && b.left < a.left + cards[i].w) pairs.push([i, j])
      }
    }
    return pairs
  }

  it('keeps cards that fit centred on their anchor in the first lane', () => {
    const cards = [{ x: 100, w: 80, above: true }, { x: 200, w: 80, above: true }, { x: 100, w: 80, above: false }]
    expect(staggerCards(cards, ROOMY, 6, 10)).toEqual([
      { lane: 0, left: 60 }, { lane: 0, left: 160 }, { lane: 0, left: 60 }
    ])
  })

  it('stacks same-day and near-day cards on one side into separate lanes', () => {
    const cards = [{ x: 300, w: 120, above: true }, { x: 300, w: 90, above: true }, { x: 305, w: 100, above: true }]
    const placements = staggerCards(cards, ROOMY, 6, 10)
    expect(placements.map(p => p.lane).sort()).toEqual([0, 1, 2])
    expect(placements.every((p, i) => p.left === cards[i].x - cards[i].w / 2)).toBe(true)
  })

  it('respects the gap between neighbouring cards', () => {
    const cards = [{ x: 100, w: 100, above: true }, { x: 205, w: 100, above: true }]
    expect(staggerCards(cards, ROOMY, 6, 10).map(p => p.lane)).toEqual([0, 1])
    expect(staggerCards(cards, ROOMY, 5, 10).map(p => p.lane)).toEqual([0, 0])
  })

  it('slides a card right within its stem inset once lanes run out', () => {
    const cards = [{ x: 100, w: 100, above: true }, { x: 110, w: 100, above: true }, { x: 200, w: 100, above: true }]
    const placements = staggerCards(cards, { above: 2, below: 2 }, 6, 10)
    expect(placements.map(p => p.lane)).toEqual([0, 1, 0])
    expect(placements[2]).toEqual({ lane: 0, left: 156 })
    expect(overlaps(cards, placements)).toEqual([])

    // Too far to slide without losing the stem: centred in the lane that frees up first.
    const tooFar = staggerCards([cards[0], cards[1], { x: 160, w: 100, above: true }], { above: 2, below: 2 }, 6, 10)
    expect(tooFar[2]).toEqual({ lane: 0, left: 110 })
  })

  it('falls back to the lane that frees up first when sliding cannot help', () => {
    const cards = [{ x: 100, w: 100, above: true }, { x: 101, w: 120, above: true }, { x: 102, w: 100, above: true }]
    expect(staggerCards(cards, { above: 2, below: 2 }, 6, 10)[2]).toEqual({ lane: 1, left: 52 })
  })

  it('treats a side without room as a single lane and keeps sides independent', () => {
    const cards = [{ x: 100, w: 100, above: false }, { x: 100, w: 100, above: false }, { x: 100, w: 100, above: true }]
    expect(staggerCards(cards, { above: 2, below: 0 }, 6, 10).map(p => p.lane)).toEqual([0, 0, 0])
  })
})
