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

// Mirrors Chart.js geometry for the component's own scales and layout padding.
function makeTimelineChart(wrapper, ctx, width) {
  const range = wrapper.vm.xRange
  const yScale = wrapper.vm.chartOptions.scales.y
  const left = 70
  const right = width - 40
  const top = 20
  const bottom = 430
  const span = range.max - range.min || 1
  return {
    ctx,
    canvas: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
    draw: () => {},
    chartArea: { left, right, top, bottom },
    scales: {
      x: {
        getPixelForValue: value => left + ((value - range.min) / span) * (right - left),
        getValueForPixel: pixel => range.min + ((pixel - left) / (right - left)) * span
      },
      y: { getPixelForValue: value => bottom - ((value - yScale.min) / (yScale.max - yScale.min)) * (bottom - top) }
    }
  }
}

function draw(wrapper, width = 1200) {
  const ctx = makeCanvasContext()
  const chart = makeTimelineChart(wrapper, ctx, width)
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

function overlappingCards(wrapper) {
  const boxes = wrapper.vm._cardHitBoxes
  const pairs = []
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]
      const b = boxes[j]
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) {
        pairs.push([a.nd.key, b.nd.key])
      }
    }
  }
  return pairs
}

// Every visible card's stem rises from its own date and meets the card inside its edges.
function expectCardsOnTheirDates(wrapper, chart) {
  for (const card of wrapper.vm._cardHitBoxes) {
    const stem = wrapper.vm._stemHitBoxes.find(s => s.nd === card.nd)
    const stemX = stem.x + stem.w / 2
    const [y, m, d] = card.nd.date.split('-').map(Number)
    expect(stemX).toBeCloseTo(chart.scales.x.getPixelForValue(new Date(y, m - 1, d).getTime()), 6)
    expect(stemX).toBeGreaterThan(card.x)
    expect(stemX).toBeLessThan(card.x + card.w)
    if (stem.above) expect(stem.y).toBeLessThanOrEqual(card.y + card.h)
    else expect(stem.y + stem.h).toBeGreaterThanOrEqual(card.y)
  }
}

function expectReadableLayout(wrapper, width) {
  const { chart } = draw(wrapper, width)
  expect(wrapper.vm._cardHitBoxes.length).toBeGreaterThan(0)
  expect(overlappingCards(wrapper)).toEqual([])
  expectCardsOnTheirDates(wrapper, chart)
  return chart
}

