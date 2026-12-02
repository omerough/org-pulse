import { daysFromNow, formatShort, parseDate, releaseProduct, resolveMilestones } from '../utils/releaseSchedule.js'

function partLabel(part) {
  return part.basis === 'estimated' ? part.label + ' (Est.)' : part.label
}

/**
 * One node per release and date, sorted by date. Groups are keyed by release
 * id, never by parsing version names, so distinct releases (e.g. "0.2" and
 * "0.2-M1") stay separate even when their milestones fall on the same date.
 * Milestones of one release on the same date merge into a single node.
 */
export function buildTimelineNodes(releases) {
  var list = []
  releases.forEach(function (release, releaseOrder) {
    var byDate = {}
    resolveMilestones(release).forEach(function (milestone) {
      if (!byDate[milestone.date]) {
        byDate[milestone.date] = {
          key: release.id + '|' + milestone.date,
          groupId: release.id,
          groupLabel: release.displayName || release.id,
          product: releaseProduct(release),
          releaseOrder: releaseOrder,
          date: milestone.date,
          parts: []
        }
        list.push(byDate[milestone.date])
      }
      byDate[milestone.date].parts.push(milestone)
    })
  })

  list.forEach(function (node) {
    node.ts = parseDate(node.date).getTime()
    node.days = daysFromNow(node.date)
    node.isPast = node.days < 0
    node.msLabel = node.parts.map(partLabel).join(' · ')
    node.dateLabel = formatShort(node.date)
    node.estimated = node.parts.every(function (part) { return part.basis === 'estimated' })
    node.rules = node.parts.filter(function (part) { return part.rule }).map(function (part) { return part.rule })
    node.title = [node.groupLabel + ' · ' + node.msLabel + ' · ' + node.dateLabel].concat(node.rules).join('\n')
  })

  // Milestone dates are validated YYYY-MM-DD strings, so they sort lexically.
  list.sort(function (a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1
    return a.releaseOrder - b.releaseOrder
  })
  return list
}

/** Sides alternate by release order (earliest milestone first), starting above. */
export function releaseSides(nodes) {
  var sides = Object.create(null)
  var count = 0
  nodes.forEach(function (node) {
    if (sides[node.groupId] === undefined) sides[node.groupId] = count++ % 2 === 0
  })
  return sides
}
