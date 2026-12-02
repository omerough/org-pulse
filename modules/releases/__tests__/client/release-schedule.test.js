import { describe, it, expect, vi, afterEach, beforeAll, afterAll } from 'vitest'
import {
  chronologicalMilestones,
  compareReleasesNewestFirst,
  daysFromNow,
  isReleaseCandidate,
  milestoneProgress,
  releaseJiraUrl,
  releaseStatus,
  resolveMilestone,
  resolveMilestones
} from '../../client/utils/releaseSchedule.js'

const release = (name, ga) => ({ id: `p-${name}`, fixVersions: [name], milestones: ga ? { ga } : {} })
const sortedNames = releases => releases.slice().sort(compareReleasesNewestFirst).map(r => r.fixVersions[0])
const order = names => sortedNames(names.map(name => release(name)))

describe('isReleaseCandidate', () => {
  it.each(['0.10.0-rc1', '0.10.0-RC2', '1.2.rc3', '2.0 rc', '0.4-rc'])('detects %s', name => {
    expect(isReleaseCandidate(release(name))).toBe(true)
  })

  it.each(['0.10.0', '0.4.z', 'Backlog', 'src-1', '0.4-ga'])('does not flag %s', name => {
    expect(isReleaseCandidate(release(name))).toBe(false)
  })
})

describe('compareReleasesNewestFirst', () => {
  it('compares version segments numerically', () => {
    expect(order(['0.9', '0.10', '0.2'])).toEqual(['0.10', '0.9', '0.2'])
  })

  it('places z releases above their base and the .z placeholder above numbered z releases', () => {
    expect(order(['4.21.0', '4.21.z', '4.21.2', '4.20.5'])).toEqual(['4.21.z', '4.21.2', '4.21.0', '4.20.5'])
  })

  it('treats a missing segment as zero', () => {
    expect(order(['0.4', '0.4.1'])).toEqual(['0.4.1', '0.4'])
  })

  it('sorts a pre-release suffix below the plain version', () => {
    expect(order(['0.4-beta', '0.4', '0.3'])).toEqual(['0.4', '0.4-beta', '0.3'])
  })

  it('keeps undated future versions above older dated ones', () => {
    const list = [release('0.3', '2026-03-01'), release('0.5'), release('0.4', '2026-06-01')]
    expect(sortedNames(list)).toEqual(['0.5', '0.4', '0.3'])
  })

  it('puts names without a version number last, dated before undated', () => {
    const list = [release('Backlog'), release('GA', '2026-05-01'), release('0.1'), release('Early')]
    expect(sortedNames(list)).toEqual(['0.1', 'GA', 'Backlog', 'Early'])
  })

  it('orders equal versions by GA date, newest first', () => {
    const list = [release('0.4', '2026-01-01'), release('0.4', '2026-02-01')]
    expect(list.sort(compareReleasesNewestFirst).map(r => r.milestones.ga)).toEqual(['2026-02-01', '2026-01-01'])
  })

  it('falls back to the display name when no fix version is published', () => {
    const list = [{ id: 'a', displayName: 'RHOAI 2.14' }, { id: 'b', displayName: 'RHOAI 2.15' }]
    expect(list.sort(compareReleasesNewestFirst).map(r => r.id)).toEqual(['b', 'a'])
  })
})

describe('releaseStatus', () => {
  it('treats the Jira released flag as confirmed, even when a lifecycle is published', () => {
    expect(releaseStatus({ sourceFields: { released: true }, lifecycle: 'upcoming' }))
      .toEqual({ key: 'released', confirmed: true })
  })

  it('treats a published lifecycle as inferred', () => {
    expect(releaseStatus({ sourceFields: { released: false }, lifecycle: 'released' }))
      .toEqual({ key: 'released', confirmed: false })
  })

  it('reports an explicit unreleased flag when no lifecycle is derived', () => {
    expect(releaseStatus({ sourceFields: { released: false }, lifecycle: null }))
      .toEqual({ key: 'unreleased', confirmed: true })
  })

  it('has no status for entries without lifecycle or Jira flag', () => {
    expect(releaseStatus({ milestones: { ga: '2026-01-01' } })).toBeNull()
    expect(releaseStatus({ sourceFields: { released: null } })).toBeNull()
  })
})

