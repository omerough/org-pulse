import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import ReleaseTimeline from '../../client/components/ReleaseTimeline.vue'

// jsdom has no layout or canvas: give the plot a width and text a fixed advance.
let getContext
beforeAll(() => {
  getContext = HTMLCanvasElement.prototype.getContext
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1200 })
  HTMLCanvasElement.prototype.getContext = () => ({ font: '', measureText: text => ({ width: text.length * 7 }) })
})
afterAll(() => {
  delete HTMLElement.prototype.clientWidth
  HTMLCanvasElement.prototype.getContext = getContext
})

function osacRelease(name, milestones, estimatedMilestones = {}) {
  return { id: `osac-${name}`, displayName: `OSAC ${name}`, fixVersions: [name], milestones, estimatedMilestones }
}

const OSAC = [
  osacRelease('0.7', { releaseStart: '2026-12-27', ga: '2027-01-23' }, {
    planFreeze: { date: '2026-12-26', basis: 'releaseStart-1d', anchor: 'releaseStart', offsetDays: -1 },
    codeFreeze: { date: '2027-01-16', basis: 'ga-7d', anchor: 'ga', offsetDays: -7 }
  }),
  osacRelease('0.6', { releaseStart: '2026-11-29', ga: '2026-12-26' }, {
    planFreeze: { date: '2026-11-28', basis: 'releaseStart-1d', anchor: 'releaseStart', offsetDays: -1 },
    codeFreeze: { date: '2026-12-19', basis: 'ga-7d', anchor: 'ga', offsetDays: -7 }
  }),
  osacRelease('0.5', { releaseStart: '2026-11-01', ga: '2026-11-28' }),
  osacRelease('Backlog', {})
]

const FLIGHTCTL = [
  { id: 'flightctl-1.5.0', displayName: 'Flight Control 1.5.0', fixVersions: ['1.5.0'], milestones: { ga: '2027-01-20' } },
  { id: 'flightctl-1.3.3', displayName: 'Flight Control 1.3.3', fixVersions: ['1.3.3'], milestones: { ga: '2026-12-02' } }
]

async function mountTimeline(props) {
  const wrapper = mount(ReleaseTimeline, { props })
  await flushPromises()
  return wrapper
}

const card = (wrapper, releaseId, date) =>
  wrapper.find(`[data-testid="timeline-card"][data-release-id="${releaseId}"][data-date="${date}"]`)
const pointer = { setPointerCapture: () => {} }
const move = (wrapper, clientX, buttons = 1, pointerId = 1) =>
  wrapper.vm.onPointerMove({ clientX, buttons, pointerId, currentTarget: pointer })
const up = (wrapper, pointerId = 1) => wrapper.vm.onPointerUp({ pointerId })
const wheel = (wrapper, deltaY, deltaX = 0) => {
  const preventDefault = vi.fn()
  wrapper.vm.onWheel({ clientX: 600, deltaX, deltaY, preventDefault })
  return preventDefault
}

