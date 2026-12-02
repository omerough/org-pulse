import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest'
import { assignReleaseRows, buildTimelineNodes, releaseSides } from '../../client/components/timeline-model.js'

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
