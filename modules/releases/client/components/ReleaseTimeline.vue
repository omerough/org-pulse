<script setup>
import { computed, ref, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { todayMidnight } from '../utils/releaseSchedule.js'
import { buildTimelineNodes, releaseSides } from './timeline-model.js'
import {
  CARD_FONTS, CARD_LINE_H, CARD_PAD, DISTANCE_FONT_PX, TICK_FONT_PX, TICK_LABEL_Y, TICK_WEEK_Y, TIMELINE_HEIGHT,
  TODAY_LABEL_H, TODAY_LABEL_TOP, layoutTimeline, truncateText
} from './timeline-layout.js'
import {
  DAY_MS, clampRange, computeDefaultRange, computeFocusRange, computeFullRange, computePanRange, computeWheelRange
} from './timeline-range.js'

const props = defineProps({
  releases: { type: Array, required: true },
  // Release ids to bring into view when none of their milestones are visible.
  focusReleaseIds: { type: Array, default: function () { return [] } }
})

const emit = defineEmits(['select-release'])

var FONT = 'Inter var, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif'
// Generic product palette, assigned by sorted product key.
var PRODUCT_PALETTE = ['#3b82f6', '#8b5cf6', '#f59e0b', '#ec4899', '#06b6d4', '#64748b']
var HISTORY_DAYS = 30
var DEFAULT_WINDOW_DAYS = 29
var DEFAULT_PAST_DAYS = 9
var MIN_VISIBLE_DAYS = 2
var MAX_VISIBLE_DAYS = 180
var FOCUS_PADS = { left: 7, right: 3 }
var DOT_R = 4
var DOT_HALO_R = 7.5
var DOT_HIT_R = 10
var STEM_HIT_W = 12
var TODAY_LINE_HALF = 70
var TODAY_LINE_GAP = 17.5
var DRAG_THRESHOLD = 4
var STACK_POPOVER_W = 240

// Card widths must be known before layout, so text is measured with a canvas
// context in the same font the SVG uses.
var measureContext
var textWidths = new Map()
function measureText(text, px, bold) {
  var font = (bold ? 'bold ' : '') + px + 'px ' + FONT
  var cacheKey = font + '|' + text
  if (!textWidths.has(cacheKey)) {
    if (measureContext === undefined) measureContext = document.createElement('canvas').getContext('2d') || null
    var width = text.length * px * 0.6
    if (measureContext) {
      measureContext.font = font
      width = measureContext.measureText(text).width
    }
    textWidths.set(cacheKey, width)
  }
  return textWidths.get(cacheKey)
}

var nodes = computed(function () { return buildTimelineNodes(props.releases) })
var nodeByKey = computed(function () {
  var map = {}
  nodes.value.forEach(function (node) { map[node.key] = node })
  return map
})
var sides = computed(function () { return releaseSides(nodes.value) })
var products = computed(function () {
  return Array.from(new Set(nodes.value.map(function (node) { return node.product }))).sort()
})
var hasEstimates = computed(function () { return nodes.value.some(function (node) { return node.parts.some(function (p) { return p.basis === 'estimated' }) }) })

function productHex(product) {
  return PRODUCT_PALETTE[Math.max(0, products.value.indexOf(product)) % PRODUCT_PALETTE.length]
}

var cardWidths = computed(function () {
  var widths = {}
  nodes.value.forEach(function (node) {
    var texts = [node.groupLabel, node.msLabel, node.dateLabel]
    widths[node.key] = Math.max.apply(null, texts.map(function (text, i) {
      return measureText(text, CARD_FONTS[i].px, CARD_FONTS[i].bold)
    })) + 2 * CARD_PAD
  })
  return widths
})

// Cards are capped at the plot width, so an over-long line is cut short here;
// the card's tooltip keeps the full text.
function cardLine(card, index) {
  var node = card.node
  var font = CARD_FONTS[index]
  return truncateText([node.groupLabel, node.msLabel, node.dateLabel][index], card.w - 2 * CARD_PAD, font.px, font.bold, measureText)
}

var todayLabel = computed(function () {
  var next = nodes.value.find(function (node) { return node.days >= 0 })
  var lines = [{ text: 'YOU ARE HERE', px: 11, bold: true, dy: 5 }]
  if (next) {
    lines.push({ text: next.groupLabel, px: 10, dy: 18 })
    lines.push({ text: next.msLabel + ' ' + (next.days === 0 ? 'today' : 'in ' + next.days + 'd'), px: 10, dy: 30 })
  }
  var w = Math.max.apply(null, lines.map(function (line) { return measureText(line.text, line.px, line.bold) })) + 12
  return { lines: lines, w: w, h: next ? TODAY_LABEL_H : 16 }
})

// ── Size ──
var plotEl = ref(null)
var width = ref(0)
var resizeObserver = null
function updateWidth() { width.value = plotEl.value ? plotEl.value.clientWidth : 0 }
watch(plotEl, function (el) {
  if (resizeObserver) resizeObserver.disconnect()
  resizeObserver = null
  updateWidth()
  if (el && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(updateWidth)
    resizeObserver.observe(el)
  }
}, { flush: 'post' })
onUnmounted(function () { if (resizeObserver) resizeObserver.disconnect() })

// ── Range ──
var zoom = ref(null)
var showDistances = ref(true)
var fullRange = computed(function () {
  return computeFullRange(nodes.value, todayMidnight().getTime(), HISTORY_DAYS)
})
var defaultRange = computed(function () {
  return computeDefaultRange(fullRange.value, todayMidnight().getTime(), DEFAULT_WINDOW_DAYS, DEFAULT_PAST_DAYS)
})
var xRange = computed(function () { return zoom.value ? clampRange(zoom.value, fullRange.value) : defaultRange.value })
var visibleDays = computed(function () { return Math.round((xRange.value.max - xRange.value.min) / DAY_MS) })
var isZoomed = computed(function () { return zoom.value !== null })
function resetZoom() { zoom.value = null }

var layout = computed(function () {
  if (width.value <= 0) return null
  return layoutTimeline(nodes.value, {
    range: xRange.value,
    width: width.value,
    height: TIMELINE_HEIGHT,
    todayTs: todayMidnight().getTime(),
    sides: sides.value,
    cardWidths: cardWidths.value,
    measure: measureText,
    showDistances: showDistances.value
  })
})

// ── Focus ──
// Visible means laid out (as a card or in a stack), the same rule the renderer uses.
function focusIsVisible() {
  var ids = props.focusReleaseIds
  return !!layout.value && layout.value.dots.some(function (dot) { return ids.includes(dot.node.groupId) })
}

function fitToFocus() {
  var ids = props.focusReleaseIds
  var timestamps = nodes.value.filter(function (node) { return ids.includes(node.groupId) }).map(function (node) { return node.ts })
  var range = computeFocusRange(timestamps, todayMidnight().getTime(), fullRange.value, FOCUS_PADS)
  if (range) zoom.value = range
}

function fitIfFocusHidden() {
  if (props.focusReleaseIds.length && !focusIsVisible()) fitToFocus()
}

// Fit only when none of the focused milestones are visible; clearing the focus
// keeps the current view. Runs after the flush so nodes and layout are current.
watch(function () { return props.focusReleaseIds.join(',') }, function (val) {
  if (!val) return
  nextTick(fitIfFocusHidden)
})

// A timeline mounted with a focus already set fits once the plot has a width.
onMounted(function () {
  if (layout.value) { fitIfFocusHidden(); return }
  var stop = watch(layout, function (ready) {
    if (!ready) return
    stop()
    fitIfFocusHidden()
  })
})

// ── Interaction ──
var hoveredKey = ref(null)
var openStackKey = ref(null)
var dragging = ref(false)
var drag = null
var suppressClick = false

function plotX(event) { return event.clientX - plotEl.value.getBoundingClientRect().left }

function inPlot(event) {
  var l = layout.value
  if (!l) return false
  var x = plotX(event)
  return x >= l.plotLeft && x <= l.plotRight
}

function clearTransientState() {
  hoveredKey.value = null
  openStackKey.value = null
}

// Only vertical scrolling zooms, and the wheel is captured only when it changes
// the zoom, so the page keeps scrolling sideways and at the limits.
function onWheel(event) {
  // A pan in progress would overwrite the zoom on its next move.
  if (drag || Math.abs(event.deltaY) <= Math.abs(event.deltaX || 0) || !inPlot(event)) return
  var l = layout.value
  var range = xRange.value
  var pivot = range.min + ((plotX(event) - l.plotLeft) / (l.plotRight - l.plotLeft)) * (range.max - range.min)
  var next = computeWheelRange(range, fullRange.value, pivot, event.deltaY < 0, {
    minSpan: MIN_VISIBLE_DAYS * DAY_MS,
    maxSpan: MAX_VISIBLE_DAYS * DAY_MS
  })
  if (next.min === range.min && next.max === range.max) return
  event.preventDefault()
  clearTransientState()
  zoom.value = next
}

// A drag belongs to the pointer that started it. A second pointer is ignored; a
// repeated pointerdown from the same pointer means the release was missed.
function onPointerDown(event) {
  if (drag && event.pointerId !== drag.pointerId) return
  suppressClick = false
  if (event.button !== 0 || !inPlot(event)) return
  drag = { clientX: event.clientX, range: xRange.value, pointerId: event.pointerId }
}

function onPointerMove(event) {
  if (!drag || event.pointerId !== drag.pointerId) return
  // Before capture, a release outside the plot never reaches it; trust the live button state.
  if (!(event.buttons & 1)) { endDrag(); return }
  var dx = event.clientX - drag.clientX
  if (!dragging.value) {
    if (Math.abs(dx) <= DRAG_THRESHOLD) return
    dragging.value = true
    clearTransientState()
    // Capture only once a drag starts, so a plain click still targets the element under the pointer.
    if (event.currentTarget.setPointerCapture) event.currentTarget.setPointerCapture(drag.pointerId)
  }
  var l = layout.value
  zoom.value = computePanRange(drag.range, dx, l.plotRight - l.plotLeft, fullRange.value)
}

function endDrag() {
  suppressClick = dragging.value
  drag = null
  dragging.value = false
}

function onPointerUp(event) {
  if (drag && event.pointerId !== drag.pointerId) return
  endDrag()
}

function closestAttr(event, name) {
  var el = event.target && event.target.closest ? event.target.closest('[' + name + ']') : null
  return el ? el.getAttribute(name) : null
}

function onMouseOver(event) {
  if (!dragging.value) hoveredKey.value = closestAttr(event, 'data-node')
}

function toggleStack(key) {
  openStackKey.value = openStackKey.value === key ? null : key
}

function onClick(event) {
  if (suppressClick) return
  var stackKey = closestAttr(event, 'data-stack')
  if (stackKey) { toggleStack(stackKey); return }
  openStackKey.value = null
  var node = nodeByKey.value[closestAttr(event, 'data-node')]
  if (node) emit('select-release', node.groupId)
}

// Escape closes the stack list from its trigger or from inside it; focus inside
// the list returns to the trigger instead of being lost with the list.
var stackListEl = ref(null)
function onEscape(event) {
  var key = openStackKey.value
  if (!key) return
  openStackKey.value = null
  if (!stackListEl.value || !stackListEl.value.contains(event.target)) return
  var trigger = Array.from(plotEl.value.querySelectorAll('[data-stack]')).find(function (el) {
    return el.getAttribute('data-stack') === key
  })
  if (trigger) trigger.focus()
}

function selectFromStack(node) {
  openStackKey.value = null
  emit('select-release', node.groupId)
}

// ── Derived render state ──
var hovered = computed(function () {
  var l = layout.value
  var key = hoveredKey.value
  var dot = l && key ? l.dots.find(function (d) { return d.key === key }) : null
  if (!dot) return null
  var card = dot.cardKey === key ? l.cards.find(function (c) { return c.key === key }) : null
  var badge = null
  if (card) {
    var days = dot.node.days
    var text = days === 0 ? 'today' : days > 0 ? 'in ' + days + 'd' : Math.abs(days) + 'd ago'
    var w = measureText(text, 10, true) + 8
    badge = {
      text: text,
      w: w,
      x: Math.min(Math.max(card.left - w / 2, l.plotLeft), l.plotRight - w),
      y: Math.max(card.top - 8, l.top)
    }
  }
  return { dot: dot, card: card, badge: badge, color: productHex(dot.node.product) }
})

var stackPills = computed(function () {
  var l = layout.value
  if (!l) return []
  return l.cards.filter(function (card) { return card.stack.length }).map(function (card) {
    var text = '+' + card.stack.length
    var w = measureText(text, 10, true) + 10
    return {
      key: card.key,
      text: text,
      w: w,
      x: Math.min(card.left + card.w - w / 2, l.width - w),
      y: card.top - 8,
      label: [card.stack.length + ' more here:'].concat(card.stack.map(function (node) { return node.title.split('\n')[0] })).join('\n')
    }
  })
})

var openStack = computed(function () {
  var l = layout.value
  var card = l && openStackKey.value ? l.cards.find(function (c) { return c.key === openStackKey.value }) : null
  if (!card || !card.stack.length) return null
  var style = { left: Math.min(Math.max(card.left, 0), Math.max(0, l.width - STACK_POPOVER_W)) + 'px', width: STACK_POPOVER_W + 'px' }
  if (card.above) style.top = (card.top + card.h + 4) + 'px'
  else style.bottom = (TIMELINE_HEIGHT - card.top + 4) + 'px'
  return { nodes: [card.node].concat(card.stack), style: style }
})

var cursor = computed(function () {
  if (dragging.value) return 'grabbing'
  return hoveredKey.value ? 'pointer' : 'grab'
})

function distancePath(seg) {
  var y = seg.y
  var line = seg.label
    ? 'M' + seg.left + ' ' + y + 'H' + (seg.labelX - seg.gap) + 'M' + (seg.labelX + seg.gap) + ' ' + y + 'H' + seg.right
    : 'M' + seg.left + ' ' + y + 'H' + seg.right
  return line +
    'M' + (seg.left + 4) + ' ' + (y - 2) + 'L' + seg.left + ' ' + y + 'L' + (seg.left + 4) + ' ' + (y + 2) +
    'M' + (seg.right - 4) + ' ' + (y - 2) + 'L' + seg.right + ' ' + y + 'L' + (seg.right - 4) + ' ' + (y + 2)
}
</script>

<template>
  <div v-if="nodes.length" class="mb-6" data-testid="release-timeline">
    <div class="bg-white dark:bg-gray-800 border border-gray-200
                dark:border-gray-700 rounded-lg shadow-sm p-4">
      <div class="flex items-center justify-end gap-3 mb-1">
        <label class="flex items-center gap-1.5 text-[10px] text-gray-400 dark:text-gray-500 cursor-pointer select-none">
          <input type="checkbox" v-model="showDistances" class="rounded border-gray-300 dark:border-gray-600 text-primary-600 focus:ring-primary-500 w-3 h-3" />
          Distances
        </label>
        <span class="text-[10px] text-gray-400 dark:text-gray-500">
          Scroll to zoom · Drag to pan · Click a card to find it in the table · 30-day history
        </span>
        <button
          v-if="isZoomed"
          @click="resetZoom"
          class="text-xs text-primary-600 dark:text-primary-400 hover:underline transition-colors"
        >Reset zoom</button>
      </div>
      <div
        ref="plotEl"
        class="relative select-none"
        :style="{ height: TIMELINE_HEIGHT + 'px', cursor: cursor }"
        @wheel="onWheel"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
        @mouseover="onMouseOver"
        @mouseleave="hoveredKey = null"
        @click="onClick"
        @keydown.esc="onEscape"
      >
        <p class="sr-only">Visual timeline only; the schedule table lists the same milestones.</p>
        <svg
          v-if="layout"
          :width="layout.width"
          :height="TIMELINE_HEIGHT"
          class="block"
          :style="{ fontFamily: FONT }"
          data-testid="timeline-svg"
        >
          <g class="pointer-events-none">
            <template v-for="tick in layout.ticks" :key="tick.key">
              <line
                :x1="tick.x" :x2="tick.x"
                :y1="layout.axisY - (layout.bottom - layout.top) / 4" :y2="layout.axisY + (layout.bottom - layout.top) / 4"
                stroke-dasharray="2 4" class="stroke-gray-300/80 dark:stroke-gray-600/40"
              />
              <text
                :x="tick.x" :y="layout.axisY + TICK_LABEL_Y" text-anchor="middle" dominant-baseline="hanging"
                :font-size="TICK_FONT_PX" class="fill-gray-400 dark:fill-gray-500"
              >{{ tick.label }}</text>
              <text
                v-if="tick.week" :x="tick.x" :y="layout.axisY + TICK_WEEK_Y" text-anchor="middle" dominant-baseline="hanging"
                :font-size="TICK_FONT_PX" class="fill-gray-400 dark:fill-gray-500"
              >{{ tick.week }}</text>
            </template>

            <line
              :x1="layout.plotLeft - 60" :x2="layout.plotRight - 12" :y1="layout.axisY" :y2="layout.axisY"
              stroke-width="1.5" class="stroke-gray-500 dark:stroke-gray-400"
            />
            <path
              :d="`M${layout.plotRight} ${layout.axisY}L${layout.plotRight - 10} ${layout.axisY - 4}L${layout.plotRight - 10} ${layout.axisY + 4}Z`"
              class="fill-gray-500 dark:fill-gray-400"
            />

            <path
              v-if="layout.todayX !== null"
              :d="`M${layout.todayX} ${layout.axisY - TODAY_LINE_HALF}V${layout.axisY - TODAY_LINE_GAP}` +
                `M${layout.todayX} ${layout.axisY + TODAY_LINE_GAP}V${layout.axisY + TODAY_LINE_HALF}`"
              stroke-dasharray="4 6" class="stroke-red-500/25 dark:stroke-red-400/30"
            />

            <g stroke-width="0.5" fill="none" class="stroke-gray-400/35 dark:stroke-gray-500/35">
              <template v-for="seg in layout.distances" :key="seg.key">
                <path :d="distancePath(seg)" data-testid="timeline-distance" />
                <text
                  v-if="seg.label" :x="seg.labelX" :y="seg.y" text-anchor="middle" dominant-baseline="central"
                  :font-size="DISTANCE_FONT_PX" class="stroke-none fill-gray-400/65 dark:fill-gray-500/55"
                >{{ seg.label }}</text>
              </template>
            </g>
          </g>

          <g v-for="card in layout.cards" :key="'stem-' + card.key" :data-node="card.key">
            <line
              :x1="card.x" :x2="card.x" :y1="card.stemFrom" :y2="card.stemTo"
              :stroke="productHex(card.node.product)" :stroke-dasharray="card.node.estimated ? '3 3' : undefined"
            />
            <line
              :x1="card.x" :x2="card.x" :y1="card.stemFrom" :y2="card.stemTo"
              stroke="transparent" :stroke-width="STEM_HIT_W"
            />
          </g>

          <g
            v-for="card in layout.cards"
            :key="card.key"
            :data-node="card.key"
            data-testid="timeline-card"
            :data-release-id="card.node.groupId"
            :data-date="card.node.date"
          >
            <title>{{ card.node.title }}</title>
            <rect :x="card.left" :y="card.top" :width="card.w" :height="card.h" rx="4" class="fill-white dark:fill-gray-800" />
            <rect
              v-if="!card.node.estimated"
              :x="card.left" :y="card.top" :width="card.w" :height="card.h" rx="4"
              :fill="productHex(card.node.product)" fill-opacity="0.08"
            />
            <rect
              v-if="card.node.estimated"
              :x="card.left" :y="card.top" :width="card.w" :height="card.h" rx="4" fill="none"
              :stroke="productHex(card.node.product)" stroke-opacity="0.8" stroke-dasharray="3 3"
            />
            <rect
              v-else
              :x="card.left" :y="card.top" :width="card.w" :height="card.h" rx="4" fill="none"
              class="stroke-slate-200/90 dark:stroke-gray-700/60"
            />
            <text
              :x="card.left + card.w / 2" :y="card.top + CARD_PAD" text-anchor="middle" dominant-baseline="hanging"
              :font-size="CARD_FONTS[0].px" font-weight="bold" class="fill-gray-700 dark:fill-gray-300"
            >{{ cardLine(card, 0) }}</text>
            <text
              :x="card.left + card.w / 2" :y="card.top + CARD_PAD + CARD_LINE_H" text-anchor="middle" dominant-baseline="hanging"
              :font-size="CARD_FONTS[1].px"
              :class="card.node.isPast ? 'fill-gray-500 dark:fill-gray-400' : 'fill-blue-500 dark:fill-blue-400'"
            >{{ cardLine(card, 1) }}</text>
            <text
              :x="card.left + card.w / 2" :y="card.top + CARD_PAD + 2 * CARD_LINE_H" text-anchor="middle" dominant-baseline="hanging"
              :font-size="CARD_FONTS[2].px"
              :class="card.node.isPast ? 'fill-gray-400 dark:fill-gray-500' : 'fill-gray-500 dark:fill-gray-400'"
            >{{ cardLine(card, 2) }}</text>
          </g>

          <g class="pointer-events-none">
            <circle
              v-for="dot in layout.dots" :key="'halo-' + dot.key"
              :cx="dot.x" :cy="layout.axisY" :r="DOT_HALO_R" class="fill-white dark:fill-gray-800"
            />
          </g>
          <g v-for="dot in layout.dots" :key="'dot-' + dot.key" :data-node="dot.key" data-testid="timeline-dot">
            <title>{{ dot.node.title }}</title>
            <circle :cx="dot.x" :cy="layout.axisY" :r="DOT_HIT_R" fill="transparent" />
            <circle
              v-if="dot.node.estimated"
              :cx="dot.x" :cy="layout.axisY" :r="DOT_R" fill="none"
              :stroke="productHex(dot.node.product)" stroke-width="1.5" stroke-dasharray="2 2"
            />
            <circle v-else :cx="dot.x" :cy="layout.axisY" :r="DOT_R" :fill="productHex(dot.node.product)" />
          </g>

          <g v-if="layout.todayX !== null" class="pointer-events-none" data-testid="timeline-today">
            <rect
              :x="layout.todayX - todayLabel.w / 2" :y="layout.axisY + TODAY_LABEL_TOP"
              :width="todayLabel.w" :height="todayLabel.h" class="fill-white dark:fill-gray-800"
            />
            <text
              v-for="(line, i) in todayLabel.lines" :key="i"
              :x="layout.todayX" :y="layout.axisY + TODAY_LABEL_TOP + line.dy" text-anchor="middle" dominant-baseline="hanging"
              :font-size="line.px" :font-weight="line.bold ? 'bold' : undefined"
              :class="i === 0 ? 'fill-red-500 dark:fill-red-400' : 'fill-red-600 dark:fill-red-300'"
            >{{ line.text }}</text>
          </g>

          <g
            v-for="pill in stackPills"
            :key="'stack-' + pill.key"
            :data-stack="pill.key"
            data-testid="timeline-stack"
            role="button"
            tabindex="0"
            :aria-label="pill.label"
            :aria-expanded="openStackKey === pill.key ? 'true' : 'false'"
            @keydown.enter.prevent="toggleStack(pill.key)"
            @keydown.space.prevent="toggleStack(pill.key)"
          >
            <title>{{ pill.label }}</title>
            <rect :x="pill.x" :y="pill.y" :width="pill.w" height="16" rx="8" class="fill-gray-700 dark:fill-gray-300" />
            <text
              :x="pill.x + pill.w / 2" :y="pill.y + 8" text-anchor="middle" dominant-baseline="central"
              font-size="10" font-weight="bold" class="fill-white dark:fill-gray-900"
            >{{ pill.text }}</text>
          </g>

          <g
            v-if="hovered" class="pointer-events-none" fill="none" stroke-width="2"
            :stroke="hovered.color" stroke-opacity="0.65" data-testid="timeline-hover"
          >
            <template v-if="hovered.card">
              <rect
                :x="hovered.card.left - 1" :y="hovered.card.top - 1"
                :width="hovered.card.w + 2" :height="hovered.card.h + 2" rx="5"
              />
              <line :x1="hovered.card.x" :x2="hovered.card.x" :y1="hovered.card.stemFrom" :y2="hovered.card.stemTo" />
            </template>
            <circle :cx="hovered.dot.x" :cy="layout.axisY" :r="DOT_HALO_R + 1" />
            <g v-if="hovered.badge" stroke="none">
              <rect :x="hovered.badge.x" :y="hovered.badge.y" :width="hovered.badge.w" height="16" rx="8" :fill="hovered.color" />
              <text
                :x="hovered.badge.x + hovered.badge.w / 2" :y="hovered.badge.y + 8" text-anchor="middle"
                dominant-baseline="central" font-size="10" font-weight="bold" fill="#ffffff"
              >{{ hovered.badge.text }}</text>
            </g>
          </g>
        </svg>

        <div
          v-if="layout && layout.todayX !== null"
          class="absolute pointer-events-none -translate-x-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center"
          :style="{ left: layout.todayX + 'px', top: layout.axisY + 'px' }"
        >
          <span class="absolute w-5 h-5 rounded-full bg-red-500/30 dark:bg-red-400/30 animate-ping"></span>
          <span class="w-4 h-4 rounded-full bg-red-500 dark:bg-red-400 border-2 border-white dark:border-gray-800 shadow-[0_0_6px_2px_rgba(239,68,68,0.4)]"></span>
        </div>

        <div
          v-if="openStack"
          ref="stackListEl"
          class="absolute z-10 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg py-1 cursor-default"
          :style="openStack.style"
          data-testid="timeline-stack-list"
          @pointerdown.stop
          @wheel.stop
          @click.stop
          @mouseover.stop
        >
          <button
            v-for="node in openStack.nodes"
            :key="node.key"
            type="button"
            class="block w-full text-left px-3 py-1.5 text-xs hover:bg-gray-50 dark:hover:bg-gray-700"
            :title="node.title"
            @click="selectFromStack(node)"
          >
            <span class="font-semibold text-gray-700 dark:text-gray-200">{{ node.groupLabel }}</span>
            <span class="text-gray-500 dark:text-gray-400"> · {{ node.msLabel }} · {{ node.dateLabel }}</span>
          </button>
        </div>

        <span class="absolute bottom-1 right-2 text-[10px] text-gray-400 dark:text-gray-500 tabular-nums pointer-events-none">
          {{ visibleDays }}d view
        </span>
      </div>
      <div
        v-if="products.length > 1 || hasEstimates"
        class="flex items-center justify-center gap-4 mt-1.5 text-[10px] text-gray-500 dark:text-gray-400"
      >
        <template v-if="products.length > 1">
          <span v-for="p in products" :key="p" class="flex items-center gap-1">
            <span class="w-2 h-2 rounded-full" :style="{ backgroundColor: productHex(p) }"></span>
            {{ p }}
          </span>
        </template>
        <span v-if="hasEstimates" class="flex items-center gap-1" data-testid="timeline-estimated-legend">
          <span class="w-2 h-2 rounded-full border border-dashed border-gray-500 dark:border-gray-400"></span>
          Est. = estimated from a configured rule
        </span>
      </div>
    </div>
  </div>
</template>