describe('ReleaseTimeline', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 2, 12))
  })
  afterEach(() => vi.useRealTimers())

  it('renders nothing without dated milestones', async () => {
    expect((await mountTimeline({ releases: [] })).find('[data-testid="release-timeline"]').exists()).toBe(false)
    const undated = await mountTimeline({ releases: [osacRelease('Backlog', {})] })
    expect(undated.find('[data-testid="release-timeline"]').exists()).toBe(false)
  })

  it('keeps same-day milestones of different releases visible and separately selectable', async () => {
    const wrapper = await mountTimeline({ releases: OSAC })
    await wrapper.setProps({ focusReleaseIds: ['osac-0.7'] })
    await flushPromises()
    const previousGa = card(wrapper, 'osac-0.6', '2026-12-26')
    const nextPlanFreeze = card(wrapper, 'osac-0.7', '2026-12-26')
    expect(previousGa.find('title').text()).toBe('OSAC 0.6 · Release Date · Dec 26, 2026')
    expect(nextPlanFreeze.text()).toContain('Plan Freeze (Est.)')

    await previousGa.find('text').trigger('click')
    await nextPlanFreeze.trigger('click')
    await wrapper.find('[data-testid="timeline-dot"]').trigger('click')
    expect(wrapper.emitted('select-release').slice(0, 2)).toEqual([['osac-0.6'], ['osac-0.7']])
    expect(wrapper.emitted('select-release')).toHaveLength(3)
  })

  it('exposes milestones beyond the card lanes through a stack on the nearest card', async () => {
    const sameDay = Array.from({ length: 6 }, (_, i) => ({ id: `r${i}`, displayName: 'Same name', milestones: { ga: '2026-12-10' } }))
    const wrapper = await mountTimeline({ releases: sameDay })
    const cards = wrapper.findAll('[data-testid="timeline-card"]')
    const stacks = wrapper.findAll('[data-testid="timeline-stack"]')
    expect(cards).toHaveLength(4)
    expect(stacks).toHaveLength(2)
    expect(wrapper.findAll('[data-testid="timeline-dot"]')).toHaveLength(6)

    const reachable = new Set(cards.map(c => c.attributes('data-release-id')))
    for (const stack of stacks) {
      await stack.trigger('click')
      const list = wrapper.find('[data-testid="timeline-stack-list"]')
      const buttons = list.findAll('button')
      expect(buttons).toHaveLength(2)
      await buttons[1].trigger('click')
      reachable.add(wrapper.emitted('select-release').at(-1)[0])
      expect(wrapper.find('[data-testid="timeline-stack-list"]').exists()).toBe(false)
    }
    expect(reachable).toEqual(new Set(sameDay.map(r => r.id)))

  })

  it('closes the stack list with Escape from its trigger or from inside, returning focus to the trigger', async () => {
    const sameDay = Array.from({ length: 6 }, (_, i) => ({ id: `r${i}`, displayName: `R${i}`, milestones: { ga: '2026-12-10' } }))
    const wrapper = mount(ReleaseTimeline, { props: { releases: sameDay }, attachTo: document.body })
    await flushPromises()
    const list = () => wrapper.find('[data-testid="timeline-stack-list"]')
    const trigger = wrapper.find('[data-testid="timeline-stack"]')

    await trigger.trigger('keydown', { key: 'Enter' })
    expect(list().exists()).toBe(true)
    await trigger.trigger('keydown', { key: 'Escape' })
    expect(list().exists()).toBe(false)

    await trigger.trigger('keydown', { key: ' ' })
    const item = list().find('button')
    item.element.focus()
    await item.trigger('keydown', { key: 'Escape' })
    expect(list().exists()).toBe(false)
    expect(document.activeElement).toBe(trigger.element)
    wrapper.unmount()
  })

  it('highlights a hovered milestone from the current layout without recomputing it', async () => {
    const wrapper = await mountTimeline({ releases: OSAC })
    const layout = wrapper.vm.layout
    await card(wrapper, 'osac-0.6', '2026-12-19').trigger('mouseover')
    const outline = () => wrapper.find('[data-testid="timeline-hover"] rect')
    const current = () => wrapper.vm.layout.cards.find(c => c.key === 'osac-0.6|2026-12-19')
    expect(Number(outline().attributes('x'))).toBe(current().left - 1)
    expect(wrapper.find('[data-testid="timeline-hover"]').text()).toBe('in 17d')
    await wrapper.find('[data-testid="timeline-dot"]').trigger('mouseover')
    await card(wrapper, 'osac-0.6', '2026-12-19').trigger('mouseover')
    expect(wrapper.vm.layout).toBe(layout)

    // A resize moves the card; the highlight follows it.
    wrapper.vm.width = 800
    await nextTick()
    expect(Number(outline().attributes('x'))).toBe(current().left - 1)

    // Zooming clears the hover rather than leaving it on a card that moved away.
    expect(wheel(wrapper, -1)).toHaveBeenCalled()
    await nextTick()
    expect(wrapper.find('[data-testid="timeline-hover"]').exists()).toBe(false)
  })

  it('captures the wheel only while it changes the zoom', async () => {
    const wrapper = await mountTimeline({ releases: OSAC })
    for (let i = 0; i < 40; i++) wheel(wrapper, 1)
    expect(wrapper.vm.visibleDays).toBe(Math.round((wrapper.vm.fullRange.max - wrapper.vm.fullRange.min) / 86400000))
    expect(wheel(wrapper, 1)).not.toHaveBeenCalled()
    expect(wheel(wrapper, -1)).toHaveBeenCalled()
    wrapper.vm.onWheel({ clientX: 10, deltaX: 0, deltaY: -1, preventDefault: () => { throw new Error('outside the plot') } })
  })

  it('leaves sideways and zero-delta wheel events to the page', async () => {
    const wrapper = await mountTimeline({ releases: OSAC })
    const before = wrapper.vm.xRange
    expect(wheel(wrapper, 0)).not.toHaveBeenCalled()
    expect(wheel(wrapper, -2, 30)).not.toHaveBeenCalled()
    expect(wheel(wrapper, 0, -30)).not.toHaveBeenCalled()
    expect(wrapper.vm.xRange).toEqual(before)
    expect(wheel(wrapper, -30, 2)).toHaveBeenCalled()
  })

  it('does not pan after the button was released outside the plot before a drag started', async () => {
    const wrapper = await mountTimeline({ releases: OSAC })
    const before = wrapper.vm.xRange
    wrapper.vm.onPointerDown({ button: 0, clientX: 500, pointerId: 1 })
    move(wrapper, 502)
    // The pointerup happened outside the plot and never arrived.
    move(wrapper, 600, 0)
    move(wrapper, 700, 0)
    expect(wrapper.vm.xRange).toEqual(before)
    expect(wrapper.vm.isZoomed).toBe(false)
    await card(wrapper, 'osac-0.6', '2026-12-19').trigger('click')
    expect(wrapper.emitted('select-release')).toEqual([['osac-0.6']])
  })

  it('pans by dragging without selecting, and resets the zoom', async () => {
    const wrapper = await mountTimeline({ releases: OSAC })
    const target = card(wrapper, 'osac-0.6', '2026-12-19')
    const before = wrapper.vm.xRange
    wrapper.vm.onPointerDown({ button: 0, clientX: 500, pointerId: 1 })
    move(wrapper, 560)
    up(wrapper)
    await target.trigger('click')
    expect(wrapper.emitted('select-release')).toBeUndefined()
    expect(wrapper.vm.xRange.min).toBeLessThan(before.min)
    expect(wrapper.vm.xRange.max - wrapper.vm.xRange.min).toBe(before.max - before.min)

    wrapper.vm.resetZoom()
    expect(wrapper.vm.xRange).toEqual(before)
    // A press without movement is still a click.
    wrapper.vm.onPointerDown({ button: 0, clientX: 500, pointerId: 1 })
    move(wrapper, 502)
    up(wrapper)
    await card(wrapper, 'osac-0.6', '2026-12-19').trigger('click')
    expect(wrapper.emitted('select-release')).toEqual([['osac-0.6']])
  })

  it('fits a focused release only when none of its milestones are laid out', async () => {
    const edge = { id: 'edge', displayName: 'Edge', milestones: { ga: '2026-12-22' } }
    const later = { id: 'later', displayName: 'Later', milestones: { ga: '2027-02-01' } }
    const wrapper = await mountTimeline({ releases: [edge, later] })
    expect(card(wrapper, 'edge', '2026-12-22').exists()).toBe(true)

    await wrapper.setProps({ focusReleaseIds: ['edge'] })
    await flushPromises()
    expect(wrapper.vm.isZoomed).toBe(false)

    await wrapper.setProps({ focusReleaseIds: ['later'] })
    await flushPromises()
    expect(wrapper.vm.isZoomed).toBe(true)
    expect(card(wrapper, 'later', '2027-02-01').exists()).toBe(true)
  })

  it('fits a release that is already focused when the timeline mounts', async () => {
    const edge = { id: 'edge', displayName: 'Edge', milestones: { ga: '2026-12-22' } }
    const later = { id: 'later', displayName: 'Later', milestones: { ga: '2027-02-01' } }
    const wrapper = await mountTimeline({ releases: [edge, later], focusReleaseIds: ['later'] })
    expect(wrapper.vm.isZoomed).toBe(true)
    expect(card(wrapper, 'later', '2027-02-01').exists()).toBe(true)

    const visible = await mountTimeline({ releases: [edge, later], focusReleaseIds: ['edge'] })
    expect(visible.vm.isZoomed).toBe(false)
  })

  it('keeps a pan with the pointer that started it', async () => {
    const wrapper = await mountTimeline({ releases: OSAC })
    const before = wrapper.vm.xRange
    wrapper.vm.onPointerDown({ button: 0, clientX: 500, pointerId: 1 })
    wrapper.vm.onPointerDown({ button: 0, clientX: 900, pointerId: 2 })
    move(wrapper, 900, 1, 2)
    expect(wrapper.vm.isZoomed).toBe(false)

    move(wrapper, 560)
    const panned = wrapper.vm.xRange
    expect(panned.min).toBeLessThan(before.min)
    up(wrapper, 2)
    move(wrapper, 580)
    expect(wrapper.vm.dragging).toBe(true)
    expect(wrapper.vm.xRange.min).toBeLessThan(panned.min)

    up(wrapper, 1)
    expect(wrapper.vm.dragging).toBe(false)
    await card(wrapper, 'osac-0.6', '2026-12-19').trigger('click')
    expect(wrapper.emitted('select-release')).toBeUndefined()
  })

  it('lets a repeated pointerdown from the same pointer replace a drag whose release was missed', async () => {
    const wrapper = await mountTimeline({ releases: OSAC })
    wrapper.vm.onPointerDown({ button: 0, clientX: 500, pointerId: 1 })
    wrapper.vm.onPointerDown({ button: 0, clientX: 300, pointerId: 1 })
    move(wrapper, 360)
    expect(wrapper.vm.dragging).toBe(true)
    up(wrapper)
    wrapper.vm.resetZoom()

    wrapper.vm.onPointerDown({ button: 0, clientX: 300, pointerId: 1 })
    move(wrapper, 302)
    up(wrapper)
    await card(wrapper, 'osac-0.6', '2026-12-19').trigger('click')
    expect(wrapper.emitted('select-release')).toEqual([['osac-0.6']])
  })

  it('ignores wheel zoom while a drag is held, so the next move does not undo it', async () => {
    const wrapper = await mountTimeline({ releases: OSAC })
    wrapper.vm.onPointerDown({ button: 0, clientX: 500, pointerId: 1 })
    move(wrapper, 560)
    const panned = wrapper.vm.xRange
    expect(wheel(wrapper, -1)).not.toHaveBeenCalled()
    expect(wrapper.vm.xRange).toEqual(panned)
    up(wrapper)
    expect(wheel(wrapper, -1)).toHaveBeenCalled()
  })

  it('keeps a card wider than the plot inside it, truncating its text but not its tooltip', async () => {
    const long = 'Very long release name '.repeat(80)
    const wrapper = await mountTimeline({ releases: [{ id: 'long', displayName: long, milestones: { ga: '2026-12-10' } }] })
    const group = card(wrapper, 'long', '2026-12-10')
    expect(Number(group.find('rect').attributes('width'))).toBeLessThanOrEqual(1200)
    const lines = group.findAll('text').map(t => t.text())
    expect(lines[0].endsWith('\u2026')).toBe(true)
    expect(lines[1]).toBe('Release Date')
    expect(group.find('title').text()).toContain(long)
  })

  it('draws estimated milestones dashed with an Est. label, a rule tooltip and a legend', async () => {
    const wrapper = await mountTimeline({ releases: OSAC })
    const estimated = card(wrapper, 'osac-0.6', '2026-12-19')
    expect(estimated.text()).toContain('Code Freeze (Est.)')
    expect(estimated.find('title').text()).toBe('OSAC 0.6 · Code Freeze (Est.) · Dec 19, 2026\nEstimated: GA − 7d')
    expect(estimated.find('rect[stroke-dasharray="3 3"]').exists()).toBe(true)
    expect(card(wrapper, 'osac-0.6', '2026-11-29').find('[stroke-dasharray]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="timeline-estimated-legend"]').exists()).toBe(true)
  })

  it('shows no estimates, legend or dashes for a project without them', async () => {
    const wrapper = await mountTimeline({ releases: FLIGHTCTL })
    expect(wrapper.findAll('[data-testid="timeline-card"]').length).toBeGreaterThan(0)
    expect(wrapper.text()).not.toContain('Est.')
    expect(wrapper.find('[data-testid="timeline-card"] [stroke-dasharray]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="timeline-estimated-legend"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('flightctl')
    expect(wrapper.find('[data-testid="timeline-today"]').text()).toBe('YOU ARE HEREFlight Control 1.3.3Release Date today')
  })

  it('keeps past milestones of every release it is given', async () => {
    const wrapper = await mountTimeline({ releases: OSAC })
    expect(card(wrapper, 'osac-0.6', '2026-11-29').exists()).toBe(true)
    await wrapper.find('input[type="checkbox"]').setValue(false)
    expect(wrapper.findAll('[data-testid="timeline-distance"]')).toHaveLength(0)
  })
})
