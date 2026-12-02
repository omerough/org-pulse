import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import { nextTick } from 'vue'

vi.mock('@shared/client/services/api.js', () => ({
  apiRequest: vi.fn()
}))

// The timeline has its own tests.
vi.mock('../../client/components/ReleaseTimeline.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      name: 'ReleaseTimeline',
      props: ['releases', 'focusReleaseIds'],
      emits: ['select-release'],
      render: () => h('div', { 'data-testid': 'timeline-stub' })
    }
  }
})

import { apiRequest } from '@shared/client/services/api.js'
import { setDefaultProjectId } from '@shared/client/composables/useProjectId.js'
import ScheduleView from '../../client/views/ScheduleView.vue'

// Mounted views watch the shared project id; leaked ones would refetch on every switch.
enableAutoUnmount(afterEach)

function makeRelease(id, opts = {}) {
  return {
    id,
    displayName: opts.displayName || id.toUpperCase(),
    state: opts.state || 'active',
    productPagesShortname: opts.shortname || 'rhoai',
    milestones: {
      ga: opts.ga || null,
      codeFreeze: opts.codeFreeze || null,
      releaseStart: opts.releaseStart || null,
      planningFreeze: opts.planningFreeze || null
    }
  }
}

describe('ScheduleView', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders loading state initially', () => {
    apiRequest.mockReturnValue(new Promise(() => {}))
    const wrapper = mount(ScheduleView)
    expect(wrapper.text()).toContain('Loading schedule...')
  })

  it('renders empty state when no releases', async () => {
    apiRequest.mockResolvedValue({ releases: [] })
    const wrapper = mount(ScheduleView)
    await flushPromises()
    expect(wrapper.text()).toContain('No releases found')
  })

  it('shows an explicit error, not the empty state, when the publication is unavailable', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    apiRequest.mockRejectedValue(new Error('Project registry is unavailable'))
    const wrapper = mount(ScheduleView)
    await flushPromises()
    expect(wrapper.text()).toContain('Failed to load schedule')
    expect(wrapper.text()).toContain('Project registry is unavailable')
    expect(wrapper.text()).not.toContain('No releases found')
    consoleError.mockRestore()
  })

  it('renders releases table with milestone data (releaseStart contract)', async () => {
    apiRequest.mockResolvedValue({
      releases: [
        makeRelease('rhoai-3.5', {
          ga: '2026-09-15',
          codeFreeze: '2026-08-20',
          releaseStart: '2026-07-10'
        })
      ]
    })
    const wrapper = mount(ScheduleView)
    await flushPromises()

    expect(wrapper.find('table').exists()).toBe(true)
    expect(wrapper.text()).toContain('RHOAI-3.5')
    expect(wrapper.text()).toContain('Sep 15, 2026')
    expect(wrapper.text()).toContain('Aug 20, 2026')
    expect(wrapper.text()).toContain('Jul 10, 2026')
    expect(wrapper.text()).toContain('Release Start')
    expect(wrapper.text()).not.toContain('Plan Freeze')
  })

  it('falls back to planningFreeze when releaseStart is absent (old contract)', async () => {
    apiRequest.mockResolvedValue({
      releases: [
        makeRelease('rhoai-3.5', {
          ga: '2026-09-15',
          codeFreeze: '2026-08-20',
          planningFreeze: '2026-07-10'
        })
      ]
    })
    const wrapper = mount(ScheduleView)
    await flushPromises()

    expect(wrapper.text()).toContain('Jul 10, 2026')
    expect(wrapper.text()).toContain('Release Start')
    expect(wrapper.text()).not.toContain('Plan Freeze')
  })

  it('prefers releaseStart over planningFreeze when both are present', async () => {
    apiRequest.mockResolvedValue({
      releases: [
        makeRelease('rhoai-3.5', {
          ga: '2026-09-15',
          releaseStart: '2026-07-10',
          planningFreeze: '2026-05-01'
        })
      ]
    })
    const wrapper = mount(ScheduleView)
    await flushPromises()

    expect(wrapper.text()).toContain('Jul 10, 2026')
    expect(wrapper.text()).not.toContain('May 1, 2026')
  })

  it('shows em-dash for missing values in displayed columns', async () => {
    apiRequest.mockResolvedValue({
      releases: [
        makeRelease('rhoai-3.5', { ga: '2026-09-15', releaseStart: '2026-07-01' }),
        makeRelease('rhoai-3.4', { ga: '2026-03-15' })
      ]
    })
    const wrapper = mount(ScheduleView)
    await flushPromises()

    const rows = wrapper.findAll('tbody tr')
    const missingStart = rows.find(row => row.text().includes('RHOAI-3.4'))
    expect(missingStart.find('td:nth-child(3)').text()).toBe('—')
    expect(missingStart.find('td:nth-child(2)').text()).toBe('—')
    expect(wrapper.find('thead').text()).not.toContain('Code Freeze')
  })

  it('lists the newest version first', async () => {
    apiRequest.mockResolvedValue({
      releases: [
        makeRelease('rhoai-3.6', { ga: '2026-12-01' }),
        makeRelease('rhoai-3.4', { ga: '2026-06-01' }),
        makeRelease('rhoai-3.5', { ga: '2026-09-15' })
      ]
    })
    const wrapper = mount(ScheduleView)
    await flushPromises()

    const rows = wrapper.findAll('tbody tr')
    expect(rows[0].text()).toContain('RHOAI-3.6')
    expect(rows[1].text()).toContain('RHOAI-3.5')
    expect(rows[2].text()).toContain('RHOAI-3.4')
  })

  it('hides archived releases by default', async () => {
    apiRequest.mockResolvedValue({
      releases: [
        makeRelease('rhoai-3.5', { state: 'active', ga: '2026-09-15' }),
        makeRelease('rhoai-3.4', { state: 'archived', ga: '2026-06-01' })
      ]
    })
    const wrapper = mount(ScheduleView)
    await flushPromises()

    const rows = wrapper.findAll('tbody tr')
    expect(rows).toHaveLength(1)
    expect(wrapper.text()).toContain('RHOAI-3.5')
    expect(wrapper.text()).not.toContain('RHOAI-3.4')
  })

  it('dims released rows (GA in the past)', async () => {
    apiRequest.mockResolvedValue({
      releases: [
        makeRelease('rhoai-3.4', { ga: '2024-01-01' }),
        makeRelease('rhoai-3.5', { ga: '2028-09-15' })
      ]
    })
    const wrapper = mount(ScheduleView)
    await flushPromises()

    const rows = wrapper.findAll('tbody tr')
    const pastRow = rows.find(row => row.text().includes('RHOAI-3.4'))
    const futureRow = rows.find(row => row.text().includes('RHOAI-3.5'))
    expect(pastRow.classes()).toContain('opacity-75')
    expect(futureRow.classes()).not.toContain('opacity-75')
  })

  it('shows the nearest milestone as a countdown card', async () => {
    const futureDate = new Date()
    futureDate.setDate(futureDate.getDate() + 5)
    const dateStr = futureDate.toISOString().split('T')[0]

    apiRequest.mockResolvedValue({
      releases: [
        makeRelease('rhoai-3.5', { releaseStart: dateStr, ga: '2028-12-01' })
      ]
    })
    const wrapper = mount(ScheduleView)
    await flushPromises()

    const firstCard = wrapper.find('[data-testid="milestone-countdown-card"]')
    expect(firstCard.text()).toContain('RHOAI-3.5')
    expect(firstCard.text()).toContain('Release Start')
    expect(firstCard.text()).toContain('5')
    expect(wrapper.text()).not.toContain('Plan Freeze')
    expect(wrapper.text()).toContain('5d')
  })

  it('shows product filter pills when multiple products', async () => {
    apiRequest.mockResolvedValue({
      releases: [
        makeRelease('rhoai-3.5', { shortname: 'rhoai', ga: '2026-09-15' }),
        makeRelease('rhelai-1.0', { shortname: 'rhelai', displayName: 'RHELAI-1.0', ga: '2026-10-01' })
      ]
    })
    const wrapper = mount(ScheduleView)
    await flushPromises()

    expect(wrapper.text()).toContain('All')
    expect(wrapper.text()).toContain('rhoai')
    expect(wrapper.text()).toContain('rhelai')
  })

  it('filters releases when product pill is clicked', async () => {
    apiRequest.mockResolvedValue({
      releases: [
        makeRelease('rhoai-3.5', { shortname: 'rhoai', ga: '2026-09-15' }),
        makeRelease('rhelai-1.0', { shortname: 'rhelai', displayName: 'RHELAI-1.0', ga: '2026-10-01' })
      ]
    })
    const wrapper = mount(ScheduleView)
    await flushPromises()

    const buttons = wrapper.findAll('button')
    const rhoaiBtn = buttons.find(b => b.text() === 'rhoai')
    await rhoaiBtn.trigger('click')

    const rows = wrapper.findAll('tbody tr')
    expect(rows).toHaveLength(1)
    expect(wrapper.text()).toContain('RHOAI-3.5')
    expect(wrapper.text()).not.toContain('RHELAI-1.0')
  })

  it('calls the correct API endpoint', async () => {
    apiRequest.mockResolvedValue({ releases: [] })
    mount(ScheduleView)
    await flushPromises()
    expect(apiRequest).toHaveBeenCalledWith('/modules/releases/registry')
  })

  it('shows countdown text for future milestones', async () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    const dateStr = tomorrow.toISOString().split('T')[0]

    apiRequest.mockResolvedValue({
      releases: [
        makeRelease('rhoai-3.5', { ga: dateStr })
      ]
    })
    const wrapper = mount(ScheduleView)
    await flushPromises()

    expect(wrapper.text()).toContain('1d')
  })

  it('shows "Today" for milestones due today', async () => {
    const today = new Date()
    const dateStr = today.toISOString().split('T')[0]

    apiRequest.mockResolvedValue({
      releases: [
        makeRelease('rhoai-3.5', { ga: dateStr })
      ]
    })
    const wrapper = mount(ScheduleView)
    await flushPromises()

    expect(wrapper.text()).toContain('Today')
  })

  it('shows "d ago" for past milestones', async () => {
    const past = new Date()
    past.setDate(past.getDate() - 3)
    const dateStr = past.toISOString().split('T')[0]

    apiRequest.mockResolvedValue({
      releases: [
        makeRelease('rhoai-3.5', { ga: dateStr })
      ]
    })
    const wrapper = mount(ScheduleView)
    await flushPromises()

    expect(wrapper.text()).toContain('3d ago')
  })

  it('refresh button re-fetches registry', async () => {
    apiRequest.mockResolvedValue({ releases: [makeRelease('rhoai-3.5', { ga: '2026-09-15' })] })
    const wrapper = mount(ScheduleView)
    await flushPromises()

    apiRequest.mockResolvedValue({ releases: [makeRelease('rhoai-3.5', { ga: '2026-09-20' })] })
    const refreshBtn = wrapper.findAll('button').find(b => b.text() === 'Refresh')
    await refreshBtn.trigger('click')
    await flushPromises()

    expect(apiRequest).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('Sep 20, 2026')
  })

  describe('milestone dates in a non-UTC timezone (America/Los_Angeles)', () => {
    const originalTZ = process.env.TZ

    beforeEach(() => {
      process.env.TZ = 'America/Los_Angeles'
      vi.useFakeTimers()
      vi.setSystemTime(new Date(2026, 6, 15)) // "today" = Jul 15, 2026 local
    })

    afterEach(() => {
      vi.useRealTimers()
      process.env.TZ = originalTZ
    })

    it('renders a bare YYYY-MM-DD milestone on its intended calendar day', async () => {
      apiRequest.mockResolvedValue({
        releases: [makeRelease('rhoai-3.5', { releaseStart: '2026-07-10', ga: '2026-09-15' })]
      })
      const wrapper = mount(ScheduleView)
      await flushPromises()

      expect(wrapper.text()).toContain('Jul 10, 2026')
      expect(wrapper.text()).not.toContain('Jul 9, 2026')
    })

    it('counts down the correct number of days, not one short', async () => {
      apiRequest.mockResolvedValue({
        releases: [makeRelease('rhoai-3.5', { releaseStart: '2026-07-10', ga: '2026-09-15' })]
      })
      const wrapper = mount(ScheduleView)
      await flushPromises()

      // "today" is Jul 15; Jul 10 is exactly 5 days ago, not 4.
      expect(wrapper.text()).toContain('5d ago')
      expect(wrapper.text()).not.toContain('4d ago')
    })

    it('keeps newest-first ordering across dates', async () => {
      apiRequest.mockResolvedValue({
        releases: [
          makeRelease('rhoai-3.6', { ga: '2026-07-25' }),
          makeRelease('rhoai-3.5', { ga: '2026-07-20' })
        ]
      })
      const wrapper = mount(ScheduleView)
      await flushPromises()

      const rows = wrapper.findAll('tbody tr')
      expect(rows[0].text()).toContain('RHOAI-3.6')
      expect(rows[1].text()).toContain('RHOAI-3.5')
    })

    it('still falls back from releaseStart to planningFreeze correctly', async () => {
      apiRequest.mockResolvedValue({
        releases: [makeRelease('rhoai-3.5', { planningFreeze: '2026-07-10', ga: '2026-09-15' })]
      })
      const wrapper = mount(ScheduleView)
      await flushPromises()

      expect(wrapper.text()).toContain('Jul 10, 2026')
      expect(wrapper.text()).toContain('Release Start')
      expect(wrapper.text()).not.toContain('Plan Freeze')
    })
  })
})

