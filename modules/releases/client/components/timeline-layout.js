// Pure geometry for the release timeline. The SVG renders exactly what this
// returns, and its elements are the hit targets, so drawing and interaction
// always agree.
//
// Vertical bands on each side of the axis, from the axis outwards:
//   tick labels and today label (below only) | distance rows | card lanes
// Card lanes are counted from the space left for them, so cards never
// overlap: a card that fits no lane joins the stack of the nearest card that
// blocks it, and the renderer exposes stacked milestones from that card.

export var TIMELINE_HEIGHT = 450
export var PLOT_PAD = { left: 70, right: 40, top: 20, bottom: 20 }
export var CARD_LINE_H = 16
export var CARD_PAD = 4
export var CARD_H = 3 * CARD_LINE_H + 2 * CARD_PAD
// Card text styles, line by line: release, milestones, date.
export var CARD_FONTS = [{ px: 13, bold: true }, { px: 13, bold: false }, { px: 12, bold: false }]
export var DISTANCE_FONT_PX = 10
export var STEM_START = 6
// Label offsets below the axis (top edges).
export var TICK_FONT_PX = 11
export var TICK_LABEL_Y = 10
export var TICK_WEEK_Y = 23
export var TODAY_LABEL_TOP = 16
export var TODAY_LABEL_H = 42

var CARD_GAP = 6
var LANE_STEP = CARD_H + CARD_GAP
var LABEL_BAND_BELOW = Math.max(TODAY_LABEL_TOP + TODAY_LABEL_H, TICK_WEEK_Y + TICK_FONT_PX)
var DISTANCE_ROWS = 2
var DISTANCE_STEP = 14
// Axis to the first distance row: above, it clears the dots; below, also the labels.
var DISTANCE_OFFSET = { above: 36, below: LABEL_BAND_BELOW + 8 }
// Axis to the nearest card edge, past the last distance row.
var CARD_OFFSET = {
  above: DISTANCE_OFFSET.above + (DISTANCE_ROWS - 1) * DISTANCE_STEP + 18,
  below: DISTANCE_OFFSET.below + (DISTANCE_ROWS - 1) * DISTANCE_STEP + 18
}
// A card slid sideways still meets its stem at least this far inside its edge.
var STEM_INSET = 10
// Space kept below the axis for ticks and the today label when no release sits below.
var LABEL_BAND = 110
var DISTANCE_INSET = 6
var MIN_DISTANCE_PX = 20
var TICK_GAP = 8
var TICK_TODAY_CLEARANCE = 60
var TICK_NODE_CLEARANCE = 40
var TICK_MONTH_CLEARANCE = 15
var MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
var DAY_MS = 86400000
var ELLIPSIS = '\u2026'
// Measured widths of fitting text can differ from the card's by float error.
var FIT_TOLERANCE = 0.5

/**
 * `text` unchanged when it fits `maxWidth`, else its longest prefix that fits
 * with an ellipsis appended. `measure(text, px, bold)` returns the width.
 */
export function truncateText(text, maxWidth, px, bold, measure) {
  if (measure(text, px, bold) <= maxWidth + FIT_TOLERANCE) return text
  var lo = 0
  var hi = text.length
  while (lo < hi) {
    var mid = Math.ceil((lo + hi) / 2)
    if (measure(text.slice(0, mid).trimEnd() + ELLIPSIS, px, bold) <= maxWidth) lo = mid
    else hi = mid - 1
  }
  return text.slice(0, lo).trimEnd() + ELLIPSIS
}

function laneCapacity(space, offset) {
  return Math.max(1, Math.floor((space - offset - CARD_H) / LANE_STEP) + 1)
}

/**
 * Lane packing per side, in order of each card's preferred left edge
 * (centred on its anchor `x`, kept inside `[0, width]`). A card takes the
 * lowest lane where it fits centred, else the lowest lane where sliding right
 * keeps its anchor `STEM_INSET` inside it. Otherwise it is stacked: the result
 * names the placed card (`host`, an input index) that blocks it with the
 * nearest anchor. Returns `{ lane, left }` or `{ host }` per card, in input order.
 */
