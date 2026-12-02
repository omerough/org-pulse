import { daysFromNow, releaseProduct, resolveMilestones } from '../utils/releaseSchedule.js'

function partLabel(part) {
  return part.basis === 'estimated' ? part.label + ' (Est.)' : part.label
}

/**
 * One node per release and date. Groups are keyed by release id, never by
 * parsing version names, so distinct releases (e.g. "0.2" and "0.2-M1") stay
 * separate even when their milestones fall on the same date. Milestones of
 * one release on the same date merge into a single node.
 */
export function buildTimelineNodes(releases) {
  var list = []
  for (var i = 0; i < releases.length; i++) {
    var release = releases[i]
    var byDate = {}
    var milestones = resolveMilestones(release)
    for (var j = 0; j < milestones.length; j++) {
      var milestone = milestones[j]
      if (!byDate[milestone.date]) {
        byDate[milestone.date] = {
          key: release.id + '|' + milestone.date,
          groupId: release.id,
          groupLabel: release.displayName || release.id,
          releaseOrder: i,
          date: milestone.date,
          parts: [],
          productList: [releaseProduct(release)],
          releases: [release]
        }
        list.push(byDate[milestone.date])
      }
      byDate[milestone.date].parts.push(milestone)
    }
  }

  for (var k = 0; k < list.length; k++) {
    var node = list[k]
    var days = daysFromNow(node.date)
    node.msLabel = node.parts.map(partLabel).join(' · ')
    node.estimated = node.parts.every(function (part) { return part.basis === 'estimated' })
    node.rules = node.parts.filter(function (part) { return part.rule }).map(function (part) { return part.rule })
    node.isGa = node.parts.some(function (part) { return part.key === 'ga' })
    node.isPast = days !== null && days < 0
  }

  // Milestone dates are validated YYYY-MM-DD strings, so they sort lexically.
  list.sort(function (a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1
    return a.releaseOrder - b.releaseOrder
  })
  return list
}

/**
 * Card row per release and side: greedy interval packing in order of each
 * release's earliest milestone, so releases whose date spans (plus `padDays`)
 * overlap never share a row and sequential releases reuse rows.
 */
export function assignReleaseRows(nodes, sideOf, padDays) {
  var spans = {}
  var order = []
  for (var i = 0; i < nodes.length; i++) {
    var node = nodes[i]
    if (!spans[node.groupId]) {
      spans[node.groupId] = { id: node.groupId, start: node.date, end: node.date }
      order.push(spans[node.groupId])
    }
    var span = spans[node.groupId]
    if (node.date < span.start) span.start = node.date
    if (node.date > span.end) span.end = node.date
  }
  order.sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0 })

  var padMs = padDays * 86400000
  var rowEnds = { above: [], below: [] }
  var rows = {}
  for (var j = 0; j < order.length; j++) {
    var side = sideOf(order[j].id) ? 'above' : 'below'
    var startTs = Date.parse(order[j].start)
    var endTs = Date.parse(order[j].end)
    var ends = rowEnds[side]
    var row = 0
    while (row < ends.length && ends[row] + padMs >= startTs) row++
    ends[row] = endTs
    rows[order[j].id] = row
  }
  return { rows: rows, aboveRows: rowEnds.above.length, belowRows: rowEnds.below.length }
}

/**
 * Card placement so cards on the same side do not overlap. Cards are pixel
 * extents (anchor `x`, width `w`, side `above`), processed in order of their
 * left edge. Each card takes the lowest lane where it fits centred on its
 * anchor; otherwise the lowest lane where sliding right keeps the anchor at
 * least `inset` px inside the card. Once a side's `capacity` lanes are full,
 * a card joins the lane that frees up first, centred, and the renderer's
 * clipping keeps the nearer card readable. Returns `{ lane, left }` per card,
 * in input order.
 */
export function staggerCards(cards, capacity, gap, inset) {
  var order = cards.map(function (card, index) { return index })
  order.sort(function (a, b) {
    return (cards[a].x - cards[a].w / 2) - (cards[b].x - cards[b].w / 2) || a - b
  })
  var laneEnds = { above: [], below: [] }
  var placements = new Array(cards.length)
  for (var i = 0; i < order.length; i++) {
    var card = cards[order[i]]
    var ends = laneEnds[card.above ? 'above' : 'below']
    var lanes = Math.max(1, capacity[card.above ? 'above' : 'below'])
    var centred = card.x - card.w / 2
    var lane = 0
    while (lane < ends.length && ends[lane] + gap > centred) lane++
    var left = centred
    if (lane >= lanes) {
      lane = -1
      for (var s = 0; s < ends.length && s < lanes; s++) {
        if (ends[s] + gap <= card.x - inset) { lane = s; left = ends[s] + gap; break }
      }
    }
    if (lane < 0) {
      lane = 0
      for (var k = 1; k < ends.length && k < lanes; k++) {
        if (ends[k] < ends[lane]) lane = k
      }
    }
    ends[lane] = lane < ends.length ? Math.max(ends[lane], left + card.w) : left + card.w
    placements[order[i]] = { lane: lane, left: left }
  }
  return placements
}

/** Sides alternate by release order (earliest milestone first), starting above. */
export function releaseSides(nodes) {
  var sides = {}
  var count = 0
  for (var i = 0; i < nodes.length; i++) {
    var id = nodes[i].groupId
    if (sides[id] === undefined) sides[id] = count++ % 2 === 0
  }
  return sides
}