describe('ScheduleView release lifecycle and visibility', () => {
  function makeProjectRelease(name, opts = {}) {
    return {
      id: `proj-${name}`,
      displayName: `Proj ${name}`,
      fixVersions: [name],
      state: opts.state || 'active',
      lifecycle: opts.lifecycle,
      jiraUrl: opts.jiraUrl,
      sourceFields: opts.released === undefined ? undefined : { released: opts.released },
      milestones: { ga: opts.ga, releaseStart: opts.releaseStart, codeFreeze: opts.codeFreeze }
    }
  }

  async function mountWith(releases) {
    apiRequest.mockResolvedValue({ releases })
    const wrapper = mount(ScheduleView)
    await flushPromises()
    return wrapper
  }

  function rowNames(wrapper) {
    return wrapper.findAll('tbody tr').map(row => row.find('td').text())
  }

  it('orders version families newest first, z releases and undated versions included', async () => {
    const wrapper = await mountWith([
      makeProjectRelease('0.9.0', { ga: '2026-03-01' }),
      makeProjectRelease('0.10.0'),
      makeProjectRelease('0.9.1', { ga: '2026-04-01' }),
      makeProjectRelease('Backlog'),
      makeProjectRelease('0.10.1', { ga: '2026-12-01' })
    ])
    expect(rowNames(wrapper)).toEqual(['Proj 0.10.1', 'Proj 0.10.0', 'Proj 0.9.1', 'Proj 0.9.0', 'Proj Backlog'])
  })

  it('hides release candidates and offers no toggle for them', async () => {
    const wrapper = await mountWith([
      makeProjectRelease('0.10.0', { ga: '2026-11-01' }),
      makeProjectRelease('0.10.0-rc1', { ga: '2026-10-01' }),
      makeProjectRelease('0.10.0-rc7', { ga: '2026-10-20' })
    ])
    expect(rowNames(wrapper)).toEqual(['Proj 0.10.0'])
    expect(wrapper.text()).not.toContain('Show archived')
    expect(wrapper.findAll('input[type="checkbox"]').map(input => input.attributes('data-testid')))
      .toEqual(['hide-released'])
  })

  it('hides archived releases until the archived toggle is on', async () => {
    const wrapper = await mountWith([
      makeProjectRelease('0.2', { ga: '2026-06-01' }),
      makeProjectRelease('0.1', { state: 'archived', ga: '2026-01-01' }),
      makeProjectRelease('0.1-rc1', { state: 'archived', ga: '2025-12-01' })
    ])
    expect(rowNames(wrapper)).toEqual(['Proj 0.2'])
    expect(wrapper.text()).toContain('Show archived (1)')

    await wrapper.find('input[type="checkbox"]').setValue(true)
    expect(rowNames(wrapper)).toEqual(['Proj 0.2', 'Proj 0.1'])
  })

  it('keeps archived releases out of the countdown cards when they are shown', async () => {
    const inDays = days => {
      const date = new Date()
      date.setDate(date.getDate() + days)
      return date.toISOString().split('T')[0]
    }
    const wrapper = await mountWith([
      makeProjectRelease('0.1', { state: 'archived', ga: inDays(2) }),
      makeProjectRelease('0.2', { ga: inDays(20) })
    ])
    await wrapper.find('input[type="checkbox"]').setValue(true)

    expect(rowNames(wrapper)).toEqual(['Proj 0.2', 'Proj 0.1'])
    const cards = wrapper.findAll('[data-testid="milestone-countdown-card"]').map(card => card.text())
    expect(cards.length).toBeGreaterThan(0)
    expect(cards.every(text => text.includes('Proj 0.2'))).toBe(true)
  })

  it('omits the Code Freeze column when no listed release has a code freeze', async () => {
    const wrapper = await mountWith([makeProjectRelease('0.2', { ga: '2026-06-01' })])
    expect(wrapper.find('thead').text()).not.toContain('Code Freeze')
    expect(wrapper.findAll('thead th')).toHaveLength(3)
  })

  it('omits the Release Start column when no listed release has a release start', async () => {
    const wrapper = await mountWith([
      makeProjectRelease('0.2', { ga: '2026-06-01', codeFreeze: '2026-05-01' }),
      makeProjectRelease('0.1', { ga: '2026-01-01' })
    ])
    expect(wrapper.find('thead').text()).not.toContain('Release Start')
    expect(wrapper.findAll('thead th').map(th => th.text()))
      .toEqual(['Release', 'Status', 'Planned schedule', 'Code Freeze', 'Release Date'])
    expect(wrapper.findAll('tbody tr').every(row => row.findAll('td').length === 5)).toBe(true)
  })

  it('keeps the Release Start column, with blanks, when one release has a release start', async () => {
    const wrapper = await mountWith([
      makeProjectRelease('0.2', { ga: '2026-06-01', releaseStart: '2026-04-01' }),
      makeProjectRelease('0.1', { ga: '2026-01-01' })
    ])
    expect(wrapper.find('thead').text()).toContain('Release Start')
    const rows = wrapper.findAll('tbody tr')
    expect(rows[0].find('td:nth-child(4)').text()).toContain('Apr 1, 2026')
    expect(rows[1].find('td:nth-child(4)').text()).toBe('—')
  })

  it('keeps the Code Freeze column when a release has one', async () => {
    const wrapper = await mountWith([
      makeProjectRelease('0.2', { ga: '2026-06-01', codeFreeze: '2026-05-01' }),
      makeProjectRelease('0.1', { ga: '2026-01-01' })
    ])
    expect(wrapper.find('thead').text()).toContain('Code Freeze')
    expect(wrapper.findAll('thead th')).toHaveLength(5)
  })

  it('shows Jira-released versions as confirmed', async () => {
    const wrapper = await mountWith([makeProjectRelease('0.2', { released: true, ga: '2026-06-01' })])
    const badge = wrapper.find('tbody span[title]')
    expect(badge.text()).toBe('Released')
    expect(badge.attributes('title')).toBe('Confirmed by Jira')
  })

  it('marks date-derived statuses as inferred', async () => {
    const wrapper = await mountWith([
      makeProjectRelease('0.2', { lifecycle: 'released', released: false, ga: '2026-06-01' })
    ])
    const badge = wrapper.find('tbody span[title]')
    expect(badge.text()).toBe('Released')
    expect(badge.classes()).toContain('border-dashed')
    expect(badge.attributes('title')).toBe('Inferred from milestone dates')
  })

  it('explains inferred statuses once instead of repeating the label per badge', async () => {
    const wrapper = await mountWith([
      makeProjectRelease('0.3', { lifecycle: 'upcoming', ga: '2099-06-01' }),
      makeProjectRelease('0.2', { lifecycle: 'released', released: false, ga: '2026-06-01' }),
      makeProjectRelease('0.1', { released: true, ga: '2026-01-01' })
    ])
    expect(wrapper.findAll('[data-testid="inferred-status-note"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="inferred-status-note"]').text()).toContain('inferred from milestone dates')
    expect(wrapper.text()).not.toContain('(inferred)')
    const badges = wrapper.findAll('tbody span[title]')
    expect(badges.map(badge => badge.classes().includes('border-dashed'))).toEqual([true, true, false])
  })

  it('omits the inferred-status note for projects using explicit Jira release state', async () => {
    const wrapper = await mountWith([
      makeProjectRelease('0.2', { released: false, ga: '2099-06-01' }),
      makeProjectRelease('0.1', { released: true, ga: '2026-01-01' }),
      makeProjectRelease('0.0', { ga: '2025-01-01' })
    ])
    expect(wrapper.find('[data-testid="inferred-status-note"]').exists()).toBe(false)
  })

  it('keeps past rows legible: dimmed by 25%, not stacked on faded text', async () => {
    const wrapper = await mountWith([
      makeProjectRelease('0.2', { released: true, ga: '2026-06-01' }),
      makeProjectRelease('0.3', { released: false, ga: '2099-06-01' })
    ])
    const rows = wrapper.findAll('tbody tr')
    expect(rows[1].classes()).toContain('opacity-75')
    expect(rows[1].classes()).not.toContain('opacity-50')
    expect(rows[1].find('td:last-child span').classes()).toContain('dark:text-gray-300')
    expect(rows[0].classes()).not.toContain('opacity-75')
  })

  it('does not infer a status when Jira has no released flag and no lifecycle is published', async () => {
    const wrapper = await mountWith([
      makeProjectRelease('0.2', { released: false, lifecycle: null, ga: '2020-01-01' }),
      makeProjectRelease('0.1', { ga: '2020-01-01' })
    ])
    const rows = wrapper.findAll('tbody tr')
    const badge = rows[0].find('span[title]')
    expect(badge.text()).toBe('Unreleased')
    expect(badge.attributes('title')).toBe('Confirmed by Jira')
    expect(rows[0].classes()).not.toContain('opacity-50')
    expect(rows[1].find('td:nth-child(2)').text()).toBe('—')
  })

  it('links a release to its published Jira version page and leaves others as plain text', async () => {
    const jiraUrl = 'https://redhat.atlassian.net/projects/EDM/versions/68316'
    const wrapper = await mountWith([
      makeProjectRelease('1.4.0', { jiraUrl }),
      makeProjectRelease('1.3.0'),
      makeProjectRelease('1.2.0', { jiraUrl: 'javascript:alert(1)' })
    ])
    const rows = wrapper.findAll('tbody tr')
    const link = rows[0].find('td a')
    expect(link.attributes('href')).toBe(jiraUrl)
    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')).toContain('noopener')
    expect(link.text()).toBe('Proj 1.4.0')
    expect(rows[1].find('td a').exists()).toBe(false)
    expect(rows[2].find('td a').exists()).toBe(false)
    expect(rows[2].find('td').text()).toBe('Proj 1.2.0')
  })
})