export function placeCards(cards, capacity, width) {
  var lefts = cards.map(function (card) {
    return Math.min(Math.max(card.x - card.w / 2, 0), width - card.w)
  })
  var order = cards.map(function (card, index) { return index })
  order.sort(function (a, b) { return lefts[a] - lefts[b] || a - b })
  var lanes = { above: [], below: [] }
  var placements = new Array(cards.length)
  order.forEach(function (index) {
    var card = cards[index]
    var side = lanes[card.above ? 'above' : 'below']
    var count = capacity[card.above ? 'above' : 'below']
    var left = lefts[index]
    var lane = -1
    for (var l = 0; l < count && lane < 0; l++) {
      if (!side[l] || side[l].end + CARD_GAP <= left) lane = l
    }
    for (var s = 0; s < count && lane < 0; s++) {
      var slid = side[s].end + CARD_GAP
      if (slid <= card.x - STEM_INSET && slid + card.w <= width) { lane = s; left = slid }
    }
    if (lane < 0) {
      var host = side[0].last
      for (var h = 1; h < count; h++) {
        if (Math.abs(cards[side[h].last].x - card.x) < Math.abs(cards[host].x - card.x)) host = side[h].last
      }
      placements[index] = { host: host }
      return
    }
    side[lane] = { end: left + card.w, last: index }
    placements[index] = { lane: lane, left: left }
  })
  return placements
}

// Ticks are placed left to right and skipped when their labels would touch the
// previous one. The first tick drawn in each later year carries the year.
function buildTicks(range, xOf, nodeXs, todayX, plotRight, measure) {
  var ticks = []
  var first = new Date(range.min)
  var showWeeks = (range.max - range.min) / DAY_MS < 30
  var year = first.getFullYear()
  var lastRight = -Infinity
  var month = new Date(first.getFullYear(), first.getMonth(), 1)
  function near(x, distance) {
    return nodeXs.some(function (nx) { return Math.abs(x - nx) < distance })
  }
  while (month.getTime() < range.max) {
    for (var week = 0; week <= (showWeeks ? 4 : 0); week++) {
      var day = new Date(month.getFullYear(), month.getMonth(), 1 + week * 7)
      if (day.getMonth() !== month.getMonth() || day.getTime() < range.min || day.getTime() > range.max) continue
      var x = xOf(day.getTime())
      if (x >= plotRight - 15) continue
      if (todayX !== null && Math.abs(x - todayX) < TICK_TODAY_CLEARANCE) continue
      // Week ticks give way to nearby milestones; month ticks only to very close ones.
      if (near(x, week > 0 ? TICK_NODE_CLEARANCE : TICK_MONTH_CLEARANCE)) continue
      var label = MONTH_NAMES[month.getMonth()]
      if (day.getFullYear() !== year) label += ' ' + day.getFullYear()
      var weekLabel = showWeeks ? 'Week ' + (week + 1) : null
      var halfW = Math.max(measure(label, TICK_FONT_PX), weekLabel ? measure(weekLabel, TICK_FONT_PX) : 0) / 2
      if (x - halfW < lastRight + TICK_GAP) continue
      lastRight = x + halfW
      year = day.getFullYear()
      ticks.push({ key: day.getTime(), x: x, label: label, week: weekLabel })
    }
    month = new Date(month.getFullYear(), month.getMonth() + 1, 1)
  }
  return ticks
}

/**
 * Day-count lines between consecutive visible milestones of each release (and
 * today). Each release keeps one row; releases whose lines overlap on a side
 * take separate rows, and a release that finds no free row is left out.
 */
function buildDistances(visible, todayX, axisY, measure) {
  var groups = []
  var byId = Object.create(null)
  visible.forEach(function (item) {
    var group = byId[item.node.groupId]
    if (!group) {
      group = byId[item.node.groupId] = { id: item.node.groupId, label: item.node.groupLabel, above: item.above, points: [] }
      if (todayX !== null) group.points.push({ x: todayX, days: 0 })
      groups.push(group)
    }
    group.points.push({ x: item.x, days: item.node.days })
  })

  groups.forEach(function (group) {
    group.points.sort(function (a, b) { return a.days - b.days })
    group.segments = []
    for (var i = 1; i < group.points.length; i++) {
      var a = group.points[i - 1]
      var b = group.points[i]
      var left = a.x + DISTANCE_INSET
      var right = b.x - DISTANCE_INSET
      if (b.days > a.days && right - left > MIN_DISTANCE_PX) {
        group.segments.push({ left: left, right: right, days: b.days - a.days })
      }
    }
    if (group.segments.length) {
      group.left = group.segments[0].left
      group.right = group.segments[group.segments.length - 1].right
    }
  })

  var rowEnds = { above: [], below: [] }
  var placed = groups.filter(function (group) { return group.segments.length })
  placed.sort(function (a, b) { return a.left - b.left })
  placed = placed.filter(function (group) {
    var ends = rowEnds[group.above ? 'above' : 'below']
    for (var row = 0; row < DISTANCE_ROWS; row++) {
      if (ends[row] === undefined || ends[row] < group.left) {
        ends[row] = group.right
        group.row = row
        return true
      }
    }
    return false
  })

  var segments = []
  placed.forEach(function (group) {
    var offset = DISTANCE_OFFSET[group.above ? 'above' : 'below'] + group.row * DISTANCE_STEP
    var y = group.above ? axisY - offset : axisY + offset
    // Name the release only where another release's line shares the span.
    var shared = placed.some(function (other) {
      return other !== group && other.above === group.above && other.left < group.right && group.left < other.right
    })
    group.segments.forEach(function (segment, index) {
      var width = segment.right - segment.left
      var label = segment.days + 'd'
      var named = label + ' (' + group.label + ')'
      if (shared && measure(named, DISTANCE_FONT_PX) + 8 <= width) label = named
      var labelW = measure(label, DISTANCE_FONT_PX)
      segments.push({
        key: group.id + '|' + index,
        left: segment.left,
        right: segment.right,
        y: y,
        label: labelW + 8 <= width ? label : null,
        labelX: (segment.left + segment.right) / 2,
        gap: labelW / 2 + 4
      })
    })
  })
  return segments
}

