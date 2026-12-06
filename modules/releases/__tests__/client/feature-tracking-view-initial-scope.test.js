import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import FeatureTrackingView from '../../client/execute/views/FeatureTrackingView.vue'

const mockApiRequest = vi.fn()

vi.mock('@shared/client/services/api', () => ({
  apiRequest: (...args) => mockApiRequest(...args),
  SESSION_CACHE_PREFIX: 'tt_cache:session:'
}))

const RELEASES = { releases: [{ releaseId: 'rel-a', displayName: 'Release A' }] }

const DATA = {
  schemaVersion: 1,
  releaseId: 'rel-a',
  displayName: 'Release A',
  fixVersions: ['A'],
  baselineDate: '2026-07-08',
  baselineSource: 'releaseStart+7d',
  featureCount: 6,
  initialScopeCount: 4,
  completedCount: 2,
  counts: { committed: 2, added: 2, dropped: 1, moved: 1, unknown: 0, blockerPriority: 0 },
  wasQueryFailed: false,
  features: [
    { key: 'F-1', summary: 'Retained one', status: 'Done', components: [], scopeChange: null, completion: 'completed' },
    { key: 'F-2', summary: 'Retained two', status: 'Done', components: [], scopeChange: null, completion: 'not-completed' },
    { key: 'F-3', summary: 'Dropped one', status: 'Done', components: [], scopeChange: 'dropped' },
    { key: 'F-4', summary: 'Moved one', status: 'Done', components: [], scopeChange: 'moved', movedTo: { releaseId: 'rel-b', fixVersion: 'B' } },
    { key: 'F-5', summary: 'Added one', status: 'Done', components: [], scopeChange: 'added', addedFrom: { type: 'new' }, completion: 'completed' },
    { key: 'F-6', summary: 'Added two', status: 'Done', components: [], scopeChange: 'added', addedFrom: null, completion: 'not-completed' }
  ]
}

async function mountWith(data) {
  mockApiRequest.mockImplementation(url => Promise.resolve(url.indexOf('/tracking/releases') !== -1 ? RELEASES : data))
  const wrapper = mount(FeatureTrackingView)
  await flushPromises()
  return wrapper
}

function card(wrapper, label) {
  return wrapper.findAll('.rounded-xl.border').find(c => c.text().startsWith(label))
}

function cardLabels(wrapper) {
  return wrapper.findAll('div.flex-1.rounded-xl').map(c => c.text().split(/[\d+\u2212]/)[0].trim())
}

function reviewAction(wrapper) {
  return wrapper.findAll('button').find(b => /to review$/.test(b.text()))
}

function rowKeys(wrapper) {
  return wrapper.findAll('tbody tr').map(r => r.find('a').text())
}