describe('ScheduleView project switching', () => {
  afterEach(() => setDefaultProjectId(''))

  it('ignores a stale response that resolves after a newer project request', async () => {
    const deferred = () => {
      let resolve
      const promise = new Promise(r => { resolve = r })
      return { promise, resolve }
    }
    const osac = deferred()
    const flightctl = deferred()
    const never = new Promise(() => {})
    apiRequest.mockImplementation(url => {
      if (url.includes('projectId=osac')) return osac.promise
      if (url.includes('projectId=flightctl')) return flightctl.promise
      return never
    })

    setDefaultProjectId('osac')
    const wrapper = mount(ScheduleView)
    setDefaultProjectId('flightctl')
    await nextTick()

    flightctl.resolve({ releases: [makeRelease('fc-1.0', { displayName: 'FC 1.0' })] })
    await flushPromises()
    osac.resolve({ releases: [makeRelease('osac-1.0', { displayName: 'OSAC 1.0' })] })
    await flushPromises()

    expect(wrapper.text()).toContain('FC 1.0')
    expect(wrapper.text()).not.toContain('OSAC 1.0')
    expect(wrapper.findAll('button').find(b => b.text() === 'Refresh')).toBeTruthy()

    setDefaultProjectId('another-project')
    await nextTick()

    expect(wrapper.text()).not.toContain('FC 1.0')
    expect(wrapper.text()).toContain('Loading schedule...')
  })
})