describe('releaseJiraUrl', () => {
  it('returns the published https Jira version link', () => {
    const jiraUrl = 'https://redhat.atlassian.net/projects/EDM/versions/68316'
    expect(releaseJiraUrl({ jiraUrl })).toBe(jiraUrl)
  })

  it('rejects missing, malformed and non-https links', () => {
    expect(releaseJiraUrl({})).toBeNull()
    expect(releaseJiraUrl({ jiraUrl: null })).toBeNull()
    expect(releaseJiraUrl({ jiraUrl: 'not a url' })).toBeNull()
    expect(releaseJiraUrl({ jiraUrl: 'javascript:alert(1)' })).toBeNull()
    expect(releaseJiraUrl({ jiraUrl: 'http://redhat.atlassian.net/projects/EDM/versions/1' })).toBeNull()
  })
})

describe('resolveMilestone', () => {
  const codeFreezeEstimate = { date: '2026-12-19', basis: 'ga-7d', anchor: 'ga', offsetDays: -7 }

  it('uses the estimate only when no sourced value exists', () => {
    const estimated = { milestones: { ga: '2026-12-26' }, estimatedMilestones: { codeFreeze: codeFreezeEstimate } }
    expect(resolveMilestone(estimated, 'codeFreeze')).toEqual({
      key: 'codeFreeze', label: 'Code Freeze', date: '2026-12-19', basis: 'estimated', rule: 'Estimated: GA − 7d'
    })
    const sourced = { ...estimated, milestones: { ga: '2026-12-26', codeFreeze: '2026-12-15' } }
    expect(resolveMilestone(sourced, 'codeFreeze')).toEqual({
      key: 'codeFreeze', label: 'Code Freeze', date: '2026-12-15', basis: 'sourced'
    })
  })

  it('falls back to the estimate when the sourced value is not a real date', () => {
    const release = { milestones: { codeFreeze: '2026-02-30' }, estimatedMilestones: { codeFreeze: codeFreezeEstimate } }
    expect(resolveMilestone(release, 'codeFreeze').basis).toBe('estimated')
  })

  it('maps legacy planningFreeze to Release Start only', () => {
    const release = { milestones: { planningFreeze: '2026-11-29' } }
    expect(resolveMilestone(release, 'releaseStart')).toMatchObject({ date: '2026-11-29', basis: 'sourced' })
    expect(resolveMilestone(release, 'planFreeze')).toBe(null)
    expect(resolveMilestone({ milestones: { releaseStart: '2026-11-30', planningFreeze: '2026-11-29' } }, 'releaseStart').date)
      .toBe('2026-11-30')
  })

  it('has no sourced Plan Freeze and no estimated Release Start or Release Date', () => {
    const release = {
      milestones: { planFreeze: '2026-11-01' },
      estimatedMilestones: {
        planFreeze: { date: '2026-11-28', anchor: 'releaseStart', offsetDays: -1 },
        releaseStart: { date: '2026-11-29' },
        ga: { date: '2026-12-26' }
      }
    }
    expect(resolveMilestone(release, 'planFreeze')).toMatchObject({ date: '2026-11-28', basis: 'estimated' })
    expect(resolveMilestone(release, 'releaseStart')).toBe(null)
    expect(resolveMilestone(release, 'ga')).toBe(null)
  })

  it('ignores invalid dates, unknown keys and missing data', () => {
    for (const date of [null, '', 'soon', '2026-13-01', '2026-1-5', 20261219]) {
      expect(resolveMilestone({ estimatedMilestones: { codeFreeze: { date } } }, 'codeFreeze')).toBe(null)
    }
    expect(resolveMilestone({ milestones: { ga: '2026-12-26T00:00:00Z' } }, 'ga').date).toBe('2026-12-26')
    expect(resolveMilestone({}, 'ga')).toBe(null)
    expect(resolveMilestone({ milestones: { ga: '2026-12-26' } }, 'beta')).toBe(null)
  })

  it.each([
    [{ anchor: 'releaseStart', offsetDays: -1 }, 'Estimated: Release Start − 1d'],
    [{ anchor: 'ga', offsetDays: 3 }, 'Estimated: GA + 3d'],
    [{ anchor: 'ga', offsetDays: 0 }, 'Estimated: GA'],
    [{ anchor: 'other', offsetDays: -2, basis: 'other-2d' }, 'Estimated: other-2d'],
    [{}, 'Estimated']
  ])('describes the rule %o', (rule, text) => {
    const release = { estimatedMilestones: { featureFreeze: { date: '2026-12-01', ...rule } } }
    expect(resolveMilestone(release, 'featureFreeze').rule).toBe(text)
  })
})