describe('FeatureTrackingView Initial Scope', () => {
  beforeEach(() => { mockApiRequest.mockReset() })

  it('shows the published initialScopeCount as the leftmost card and no Features or Baseline card', async () => {
    const wrapper = await mountWith(DATA)
    expect(cardLabels(wrapper)).toEqual(['Initial Scope', 'Added', 'Dropped', 'Moved', 'Completed'])
    expect(card(wrapper, 'Initial Scope').text()).toContain('4')
    expect(card(wrapper, 'Features')).toBeUndefined()
    expect(card(wrapper, 'Baseline')).toBeUndefined()
  })

  it('shows baseline date, policy and tracked total as compact metadata', async () => {
    const text = (await mountWith(DATA)).text()
    expect(text).toContain('Baseline:')
    expect(text).toContain('Jul 8, 2026')
    expect(text).toContain('(release start + 7d)')
    expect(text).toContain('6 tracked features')
  })

  it('selects the original baseline population, including dropped and moved, and can return to all', async () => {
    const wrapper = await mountWith(DATA)
    await card(wrapper, 'Initial Scope').trigger('click')
    expect(rowKeys(wrapper)).toEqual(['F-1', 'F-2', 'F-3', 'F-4'])
    expect(wrapper.text()).toContain('Showing initial scope features only')

    await wrapper.findAll('button').find(b => b.text().includes('Show all tracked features')).trigger('click')
    expect(rowKeys(wrapper)).toHaveLength(6)
  })

  it('shows Completed as the rightmost primary card and selects completed features, retained or added', async () => {
    const wrapper = await mountWith(DATA)
    const completed = card(wrapper, 'Completed')
    expect(completed.text()).toContain('2')
    expect(completed.text()).not.toMatch(/[+\u2212]/)
    expect(completed.find('.bg-green-500').exists()).toBe(true)

    await completed.trigger('click')
    expect(rowKeys(wrapper)).toEqual(['F-1', 'F-5'])
    expect(wrapper.text()).toContain('Showing completed features only')
    expect(card(wrapper, 'Completed').find('button[aria-pressed]').attributes('aria-pressed')).toBe('true')
  })

  it('keeps Completed independent of the baseline and Unknown when the count is null or absent', async () => {
    const noBaseline = await mountWith({ ...DATA, initialScopeCount: null })
    expect(card(noBaseline, 'Initial Scope').text()).toContain('Unknown')
    expect(card(noBaseline, 'Completed').text()).toContain('2')

    for (const override of [{ completedCount: null }, { completedCount: undefined }]) {
      const wrapper = await mountWith({ ...DATA, ...override })
      const completed = card(wrapper, 'Completed')
      expect(completed.text()).toContain('Unknown')
      expect(completed.find('button[aria-pressed]').exists()).toBe(false)
      await completed.trigger('click')
      expect(rowKeys(wrapper)).toHaveLength(6)
    }
  })

  it('shows 0 for a verified zero Completed count without a filter button', async () => {
    const wrapper = await mountWith({ ...DATA, completedCount: 0 })
    expect(card(wrapper, 'Completed').text()).toContain('0')
    expect(card(wrapper, 'Completed').find('button[aria-pressed]').exists()).toBe(false)
  })

  it('keeps Added filtering working', async () => {
    const wrapper = await mountWith(DATA)
    await card(wrapper, 'Added').trigger('click')
    expect(rowKeys(wrapper)).toEqual(['F-5', 'F-6'])
  })

  it('shows scope changes as signed deltas and leaves zero and Unknown unsigned', async () => {
    const wrapper = await mountWith(DATA)
    expect(card(wrapper, 'Added').text()).toContain('+2')
    expect(card(wrapper, 'Dropped').text()).toContain('\u22121')
    expect(card(wrapper, 'Moved').text()).toContain('\u22121')
    expect(card(wrapper, 'Initial Scope').text()).not.toMatch(/[+\u2212]/)

    const zero = await mountWith({ ...DATA, counts: { ...DATA.counts, added: 0, dropped: null } })
    expect(card(zero, 'Added').text()).not.toContain('+')
    expect(card(zero, 'Dropped').text()).toContain('Unknown')
    expect(card(zero, 'Dropped').text()).not.toContain('\u2212')
  })

  it('lays cards out as a wrapping row so the optional Blocker card fills the width', async () => {
    const wrapper = await mountWith({ ...DATA, counts: { ...DATA.counts, blockerPriority: 2 } })
    expect(cardLabels(wrapper)).toEqual(['Initial Scope', 'Added', 'Dropped', 'Moved', 'Completed', 'Blocker Priority'])
    expect(wrapper.find('div.flex-wrap > div.flex-1').exists()).toBe(true)
    expect(wrapper.find('.grid').exists()).toBe(false)
  })

  it('exposes each selectable card as one pressed-state button, separate from its info trigger', async () => {
    const wrapper = await mountWith(DATA)
    const added = card(wrapper, 'Added')
    const toggle = added.find('button[aria-label="Show Added features"]')
    expect(toggle.attributes('aria-pressed')).toBe('false')
    expect(toggle.find('button').exists()).toBe(false)
    expect(toggle.element.contains(added.find('button[aria-label="About Added"]').element)).toBe(false)

    await toggle.trigger('click')
    expect(rowKeys(wrapper)).toEqual(['F-5', 'F-6'])
    expect(card(wrapper, 'Added').find('button[aria-pressed]').attributes('aria-pressed')).toBe('true')
    await card(wrapper, 'Added').find('button[aria-pressed]').trigger('click')
    expect(rowKeys(wrapper)).toHaveLength(6)
  })

  it('does not filter when the info trigger is activated', async () => {
    const wrapper = await mountWith(DATA)
    await card(wrapper, 'Dropped').find('button[aria-label="About Dropped"]').trigger('click')
    expect(rowKeys(wrapper)).toHaveLength(6)
  })

  it('gives non-selectable cards no filter button', async () => {
    const wrapper = await mountWith({ ...DATA, initialScopeCount: null, counts: { ...DATA.counts, added: 0 } })
    expect(card(wrapper, 'Initial Scope').find('button[aria-pressed]').exists()).toBe(false)
    expect(card(wrapper, 'Added').find('button[aria-pressed]').exists()).toBe(false)
    expect(card(wrapper, 'Dropped').find('button[aria-pressed]').exists()).toBe(true)
  })

  it('renders each metric info trigger with a specific accessible name', async () => {
    const wrapper = await mountWith(DATA)
    for (const name of ['About Initial Scope', 'About Added', 'About Dropped', 'About Moved', 'About Completed']) {
      expect(wrapper.find(`button[aria-label="${name}"]`).exists()).toBe(true)
    }
  })

  it('draws a release outcome donut whose parts match the published counts', async () => {
    const wrapper = await mountWith(DATA)
    const donut = wrapper.find('svg[role="img"]')
    expect(donut.attributes('aria-label')).toBe('6 tracked features: 2 completed, 2 not completed, 1 moved, 1 dropped')
    expect(donut.findAll('circle')).toHaveLength(5)

    const legend = wrapper.find('ul').text()
    expect(legend).toMatch(/Completed\s*2\s*33%/)
    expect(legend).toMatch(/Not completed\s*2\s*33%/)
    expect(legend).toMatch(/Moved\s*1\s*17%/)
    expect(legend).toMatch(/Dropped\s*1\s*17%/)
    expect(wrapper.find('.bg-slate-400').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('Current release scope')
    expect(wrapper.text()).toContain('50%')
    expect(wrapper.text()).toContain('2 of 4 features completed')
  })

  it('places the release outcome above the summary cards and the filter bar below the baseline metadata', async () => {
    const html = (await mountWith(DATA)).html()
    const at = text => html.indexOf(text)
    expect(at('Release outcome')).toBeGreaterThan(-1)
    expect(at('Release outcome')).toBeLessThan(at('Initial Scope'))
    expect(at('Baseline:')).toBeLessThan(at('Components'))
  })

  it('filters to not-completed features from the review action and toggles back', async () => {
    const wrapper = await mountWith(DATA)
    const action = reviewAction(wrapper)
    expect(action.text()).toBe('2 features to review')
    expect(action.attributes('aria-pressed')).toBe('false')
    expect(wrapper.find('button[aria-label="About features to review"]').exists()).toBe(true)

    await action.trigger('click')
    expect(rowKeys(wrapper)).toEqual(['F-2', 'F-6'])
    expect(wrapper.text()).toContain('Showing not completed features only')
    expect(reviewAction(wrapper).attributes('aria-pressed')).toBe('true')

    await reviewAction(wrapper).trigger('click')
    expect(rowKeys(wrapper)).toHaveLength(6)
  })

  it('pluralizes the review action and hides it when no feature is known to be not completed', async () => {
    expect(reviewAction(await mountWith(outcomeData(1, 3, 0, 0))).text()).toBe('3 features to review')
    expect(reviewAction(await mountWith(outcomeData(2, 0, 1, 1)))).toBeUndefined()
  })

  function outcomeData(completed, notCompleted, moved, dropped) {
    const features = []
    const push = (n, extra) => { for (let i = 0; i < n; i++) features.push({ key: 'X-' + features.length, summary: 's', status: 'Done', components: [], ...extra }) }
    push(completed, { scopeChange: null, completion: 'completed' })
    push(notCompleted, { scopeChange: null, completion: 'not-completed' })
    push(moved, { scopeChange: 'moved', completion: null, movedTo: { releaseId: 'rel-b', fixVersion: 'B' } })
    push(dropped, { scopeChange: 'dropped', completion: null })
    return { ...DATA, featureCount: features.length, completedCount: completed, features, counts: { ...DATA.counts, moved, dropped } }
  }

  it('reports the verified OSAC-shaped outcome', async () => {
    const wrapper = await mountWith(outcomeData(18, 1, 28, 14))
    expect(wrapper.find('svg[role="img"]').attributes('aria-label')).toBe('61 tracked features: 18 completed, 1 not completed, 28 moved, 14 dropped')
    expect(wrapper.text()).toContain('95%')
    expect(wrapper.text()).toContain('18 of 19 features completed')
    expect(wrapper.text()).toContain('1 feature to review')
  })

  it('never rounds a partial completion rate up to 100%', async () => {
    // The published counts, not the rows, drive the donut; one row keeps the table small.
    const data = outcomeData(0, 1, 0, 0)
    const wrapper = await mountWith({ ...data, featureCount: 200, completedCount: 199 })
    expect(wrapper.text()).toContain('99%')
    expect(wrapper.text()).not.toContain('100%')
  })

  it('shows n/a, not a rate, when nothing is currently in scope', async () => {
    const wrapper = await mountWith({
      ...DATA, featureCount: 1, completedCount: 0, features: [DATA.features[2]],
      counts: { ...DATA.counts, moved: 0, dropped: 1 }
    })
    expect(wrapper.text()).toContain('n/a')
    expect(wrapper.text()).toContain('0 of 0 features completed')
    expect(reviewAction(wrapper)).toBeUndefined()
  })

  it.each([
    ['completedCount is null', { completedCount: null }],
    ['completedCount is absent (older data)', { completedCount: undefined }],
    ['a count is unknown', { counts: { ...DATA.counts, dropped: null } }],
    ['the scope-change query failed', { wasQueryFailed: true }],
    ['the artifact is partial', { partial: true }],
    ['the counts do not add up to the tracked total', { featureCount: 7 }],
    ['a feature completion is unknown', { features: DATA.features.map(f => (f.key === 'F-2' ? { ...f, completion: 'unknown' } : f)) }]
  ])('omits the donut and rates instead of presenting a partial distribution when %s', async (_name, override) => {
    const wrapper = await mountWith({ ...DATA, ...override })
    expect(wrapper.find('svg[role="img"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('The outcome breakdown is not shown')
    expect(wrapper.text()).not.toContain('Current scope completion')
    expect(card(wrapper, 'Added').text()).toContain('+2')
  })

  it.each([
    ['Initial Scope', 'initialScopeCount', 5, 'Initial Scope'],
    ['Completed', 'completedCount', 3, 'Completed']
  ])('keeps the published %s value but disables filtering when it disagrees with the rows', async (_name, field, published, label) => {
    const wrapper = await mountWith({ ...DATA, [field]: published })
    expect(card(wrapper, label).text()).toContain(String(published))
    expect(card(wrapper, label).find('button[aria-pressed]').exists()).toBe(false)
    await card(wrapper, label).trigger('click')
    expect(rowKeys(wrapper)).toHaveLength(6)
  })

  it.each([
    ['null', { initialScopeCount: null }],
    ['absent (older data)', { initialScopeCount: undefined }]
  ])('shows Unknown and is not selectable when initialScopeCount is %s', async (_name, override) => {
    const wrapper = await mountWith({ ...DATA, ...override })
    const initial = card(wrapper, 'Initial Scope')
    expect(initial.text()).toContain('Unknown')
    await initial.trigger('click')
    expect(wrapper.text()).not.toContain('Showing initial scope features only')
    expect(rowKeys(wrapper)).toHaveLength(6)
  })

  it('shows 0 for a verified empty baseline', async () => {
    const wrapper = await mountWith({
      ...DATA, featureCount: 0, initialScopeCount: 0, features: [],
      counts: { committed: 0, added: 0, dropped: 0, moved: 0, unknown: 0, blockerPriority: 0 }
    })
    expect(card(wrapper, 'Initial Scope').text()).toContain('0')
    expect(card(wrapper, 'Initial Scope').text()).not.toContain('Unknown')
  })
})
