import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

// jsdom has no layout engine for Chart.js; tests drive the timeline plugin
// directly with a recording 2D context instead of rendering pixels.
vi.mock('vue-chartjs', () => ({
  Scatter: { name: 'Scatter', props: ['data', 'options', 'plugins'], render: () => null }
}))

import ReleaseTimeline from '../../client/components/ReleaseTimeline.vue'

function makeCanvasContext() {
  const ctx = {
    canvas: { width: 1200, height: 450 },
    fillTextCalls: [],
    lineDashCalls: [],
    measureText: text => ({ width: String(text).length * 7 }),
    createLinearGradient: () => ({ addColorStop: () => {} })
  }
  for (const name of ['save', 'restore', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'quadraticCurveTo',
    'stroke', 'fill', 'fillRect', 'strokeRect', 'arc', 'rect', 'clip']) {
    ctx[name] = () => {}
  }
  ctx.fillText = (text, x, y) => ctx.fillTextCalls.push({ text, x, y })
  ctx.setLineDash = dash => ctx.lineDashCalls.push(dash.join(','))
  return ctx
}

function makeTimelineChart(wrapper, ctx) {
  const range = wrapper.vm.xRange
  const left = 80
  const right = 1120
  const span = range.max - range.min || 1
  return {
    ctx,
    canvas: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
    draw: () => {},
    chartArea: { left, right, top: 10, bottom: 440 },
    scales: {
      x: {
        getPixelForValue: value => left + ((value - range.min) / span) * (right - left),
        getValueForPixel: pixel => range.min + ((pixel - left) / (right - left)) * span
      },
      y: { getPixelForValue: value => (value === 0 ? 300 : value * 100) }
    }
  }
}

function draw(wrapper) {
  const ctx = makeCanvasContext()
  const chart = makeTimelineChart(wrapper, ctx)
  wrapper.vm.timelinePlugin.beforeDatasetsDraw(chart)
  wrapper.vm.timelinePlugin.afterDraw(chart)
  return { ctx, chart }
}

function pointerTarget(chart) {
  return { querySelector: () => chart.canvas, style: {}, setPointerCapture: () => {} }
}

function cardFor(wrapper, releaseId, date) {
  return wrapper.vm._cardHitBoxes.find(box => box.nd.groupId === releaseId && box.nd.date === date)
}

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

describe('ReleaseTimeline', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 2, 12))
  })
  afterEach(() => vi.useRealTimers())

  it('renders nothing without dated milestones', () => {
    expect(mount(ReleaseTimeline, { props: { releases: [] } }).find('[data-testid="release-timeline"]').exists()).toBe(false)
    const undated = mount(ReleaseTimeline, { props: { releases: [osacRelease('Backlog', {})] } })
    expect(undated.find('[data-testid="release-timeline"]').exists()).toBe(false)
  })

  it('keeps overlapping milestones of different releases visible and separately selectable', async () => {
    const hadDark = document.documentElement.classList.contains('dark')
    document.documentElement.classList.add('dark')
    try {
      const wrapper = mount(ReleaseTimeline, { props: { releases: OSAC } })
      await wrapper.setProps({ focusReleaseIds: ['osac-0.7'] })
      await flushPromises()
      const { chart } = draw(wrapper)

      const previousGa = cardFor(wrapper, 'osac-0.6', '2026-12-26')
      const nextPlanFreeze = cardFor(wrapper, 'osac-0.7', '2026-12-26')
      expect(previousGa.nd.msLabel).toBe('Release Date')
      expect(nextPlanFreeze.nd.msLabel).toBe('Plan Freeze (Est.)')
      expect(previousGa.y).not.toBe(nextPlanFreeze.y)

      for (const box of [previousGa, nextPlanFreeze]) {
        wrapper.vm.onCanvasClick({ clientX: box.x + box.w / 2, clientY: box.y + box.h / 2, currentTarget: pointerTarget(chart) })
      }
      expect(wrapper.emitted('select-release')).toEqual([['osac-0.6'], ['osac-0.7']])
    } finally {
      if (!hadDark) document.documentElement.classList.remove('dark')
    }
  })

  it('draws estimated milestones dashed with an Est. label and a rule tooltip', async () => {
    const wrapper = mount(ReleaseTimeline, { props: { releases: OSAC } })
    const { ctx, chart } = draw(wrapper)
    const texts = ctx.fillTextCalls.map(call => call.text)
    expect(texts).toContain('Code Freeze (Est.)')
    expect(texts).toContain('Release Start')
    expect(ctx.lineDashCalls).toContain('3,3')

    const estimatedCard = cardFor(wrapper, 'osac-0.6', '2026-12-19')
    wrapper.vm.onCardHover({
      clientX: estimatedCard.x + estimatedCard.w / 2,
      clientY: estimatedCard.y + estimatedCard.h / 2,
      currentTarget: pointerTarget(chart)
    })
    await flushPromises()
    expect(wrapper.find('[title]').attributes('title'))
      .toBe('OSAC 0.6 · Code Freeze (Est.) · Dec 19, 2026\nEstimated: GA − 7d')
    expect(wrapper.find('[data-testid="timeline-estimated-legend"]').exists()).toBe(true)
  })

  it('shows no estimates, legend or dashes for a project without them', () => {
    const wrapper = mount(ReleaseTimeline, { props: { releases: FLIGHTCTL } })
    const { ctx } = draw(wrapper)
    expect(ctx.fillTextCalls.map(call => call.text).join(' ')).not.toContain('Est.')
    expect(ctx.lineDashCalls).not.toContain('3,3')
    expect(wrapper.find('[data-testid="timeline-estimated-legend"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('flightctl')
  })

  it('does not select a release at the end of a drag', () => {
    const wrapper = mount(ReleaseTimeline, { props: { releases: OSAC } })
    const { chart } = draw(wrapper)
    const card = cardFor(wrapper, 'osac-0.6', '2026-12-19')
    const target = pointerTarget(chart)
    wrapper.vm.onPointerDown({ button: 0, clientX: 500, pointerId: 1, currentTarget: target })
    wrapper.vm.onPointerMove({ clientX: 560, currentTarget: target })
    wrapper.vm.onPointerUp({ currentTarget: target })
    wrapper.vm.onCanvasClick({ clientX: card.x + card.w / 2, clientY: card.y + card.h / 2, currentTarget: target })
    expect(wrapper.emitted('select-release')).toBeUndefined()
    expect(wrapper.vm.isZoomed).toBe(true)
  })

  it('hides past milestones when asked and resets zoom', async () => {
    const wrapper = mount(ReleaseTimeline, { props: { releases: OSAC } })
    expect(wrapper.vm.nodes.some(n => n.date === '2026-11-28')).toBe(true)
    draw(wrapper)
    wrapper.vm.onWheel({ clientX: 600, deltaY: -1, preventDefault: () => {} })
    expect(wrapper.vm.isZoomed).toBe(true)
    await wrapper.setProps({ hidePast: true })
    expect(wrapper.vm.isZoomed).toBe(false)
    expect(wrapper.vm.nodes.every(n => n.date >= '2026-12-02')).toBe(true)
  })
})
