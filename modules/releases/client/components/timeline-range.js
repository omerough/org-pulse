export var DAY_MS = 86400000

/**
 * Fit a window inside `full`: the span is kept unless it exceeds the full
 * span, and the window shifts (never shrinks) to stay within the bounds.
 */
export function clampRange(range, full) {
  var span = Math.min(range.max - range.min, full.max - full.min)
  var min = Math.min(Math.max(range.min, full.min), full.max - span)
  return { min: min, max: min + span }
}

/** Every node and today, padded, plus `historyDays` of scrollable history before today. */
export function computeFullRange(nodes, todayTs, historyDays) {
  var minTs = nodes.length ? Math.min(nodes[0].ts, todayTs) : todayTs
  var maxTs = nodes.length ? Math.max(nodes[nodes.length - 1].ts, todayTs) : todayTs
  var pad = Math.max((maxTs - minTs) * 0.05, 7 * DAY_MS)
  return { min: Math.min(minTs - pad, todayTs - historyDays * DAY_MS), max: maxTs + pad }
}

export function computeDefaultRange(full, todayTs, windowDays, pastDays) {
  var min = todayTs - pastDays * DAY_MS
  return clampRange({ min: min, max: min + windowDays * DAY_MS }, full)
}

/**
 * Zoom around `pivot`. Zooming out never shrinks a window that is already
 * wider than `maxSpan` (a focus fit may be), and a zoom that cannot change the
 * span returns the current window unchanged.
 */
export function computeWheelRange(current, full, pivot, zoomIn, limits) {
  var span = current.max - current.min
  var next = Math.min(Math.max(span * (zoomIn ? 0.87 : 1.15), limits.minSpan), Math.max(limits.maxSpan, span))
  if (next === span) return clampRange(current, full)
  var min = pivot - next * ((pivot - current.min) / span)
  return clampRange({ min: min, max: min + next }, full)
}

export function computePanRange(start, dx, pixelWidth, full) {
  var shift = -(dx / pixelWidth) * (start.max - start.min)
  return clampRange({ min: start.min + shift, max: start.max + shift }, full)
}

/** Window holding the given milestones and today; deliberately not capped to the manual zoom limit. */
export function computeFocusRange(timestamps, todayTs, full, pads) {
  if (!timestamps.length) return null
  var lo = Math.min.apply(null, timestamps.concat(todayTs)) - pads.left * DAY_MS
  var hi = Math.max.apply(null, timestamps.concat(todayTs)) + pads.right * DAY_MS
  return clampRange({ min: lo, max: hi }, full)
}