describe('resolveMilestones and chronologicalMilestones', () => {
  const release = {
    milestones: { ga: '2026-12-26', releaseStart: '2026-11-29' },
    estimatedMilestones: {
      planFreeze: { date: '2026-11-28', anchor: 'releaseStart', offsetDays: -1 },
      codeFreeze: { date: '2026-12-26', anchor: 'ga', offsetDays: 0 }
    }
  }

  it('lists milestones in definition order', () => {
    expect(resolveMilestones(release).map(m => m.key)).toEqual(['planFreeze', 'releaseStart', 'codeFreeze', 'ga'])
    expect(resolveMilestones({})).toEqual([])
  })

  it('orders by date, keeping definition order for same-day milestones', () => {
    expect(chronologicalMilestones(release).map(m => m.key)).toEqual(['planFreeze', 'releaseStart', 'codeFreeze', 'ga'])
  })
})

describe('milestoneProgress', () => {
  afterEach(() => vi.useRealTimers())

  it('measures elapsed time between milestones', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 2, 12))
    expect(milestoneProgress('2026-12-19', '2026-11-29')).toBe(15)
    expect(milestoneProgress('2026-12-19', '2026-12-10')).toBe(0)
    expect(milestoneProgress('2026-12-01', '2026-11-01')).toBe(100)
    expect(milestoneProgress('2026-12-19', null)).toBe(null)
    expect(milestoneProgress('2026-12-19', '2026-12-19')).toBe(100)
    expect(milestoneProgress(null, '2026-11-29')).toBe(null)
  })
})

describe('daysFromNow across daylight-saving changes', () => {
  const originalTz = process.env.TZ
  beforeAll(() => { process.env.TZ = 'America/New_York' })
  afterAll(() => {
    if (originalTz === undefined) delete process.env.TZ
    else process.env.TZ = originalTz
  })
  afterEach(() => vi.useRealTimers())

  const daysOn = (today, date) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(today)
    return daysFromNow(date)
  }

  it('counts calendar days over the fall-back transition (25-hour day)', () => {
    expect(daysOn(new Date(2026, 9, 30, 12), '2026-11-06')).toBe(7)
    expect(daysOn(new Date(2026, 9, 30, 23, 30), '2026-11-02')).toBe(3)
  })

  it('counts calendar days over the spring-forward transition (23-hour day)', () => {
    expect(daysOn(new Date(2026, 2, 10, 12), '2026-03-06')).toBe(-4)
    expect(daysOn(new Date(2026, 2, 7, 12), '2026-03-14')).toBe(7)
  })

  it('returns 0 for today at any time of day and null for invalid dates', () => {
    expect(daysOn(new Date(2026, 10, 1, 0, 30), '2026-11-01')).toBe(0)
    expect(daysOn(new Date(2026, 10, 1, 23, 59), '2026-11-01')).toBe(0)
    expect(daysFromNow('not-a-date')).toBeNull()
    expect(daysFromNow(null)).toBeNull()
  })
})