describe('ScheduleView milestones, estimates and timeline', () => {
  // Trimmed from the published OSAC and Flight Control registries; estimates as
  // the collector publishes them for OSAC on 2026-12-02.
  function osacRelease(name, opts = {}) {
    return {
      id: `osac-${name}`,
      displayName: `OSAC ${name}`,
      fixVersions: [name],
      state: 'active',
      lifecycle: opts.lifecycle,
      lifecyclePolicy: 'date-derived',
      sourceFields: { released: false },
      milestones: opts.milestones || {},
      estimatedMilestones: opts.estimates || {}
    }
  }
  const estimate = (date, anchor, offsetDays) => ({
    date, anchor, offsetDays, basis: `${anchor}${offsetDays > 0 ? '+' : ''}${offsetDays}d`
  })
  const OSAC = [
    osacRelease('0.1', { lifecycle: 'released', milestones: { ga: '2026-06-30' } }),
    osacRelease('0.5', { lifecycle: 'released', milestones: { ga: '2026-11-28', releaseStart: '2026-11-01' } }),
    osacRelease('0.6', {
      lifecycle: 'in-progress',
      milestones: { ga: '2026-12-26', releaseStart: '2026-11-29' },
      estimates: { planFreeze: estimate('2026-11-28', 'releaseStart', -1), codeFreeze: estimate('2026-12-19', 'ga', -7) }
    }),
    osacRelease('0.7', {
      lifecycle: 'upcoming',
      milestones: { ga: '2027-01-23', releaseStart: '2026-12-27' },
      estimates: { planFreeze: estimate('2026-12-26', 'releaseStart', -1), codeFreeze: estimate('2027-01-16', 'ga', -7) }
    }),
    osacRelease('Backlog', { lifecycle: 'unscheduled' })
  ]
  function flightctlRelease(name, opts = {}) {
    return {
      id: `flightctl-${name}`,
      displayName: `Flight Control ${name}`,
      fixVersions: [name],
      state: 'active',
      lifecycle: null,
      lifecyclePolicy: 'jira-released',
      sourceFields: { released: opts.released === true },
      milestones: opts.milestones || {}
    }
  }
  const FLIGHTCTL = [
    flightctlRelease('1.3.3', { milestones: { ga: '2026-12-02' } }),
    flightctlRelease('1.3.3-rc1'),
    flightctlRelease('1.4.1', { released: true, milestones: { ga: '2026-11-25' } }),
    flightctlRelease('1.4.2'),
    flightctlRelease('1.5.0', { milestones: { ga: '2027-01-20' } })
  ]

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 2, 12))
    vi.clearAllMocks()
  })
  afterEach(() => {
    vi.useRealTimers()
    setDefaultProjectId('')
  })

  async function mountWith(releases) {
    apiRequest.mockResolvedValue({ releases })
    const wrapper = mount(ScheduleView, { attachTo: document.body })
    await flushPromises()
    return wrapper
  }
  const headers = wrapper => wrapper.findAll('thead th').map(th => th.text())
  const row = (wrapper, id) => wrapper.find(`tbody tr[data-release-id="${id}"]`)
  const cell = (wrapper, id, header) => row(wrapper, id).findAll('td')[headers(wrapper).indexOf(header)]
  const timeline = wrapper => wrapper.findComponent({ name: 'ReleaseTimeline' })

  it('shows estimated Plan Freeze and Code Freeze columns for a configured project, without Feature Freeze', async () => {
    const wrapper = await mountWith(OSAC)
    expect(headers(wrapper)).toEqual([
      'Release', 'Status', 'Planned schedule', 'Plan Freeze', 'Release Start', 'Code Freeze', 'Release Date'
    ])
    const codeFreeze = cell(wrapper, 'osac-0.6', 'Code Freeze')
    expect(codeFreeze.text()).toContain('Dec 19, 2026')
    const marker = codeFreeze.find('[data-testid="estimated-marker"]')
    expect(marker.text()).toBe('Est.')
    expect(marker.classes()).toContain('border-dashed')
    expect(marker.attributes('title')).toBe('Estimated: GA − 7d')
    expect(cell(wrapper, 'osac-0.7', 'Plan Freeze').find('[data-testid="estimated-marker"]').attributes('title'))
      .toBe('Estimated: Release Start − 1d')
    expect(cell(wrapper, 'osac-0.6', 'Release Start').text()).not.toContain('Est.')
    expect(cell(wrapper, 'osac-0.6', 'Release Date').text()).not.toContain('Est.')
    expect(cell(wrapper, 'osac-0.5', 'Code Freeze').text()).toBe('—')
    expect(cell(wrapper, 'osac-Backlog', 'Plan Freeze').text()).toBe('—')
  })

  it('counts down the nearest upcoming milestones across releases, marking estimates', async () => {
    const wrapper = await mountWith(OSAC)
    const cards = wrapper.findAll('[data-testid="milestone-countdown-card"]')
    expect(cards.map(card => card.text())).toEqual([
      '17daysOSAC 0.6Code Freeze · Dec 19, 2026Est.',
      '24daysOSAC 0.7Plan Freeze · Dec 26, 2026Est.',
      '24daysOSAC 0.6Release Date · Dec 26, 2026',
      '25daysOSAC 0.7Release Start · Dec 27, 2026'
    ])
    expect(cards[0].classes()).toContain('border-dashed')
    expect(cards[0].attributes('title')).toBe('Estimated: GA − 7d')
  })

  it('prefers a sourced milestone over an estimate for the same key', async () => {
    const release = osacRelease('0.6', {
      lifecycle: 'in-progress',
      milestones: { ga: '2026-12-26', codeFreeze: '2026-12-15' },
      estimates: { codeFreeze: estimate('2026-12-19', 'ga', -7) }
    })
    const wrapper = await mountWith([release])
    const codeFreeze = cell(wrapper, 'osac-0.6', 'Code Freeze')
    expect(codeFreeze.text()).toContain('Dec 15, 2026')
    expect(codeFreeze.text()).not.toContain('Est.')
    expect(wrapper.find('[data-testid="milestone-countdown-card"]').text()).toContain('Dec 15, 2026')
    expect(wrapper.text()).not.toContain('Dec 19, 2026')
  })

  it('reads legacy planningFreeze only as Release Start, never as Plan Freeze', async () => {
    const wrapper = await mountWith([
      osacRelease('0.6', { lifecycle: 'in-progress', milestones: { ga: '2026-12-26', planningFreeze: '2026-11-29' } })
    ])
    expect(headers(wrapper)).not.toContain('Plan Freeze')
    expect(cell(wrapper, 'osac-0.6', 'Release Start').text()).toContain('Nov 29, 2026')
  })

  it('gives an unconfigured jira-released project the full view with only its own milestones', async () => {
    const wrapper = await mountWith(FLIGHTCTL)
    expect(headers(wrapper)).toEqual(['Release', 'Status', 'Release Date'])
    expect(wrapper.text()).not.toContain('Est.')
    expect(wrapper.findAll('[data-testid="milestone-countdown-card"]').length).toBeGreaterThan(0)
    expect(wrapper.find('[data-testid="version-filter"]').text()).toContain('1.5.0')
    expect(timeline(wrapper).props('releases').map(r => r.id))
      .toEqual(['flightctl-1.5.0', 'flightctl-1.4.2', 'flightctl-1.4.1', 'flightctl-1.3.3'])
    expect(row(wrapper, 'flightctl-1.4.1').classes()).toContain('opacity-75')
    // A past date never implies Released under jira-released.
    expect(row(wrapper, 'flightctl-1.3.3').classes()).not.toContain('opacity-75')
  })

  it('hides released releases only on request, from both the table and the timeline', async () => {
    const wrapper = await mountWith(FLIGHTCTL)
    const hideReleased = wrapper.find('[data-testid="hide-released"]')
    expect(hideReleased.element.checked).toBe(false)
    expect(timeline(wrapper).props('releases').map(r => r.id)).toContain('flightctl-1.4.1')

    await hideReleased.setValue(true)
    expect(row(wrapper, 'flightctl-1.4.1').exists()).toBe(false)
    expect(row(wrapper, 'flightctl-1.3.3').exists()).toBe(true)
    // The timeline gets exactly the table's releases, past milestones included.
    expect(timeline(wrapper).props('releases').map(r => r.id))
      .toEqual(wrapper.findAll('tbody tr').map(tr => tr.attributes('data-release-id')))
  })

  it('filters table and timeline by version pills labelled from fixVersions', async () => {
    const wrapper = await mountWith(OSAC)
    const pills = wrapper.find('[data-testid="version-filter"]').findAll('button')
    expect(pills.map(b => b.text())).toEqual(['0.7', '0.6', '0.5', '0.1', 'Backlog'])

    await wrapper.find('[data-testid="hide-released"]').setValue(true)
    await pills.find(b => b.text() === '0.5').trigger('click')
    expect(wrapper.find('[data-testid="hide-released"]').element.checked).toBe(false)
    expect(wrapper.findAll('tbody tr').map(tr => tr.attributes('data-release-id'))).toEqual(['osac-0.5'])
    expect(timeline(wrapper).props('releases').map(r => r.id)).toEqual(['osac-0.5'])
    expect(timeline(wrapper).props('focusReleaseIds')).toEqual(['osac-0.5'])
  })

  it('shows a neutral planned schedule built from the milestones each release has', async () => {
    const wrapper = await mountWith(OSAC)
    expect(wrapper.find('thead th[title]').attributes('title')).toBe('Based on scheduled dates, not engineering progress')
    const dots = cell(wrapper, 'osac-0.6', 'Planned schedule').findAll('[data-testid="planned-schedule-dot"]')
    expect(dots.map(d => [d.attributes('data-state'), d.attributes('data-basis')])).toEqual([
      ['passed', 'estimated'],
      ['passed', 'sourced'],
      ['next', 'estimated'],
      ['upcoming', 'sourced']
    ])
    expect(dots[0].classes()).toContain('border-dashed')
    expect(dots[1].classes()).toContain('bg-gray-500')
    expect(dots[2].attributes('title')).toContain('Estimated: GA − 7d')
    expect(cell(wrapper, 'osac-0.6', 'Planned schedule').text()).toContain('Next: Code Freeze')
    expect(cell(wrapper, 'osac-0.6', 'Planned schedule').text()).toContain('Est.')
    expect(cell(wrapper, 'osac-0.1', 'Planned schedule').text()).toBe('—')
    const plannedCells = wrapper.findAll('tbody tr').map(tr => tr.findAll('td')[2].html()).join('')
    expect(plannedCells).not.toMatch(/green|✓/)
  })

  it('draws progress from the previous milestone, dashed for estimates', async () => {
    const wrapper = await mountWith(OSAC)
    const codeFreezeProgress = cell(wrapper, 'osac-0.6', 'Code Freeze').find('[data-testid="milestone-progress"]')
    expect(codeFreezeProgress.classes()).toContain('border-dashed')
    expect(codeFreezeProgress.find('div').attributes('style')).toContain('width: 15%')
    const gaProgress = cell(wrapper, 'osac-0.6', 'Release Date').find('[data-testid="milestone-progress"]')
    expect(gaProgress.classes()).not.toContain('border-dashed')
    expect(cell(wrapper, 'osac-0.5', 'Release Date').find('[data-testid="milestone-progress"]').exists()).toBe(false)
  })

  it('measures progress from the nearest earlier date, not a same-day milestone', async () => {
    const wrapper = await mountWith([osacRelease('0.8', {
      lifecycle: 'upcoming',
      milestones: { releaseStart: '2026-11-22', codeFreeze: '2026-12-19', ga: '2026-12-19' }
    })])
    const width = header => cell(wrapper, 'osac-0.8', header).find('[data-testid="milestone-progress"] div').attributes('style')
    expect(width('Code Freeze')).toContain('width: 37%')
    expect(width('Release Date')).toContain('width: 37%')
  })

  it('highlights and scrolls to the release selected in the timeline, and clears it', async () => {
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    const wrapper = await mountWith(OSAC)

    timeline(wrapper).vm.$emit('select-release', 'osac-0.7')
    await flushPromises()
    expect(row(wrapper, 'osac-0.7').attributes('data-selected')).toBe('true')
    expect(row(wrapper, 'osac-0.7').attributes('aria-selected')).toBe('true')
    expect(row(wrapper, 'osac-0.7').classes()).toContain('ring-2')
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(wrapper.findAll('tbody tr[data-selected]')).toHaveLength(1)

    timeline(wrapper).vm.$emit('select-release', 'osac-0.7')
    await flushPromises()
    expect(wrapper.findAll('tbody tr[data-selected]')).toHaveLength(0)

    timeline(wrapper).vm.$emit('select-release', 'osac-0.6')
    await flushPromises()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(wrapper.findAll('tbody tr[data-selected]')).toHaveLength(0)

    timeline(wrapper).vm.$emit('select-release', 'osac-0.5')
    await flushPromises()
    await wrapper.find('[data-testid="hide-released"]').setValue(true)
    await wrapper.find('[data-testid="hide-released"]').setValue(false)
    expect(wrapper.findAll('tbody tr[data-selected]')).toHaveLength(0)
    delete Element.prototype.scrollIntoView
  })

  it('never carries estimates or selection across a project switch', async () => {
    apiRequest.mockImplementation(url => Promise.resolve({
      releases: url.includes('projectId=flightctl') ? FLIGHTCTL : OSAC
    }))
    setDefaultProjectId('osac')
    const wrapper = mount(ScheduleView)
    await flushPromises()
    timeline(wrapper).vm.$emit('select-release', 'osac-0.6')
    await flushPromises()
    expect(wrapper.text()).toContain('Est.')

    setDefaultProjectId('flightctl')
    await flushPromises()
    expect(wrapper.text()).not.toContain('Est.')
    expect(wrapper.text()).not.toContain('OSAC')
    expect(wrapper.findAll('tbody tr[data-selected]')).toHaveLength(0)
    expect(timeline(wrapper).props('releases').every(r => r.id.startsWith('flightctl-'))).toBe(true)

    setDefaultProjectId('osac')
    await flushPromises()
    expect(wrapper.findAll('tbody tr[data-selected]')).toHaveLength(0)
    expect(wrapper.text()).toContain('Est.')
  })

  it('starts a fresh timeline on a project switch but keeps it across a refresh', async () => {
    apiRequest.mockImplementation(url => Promise.resolve({
      releases: url.includes('projectId=flightctl') ? FLIGHTCTL : OSAC
    }))
    setDefaultProjectId('osac')
    const wrapper = mount(ScheduleView)
    await flushPromises()
    const osacTimeline = timeline(wrapper).vm
    await wrapper.find('[data-testid="version-filter"] button').trigger('click')
    expect(timeline(wrapper).props('focusReleaseIds')).not.toEqual([])

    await wrapper.findAll('button').find(b => b.text() === 'Refresh').trigger('click')
    await flushPromises()
    expect(timeline(wrapper).vm).toBe(osacTimeline)

    setDefaultProjectId('flightctl')
    await flushPromises()
    expect(timeline(wrapper).vm).not.toBe(osacTimeline)
    expect(timeline(wrapper).props('focusReleaseIds')).toEqual([])
  })
})