/**
 * @param {Array} nodes  buildTimelineNodes output (sorted by date).
 * @param {object} options
 *   range {min,max}, width, height, todayTs, sides {groupId: above},
 *   cardWidths {nodeKey: px} (capped at `width`; the renderer truncates the text), measure(text, px, bold) → px, showDistances.
 */
export function layoutTimeline(nodes, options) {
  var range = options.range
  var width = options.width
  var plotLeft = PLOT_PAD.left
  var plotRight = width - PLOT_PAD.right
  var top = PLOT_PAD.top
  var bottom = options.height - PLOT_PAD.bottom
  var span = range.max - range.min || 1
  function xOf(ts) { return plotLeft + ((ts - range.min) / span) * (plotRight - plotLeft) }
  function aboveOf(node) { return options.sides[node.groupId] !== false }

  // Depends on the data only, so the axis stays put while panning and zooming.
  // With releases on both sides, the space for cards is split evenly.
  var hasBelow = nodes.some(function (node) { return !aboveOf(node) })
  var axisY = hasBelow ? (top + bottom - CARD_OFFSET.below + CARD_OFFSET.above) / 2 : bottom - LABEL_BAND
  var capacity = {
    above: laneCapacity(axisY - top, CARD_OFFSET.above),
    below: laneCapacity(bottom - axisY, CARD_OFFSET.below)
  }
  var todayX = options.todayTs >= range.min && options.todayTs <= range.max ? xOf(options.todayTs) : null

  var visible = []
  nodes.forEach(function (node) {
    if (node.ts >= range.min && node.ts <= range.max) {
      visible.push({ node: node, x: xOf(node.ts), above: aboveOf(node), w: Math.min(options.cardWidths[node.key], width) })
    }
  })

  var placements = placeCards(visible, capacity, width)
  var cardAt = new Array(visible.length)
  var cards = []
  visible.forEach(function (item, index) {
    var placement = placements[index]
    if (placement.lane === undefined) return
    var offset = CARD_OFFSET[item.above ? 'above' : 'below'] + placement.lane * LANE_STEP
    var cardTop = item.above ? axisY - offset - CARD_H : axisY + offset
    cardAt[index] = {
      key: item.node.key,
      node: item.node,
      x: item.x,
      left: placement.left,
      top: cardTop,
      w: item.w,
      h: CARD_H,
      above: item.above,
      stemFrom: item.above ? axisY - STEM_START : axisY + STEM_START,
      stemTo: item.above ? cardTop + CARD_H : cardTop,
      stack: []
    }
    cards.push(cardAt[index])
  })

  var dots = visible.map(function (item, index) {
    var card = cardAt[index] || cardAt[placements[index].host]
    if (!cardAt[index]) card.stack.push(item.node)
    return { key: item.node.key, node: item.node, x: item.x, cardKey: card.key }
  })

  var nodeXs = visible.map(function (item) { return item.x })
  return {
    width: width,
    plotLeft: plotLeft,
    plotRight: plotRight,
    top: top,
    bottom: bottom,
    axisY: axisY,
    todayX: todayX,
    cards: cards,
    dots: dots,
    ticks: buildTicks(range, xOf, nodeXs, todayX, plotRight, options.measure),
    distances: options.showDistances ? buildDistances(visible, todayX, axisY, options.measure) : []
  }
}