function zoomOutFully(wrapper) {
  for (let i = 0; i < 30 && wrapper.vm.visibleDays < 180; i++) {
    wrapper.vm.onWheel({ clientX: 600, deltaY: 1, preventDefault: () => {} })
  }
  expect(wrapper.vm.visibleDays).toBe(180)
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

// Back-to-back four-week releases with the OSAC freeze offsets, long enough to zoom out fully.
function cadenceRelease(name, releaseStart, planFreeze, codeFreeze, ga) {
  return osacRelease(name, { releaseStart, ga }, {
    planFreeze: { date: planFreeze, basis: 'releaseStart-1d', anchor: 'releaseStart', offsetDays: -1 },
    codeFreeze: { date: codeFreeze, basis: 'ga-7d', anchor: 'ga', offsetDays: -7 }
  })
}

const OSAC_CADENCE = [
  cadenceRelease('1.0', '2027-03-21', '2027-03-20', '2027-04-10', '2027-04-17'),
  cadenceRelease('0.9', '2027-02-21', '2027-02-20', '2027-03-13', '2027-03-20'),
  cadenceRelease('0.8', '2027-01-24', '2027-01-23', '2027-02-13', '2027-02-20'),
  ...OSAC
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

  it('keeps cards apart and on their dates across zoom, pan, reset and resize', () => {
    const wrapper = mount(ReleaseTimeline, { props: { releases: OSAC_CADENCE } })
    const layout = () => wrapper.vm._cardHitBoxes.map(b => [b.nd.key, b.x, b.y]).sort()

    expectReadableLayout(wrapper)
    // Plan Freeze is estimated one day before Release Start, so the pair collides at any zoom.
    expect(cardFor(wrapper, 'osac-0.6', '2026-11-28').y).not.toBe(cardFor(wrapper, 'osac-0.6', '2026-11-29').y)
    const defaultLayout = layout()

    zoomOutFully(wrapper)
    const chart = expectReadableLayout(wrapper)
    expect(cardFor(wrapper, 'osac-0.6', '2026-12-26')).toBeDefined()
    expectReadableLayout(wrapper, 900)

    const target = pointerTarget(chart)
    const zoomedMin = wrapper.vm.xRange.min
    wrapper.vm.onPointerDown({ button: 0, clientX: 600, pointerId: 1, currentTarget: target })
    wrapper.vm.onPointerMove({ clientX: 420, currentTarget: target })
    wrapper.vm.onPointerUp({ currentTarget: target })
    expect(wrapper.vm.xRange.min).not.toBe(zoomedMin)
    expectReadableLayout(wrapper)

    wrapper.vm.resetZoom()
    expectReadableLayout(wrapper)
    expect(layout()).toEqual(defaultLayout)
    expectReadableLayout(wrapper, 700)
  })

  it('staggers same-day milestones of releases on the same side and keeps each selectable', () => {
    const releases = [
      { id: 'a', displayName: 'Alpha', milestones: { releaseStart: '2026-11-20', ga: '2026-12-10' } },
      { id: 'b', displayName: 'Beta', milestones: { releaseStart: '2026-11-25', ga: '2026-12-12' } },
      { id: 'c', displayName: 'Gamma', milestones: { releaseStart: '2026-11-30', ga: '2026-12-10' } }
    ]
    const wrapper = mount(ReleaseTimeline, { props: { releases } })
    const chart = expectReadableLayout(wrapper)
    const alpha = cardFor(wrapper, 'a', '2026-12-10')
    const gamma = cardFor(wrapper, 'c', '2026-12-10')
    expect(alpha.x).toBe(gamma.x)
    expect(alpha.y).not.toBe(gamma.y)
    for (const box of [alpha, gamma]) {
      wrapper.vm.onCanvasClick({ clientX: box.x + box.w / 2, clientY: box.y + box.h / 2, currentTarget: pointerTarget(chart) })
    }
    expect(wrapper.emitted('select-release')).toEqual([['a'], ['c']])
  })

  it('identifies releases by id, so shared display names and look-alike ids stay separate', () => {
    const releases = [
      { id: 'p-1.0', displayName: 'Same', milestones: { releaseStart: '2026-11-25', ga: '2026-12-10' } },
      { id: 'p-1.0-a', displayName: 'Same', milestones: { releaseStart: '2026-11-28', ga: '2026-12-12' } },
      { id: 'p-1.0-b', displayName: 'Same', milestones: { releaseStart: '2026-12-01', ga: '2026-12-14' } }
    ]
    const wrapper = mount(ReleaseTimeline, { props: { releases } })
    const chart = expectReadableLayout(wrapper)
    const keys = wrapper.vm._cardHitBoxes.map(box => box.nd.key)
    expect(new Set(keys).size).toBe(6)
    const rowKeys = Object.keys(wrapper.vm.stableCycleRowMap)
    expect(rowKeys).toHaveLength(3)
    for (const box of wrapper.vm._cardHitBoxes.filter(b => b.nd.date > '2026-12-05')) {
      wrapper.vm.onCanvasClick({ clientX: box.x + box.w / 2, clientY: box.y + box.h / 2, currentTarget: pointerTarget(chart) })
    }
    expect(wrapper.emitted('select-release').map(e => e[0]).sort()).toEqual(['p-1.0', 'p-1.0-a', 'p-1.0-b'])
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
