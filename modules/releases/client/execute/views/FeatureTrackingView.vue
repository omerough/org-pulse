<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useProjectId } from '@shared/client/composables/useProjectId.js'
import { useFeatureTracking } from '../composables/useFeatureTracking.js'
import { useReleaseRegistry } from '../composables/useReleaseRegistry.js'
import { pickDefaultTrackingRelease } from '../utils/releaseDefault.js'
import {
  useComponentStatusFilter,
  collectComponentOptions,
  collectStatusOptions,
  collectTeamOptions,
  teamFilterValue,
  matchesComponents,
  matchesStatus,
  matchesTeam
} from '../composables/useComponentStatusFilter'
import FeatureTrackingTable from '../components/FeatureTrackingTable.vue'
import ComponentStatusFilterBar from '../components/ComponentStatusFilterBar.vue'
import AIInfoBubble from '../components/AIInfoBubble.vue'

const METRIC_HELP = {
  initial: 'Features that carried this release\'s Fix Version at the end of the baseline date, including those later dropped or moved. Published by the data collector; Unknown when the baseline or Fix Version history is incomplete.',
  added: 'Features in this release now that were not in it at the baseline date.',
  dropped: 'Features in this release at the baseline date that are no longer in it and were not moved to another known release. Moves to Backlog or a cleared Fix Version count as dropped.',
  moved: 'Features in this release at the baseline date that now belong to a different known release.',
  completed: 'Features currently in this release that meet the project\'s configured completion criteria (Jira status and resolution). Dropped and moved features are not counted. Unknown when the criteria are not configured or a needed Jira field is missing.',
  outcome: 'Every tracked feature falls in exactly one outcome: Completed, Not completed (still in this release), Moved or Dropped. Added is not an outcome; it describes how a feature joined the scope. Percentages are rounded and may not add up to exactly 100%. Shown only when every count is published and the counts add up to the tracked total.',
  review: 'These features are still assigned to this release but do not meet the project\'s completion criteria. They may be unfinished work, an incorrect resolution, or a release assignment that needs reviewing.',
  blocker: 'Features with Jira priority Blocker. This is not a live blocked-state signal. Dropped and moved features are excluded.',
  baseline: 'Scope changes are measured against which features carried this release\'s Fix Version at the end of the baseline date: the release start plus a configured offset, or a manual override.'
}

const FILTER_LABELS = {
  initial: 'initial scope',
  completed: 'completed',
  'not-completed': 'not completed',
  blocker: 'blocker priority'
}

// Card order is display order. `topKey` reads a top-level artifact field; other cards read
// `counts`. Class strings are written out in full so Tailwind can detect them.
const SUMMARY_CARDS = [
  { key: 'initial', topKey: 'initialScopeCount', label: 'Initial Scope', accent: 'bg-indigo-500', valueClass: 'text-gray-900 dark:text-gray-100',
    activeClass: 'border-indigo-400 dark:border-indigo-500 ring-2 ring-indigo-200 dark:ring-indigo-800 shadow-sm',
    hoverClass: 'hover:shadow-md hover:border-indigo-300 dark:hover:border-indigo-600' },
  { key: 'added', countKey: 'added', sign: '+', label: 'Added', accent: 'bg-blue-500', valueClass: 'text-blue-600 dark:text-blue-400',
    activeClass: 'border-blue-400 dark:border-blue-500 ring-2 ring-blue-200 dark:ring-blue-800 shadow-sm',
    hoverClass: 'hover:shadow-md hover:border-blue-300 dark:hover:border-blue-600' },
  { key: 'dropped', countKey: 'dropped', sign: '\u2212', label: 'Dropped', accent: 'bg-amber-500', valueClass: 'text-amber-600 dark:text-amber-400',
    activeClass: 'border-amber-400 dark:border-amber-500 ring-2 ring-amber-200 dark:ring-amber-800 shadow-sm',
    hoverClass: 'hover:shadow-md hover:border-amber-300 dark:hover:border-amber-600' },
  { key: 'moved', countKey: 'moved', sign: '\u2212', label: 'Moved', accent: 'bg-purple-500', valueClass: 'text-purple-600 dark:text-purple-400',
    activeClass: 'border-purple-400 dark:border-purple-500 ring-2 ring-purple-200 dark:ring-purple-800 shadow-sm',
    hoverClass: 'hover:shadow-md hover:border-purple-300 dark:hover:border-purple-600' },
  { key: 'completed', topKey: 'completedCount', label: 'Completed', accent: 'bg-green-500', valueClass: 'text-green-600 dark:text-green-400',
    activeClass: 'border-green-400 dark:border-green-500 ring-2 ring-green-200 dark:ring-green-800 shadow-sm',
    hoverClass: 'hover:shadow-md hover:border-green-300 dark:hover:border-green-600' },
  { key: 'blocker', countKey: 'blockerPriority', label: 'Blocker Priority', hideWhenZero: true, accent: 'bg-red-500', valueClass: 'text-red-600 dark:text-red-400',
    activeClass: 'border-red-400 dark:border-red-500 ring-2 ring-red-200 dark:ring-red-800 shadow-sm',
    hoverClass: 'hover:shadow-md hover:border-red-300 dark:hover:border-red-600' }
]

// Class strings are written out in full so Tailwind can detect them.
const OUTCOME_SEGMENTS = [
  { key: 'completed', label: 'Completed', stroke: 'stroke-green-500', dot: 'bg-green-500', description: 'In this release and meets the completion criteria' },
  { key: 'notCompleted', label: 'Not completed', stroke: 'stroke-slate-400', dot: 'bg-slate-400', description: 'In this release and does not meet the completion criteria' },
  { key: 'moved', label: 'Moved', stroke: 'stroke-purple-500', dot: 'bg-purple-500', description: 'Was in this release at the baseline, now in another known release' },
  { key: 'dropped', label: 'Dropped', stroke: 'stroke-amber-500', dot: 'bg-amber-500', description: 'Was in this release at the baseline, no longer in it' }
]

const {
  releases,
  trackingData,
  loading,
  error,
  state: trackingState,
  message: trackingMessage,
  partial: trackingPartial,
  indexPartial,
  loadReleases,
  loadTrackingData
} = useFeatureTracking()
const { releases: registryReleases, loadRegistry } = useReleaseRegistry()
const {
  selectedComponents,
  selectedStatuses,
  selectedTeams,
  toggleComponent,
  toggleStatus,
  toggleTeam,
  clearFilters: clearComponentStatusFilters,
  isFiltered: isComponentStatusFiltered
} = useComponentStatusFilter()

const selectedReleaseId = ref(null)
const activeFilter = ref(null)
const projectId = useProjectId()

const releaseNames = computed(() => {
  var map = {}
  for (var i = 0; i < releases.value.length; i++) {
    map[releases.value[i].releaseId] = releases.value[i].displayName
  }
  return map
})

const currentData = computed(() => trackingData.value)
const features = computed(() => (currentData.value && currentData.value.features) || [])
const counts = computed(() => (currentData.value && currentData.value.counts) || null)
const hasUnknownTeam = computed(() => features.value.some(f => f.coverage?.team === 'unknown' || f.coverage?.team === 'unavailable'))
const canRenderTrackingData = computed(() => currentData.value && Array.isArray(currentData.value.features))
const baselineDate = computed(() => currentData.value ? currentData.value.baselineDate : null)
const baselineSource = computed(() => currentData.value ? (currentData.value.baselineSource || 'unknown') : null)
const wasQueryFailed = computed(() => !!(currentData.value && currentData.value.wasQueryFailed))
const baselineNotYetReached = computed(() => {
  if (!baselineDate.value) return false
  return new Date(baselineDate.value + 'T00:00:00') > new Date()
})

// Only a successful collection, with a resolvable and already-reached baseline, and
// no active filter, can confidently be read as "this release genuinely has no
// Feature-level scope" rather than a failed/incomplete/not-yet-evaluable collection.
const isGenuineZeroScope = computed(() => {
  if (!canRenderTrackingData.value) return false
  if (activeFilter.value) return false
  if (isComponentStatusFiltered.value) return false
  if (wasQueryFailed.value) return false
  if (baselineSource.value === 'unknown') return false
  if (baselineNotYetReached.value) return false
  return features.value.length === 0
})

// Options reflect the full feature list for the selected release, independent of the
// current filter selection, so narrowing one field never hides options for the other.
const componentOptions = computed(() => collectComponentOptions(features.value, f => f.components))
const statusOptions = computed(() => collectStatusOptions(features.value, f => f.status))
const teamOptions = computed(() => collectTeamOptions(features.value, teamFilterValue))

const tableEmptyMessage = computed(() => {
  return isGenuineZeroScope.value
    ? 'No Feature-level scope was found for this release or milestone.'
    : 'No features match this filter.'
})

const tableEmptyMessageDetail = computed(() => {
  return isGenuineZeroScope.value
    ? 'Epics may still be assigned to this milestone and are shown in Epics by Release.'
    : ''
})

function isKnownCount(value) {
  return Number.isInteger(value) && value >= 0
}

function displayCount(value) {
  return isKnownCount(value) ? value : 'Unknown'
}

// Signed deltas: "+" for added, a true minus sign for dropped and moved.
const summaryCards = computed(() => {
  var c = counts.value
  var cards = []
  SUMMARY_CARDS.forEach(function (def) {
    if (!def.topKey && !c) return
    var value = def.topKey ? (currentData.value ? currentData.value[def.topKey] : null) : c[def.countKey]
    if (def.hideWhenZero && value === 0) return
    var known = isKnownCount(value)
    // A published total that disagrees with the rows would filter to a different number.
    var reconciled = !def.topKey || features.value.filter(ROW_PREDICATES[def.key]).length === value
    cards.push({
      ...def,
      display: known && value > 0 && def.sign ? def.sign + value : displayCount(value),
      clickable: known && value > 0 && reconciled,
      valueColor: !known ? 'text-gray-500 dark:text-gray-400' : value > 0 ? def.valueClass : 'text-gray-900 dark:text-gray-100'
    })
  })
  return cards
})

// Original baseline population: retained, dropped and moved features. Added features were not in it.
function inInitialScope(feature) {
  return !feature.scopeChange || feature.scopeChange === 'dropped' || feature.scopeChange === 'moved'
}

const ROW_PREDICATES = {
  initial: inInitialScope,
  completed: function (f) { return f.completion === 'completed' },
  'not-completed': function (f) { return f.completion === 'not-completed' }
}

// Rounded, but never 100% unless the part is the whole and never 0% for a non-empty part.
function percentOf(count, total) {
  var rounded = Math.round((count / total) * 100)
  if (count < total && rounded >= 100) return 99
  if (count > 0 && rounded === 0) return 1
  return rounded
}

// The distribution is drawn only when every count is published, neither the artifact nor its
// scope-change query is partial, and the parts add up to the tracked total. A missing or
// unknown completion is never counted as not completed.
const releaseOutcome = computed(() => {
  var d = currentData.value
  var c = counts.value
  if (!canRenderTrackingData.value || !c || wasQueryFailed.value || trackingPartial.value) return null
  var total = d.featureCount
  var known = [total, d.completedCount, c.moved, c.dropped]
  if (!known.every(isKnownCount) || total === 0) return null
  var notCompleted = features.value.filter(ROW_PREDICATES['not-completed']).length
  var parts = { completed: d.completedCount, notCompleted: notCompleted, moved: c.moved, dropped: c.dropped }
  var sum = parts.completed + parts.notCompleted + parts.moved + parts.dropped
  if (sum !== total) return null
  var offset = 0
  var segments = OUTCOME_SEGMENTS.map(function (segment) {
    var count = parts[segment.key]
    var share = (count / total) * 100
    var result = { ...segment, count: count, percent: percentOf(count, total), share: share, offset: offset }
    offset += share
    return result
  })
  var currentScope = parts.completed + parts.notCompleted
  return {
    total: total,
    segments: segments,
    currentScope: currentScope,
    completed: parts.completed,
    notCompleted: parts.notCompleted,
    completionPercent: currentScope > 0 ? percentOf(parts.completed, currentScope) : null,
    summary: total + ' tracked features: ' + segments.map(function (s) { return s.count + ' ' + s.label.toLowerCase() }).join(', ')
  }
})

function baselineSourceLabel(source) {
  if (source === 'override') return 'manual override'
  if (source === 'unknown' && currentData.value?.scopePolicyState === 'unconfigured') return 'policy not configured'
  if (source === 'unknown') return 'unknown'
  var match = /^releaseStart\+(\d+)d$/.exec(source || '')
  if (match) return 'release start + ' + match[1] + 'd'
  return source || ''
}

const filteredFeatures = computed(() => {
  var result = features.value
  if (activeFilter.value) {
    result = result.filter(function (f) {
      if (activeFilter.value === 'blocker') return f.isBlockerPriority && f.scopeChange !== 'dropped' && f.scopeChange !== 'moved'
      if (ROW_PREDICATES[activeFilter.value]) return ROW_PREDICATES[activeFilter.value](f)
      return f.scopeChange === activeFilter.value
    })
  }
  if (isComponentStatusFiltered.value) {
    result = result.filter(function (f) {
      return matchesComponents(f.components, selectedComponents.value) &&
        matchesStatus(f.status, selectedStatuses.value) &&
        matchesTeam(f.team, selectedTeams.value, f.coverage?.team)
    })
  }
  return result
})

function setFilter(type) {
  activeFilter.value = activeFilter.value === type ? null : type
}

function formatDate(dateStr) {
  if (!dateStr) return ''
  var d = new Date(dateStr + 'T00:00:00')
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function selectRelease(releaseId) {
  selectedReleaseId.value = releaseId
}

watch(selectedReleaseId, async (id) => {
  activeFilter.value = null
  clearComponentStatusFilters()
  if (id) await loadTrackingData(id)
})

// Defaults to the nearest upcoming GA from the release registry; without a usable registry
// match it falls back to the first published release.
let defaultReleaseRequest = 0
async function loadAndSelectDefaultRelease() {
  const request = ++defaultReleaseRequest
  await Promise.all([loadReleases(), loadRegistry(projectId.value)])
  if (request !== defaultReleaseRequest) return
  if (releases.value.length === 0 || selectedReleaseId.value) return
  selectedReleaseId.value = pickDefaultTrackingRelease({
    trackingReleases: releases.value,
    registryReleases: registryReleases.value,
    today: new Date()
  }) ?? releases.value[0].releaseId
}

onMounted(loadAndSelectDefaultRelease)

watch(projectId, async () => {
  selectedReleaseId.value = null
  activeFilter.value = null
  clearComponentStatusFilters()
  await loadAndSelectDefaultRelease()
}, { flush: 'sync' })
</script>

<template>
  <div>
    <!-- Header -->
    <div class="mb-5">
      <h2 class="text-lg font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
        <span class="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-gradient-to-br from-primary-500 to-primary-700 text-white">
          <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
          </svg>
        </span>
        Feature Tracking
      </h2>
      <p class="text-sm text-gray-500 dark:text-gray-400 mt-1 ml-9">
        Features committed to each release's baseline scope, and what changed since.
      </p>
    </div>

    <!-- Release selector chips -->
    <div v-if="releases.length > 0" class="mb-5">
      <div class="text-[11px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-widest mb-2 ml-0.5">Release</div>
      <div class="flex flex-wrap gap-1.5">
        <button
          v-for="r in releases"
          :key="r.releaseId"
          @click="selectRelease(r.releaseId)"
          class="relative px-3.5 py-1.5 text-sm font-semibold rounded-full transition-all duration-150"
          :class="selectedReleaseId === r.releaseId
            ? 'bg-primary-600 dark:bg-primary-500 text-white shadow-md shadow-primary-500/25 dark:shadow-primary-500/20 scale-[1.02]'
            : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:border-primary-300 dark:hover:border-primary-600 hover:text-primary-700 dark:hover:text-primary-300 hover:shadow-sm'"
        >
          {{ r.displayName }}
        </button>
      </div>
    </div>

    <div
      v-if="indexPartial"
      role="status"
      class="mb-4 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-4 py-2.5 text-xs text-amber-700 dark:text-amber-300"
    >
      Some release tracking artifacts are partial or unavailable. Their counts stay Unknown and their details are labeled unavailable.
    </div>

    <!-- WAS-query-failed warning -->
    <div
      v-if="currentData && trackingPartial"
      role="status"
      class="mb-4 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-4 py-2.5 text-xs text-amber-700 dark:text-amber-300"
    >
      This release tracking artifact is partial. Values without complete source coverage remain Unknown.
    </div>

    <div
      v-if="canRenderTrackingData && hasUnknownTeam"
      role="status"
      class="mb-4 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 px-4 py-2.5 text-xs text-gray-600 dark:text-gray-400"
    >
      Team attribution is unknown for some features. The Team filter keeps these rows under Unknown.
    </div>

    <div
      v-if="currentData && wasQueryFailed"
      class="mb-4 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-4 py-2.5 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2"
    >
      <svg class="w-4 h-4 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
        <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4.5c-.77-.833-2.694-.833-3.464 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z" />
      </svg>
      Dropped/moved feature data for this release may be incomplete — the scope-change query failed during the last data refresh.
    </div>

    <!-- Baseline not yet reached -->
    <div
      v-if="canRenderTrackingData && baselineNotYetReached"
      class="mb-4 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 px-4 py-2.5 text-xs text-blue-700 dark:text-blue-300 flex items-start gap-2"
    >
      <svg class="w-4 h-4 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
        <path stroke-linecap="round" stroke-linejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
      This release's baseline ({{ formatDate(baselineDate) }}) hasn't been reached yet — scope shown below is provisional and may still change before the freeze.
    </div>

    <!-- Release outcome: mutually exclusive outcomes across all tracked features -->
    <div
      v-if="canRenderTrackingData && !loading"
      class="mb-3 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 px-5 py-4"
    >
      <div class="flex items-center text-[11px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-3">
        Release outcome
        <AIInfoBubble hoverable label="About Release outcome" :text="METRIC_HELP.outcome" />
      </div>
      <div v-if="releaseOutcome" class="flex flex-wrap items-center gap-x-10 gap-y-4">
        <div class="relative w-28 h-28 shrink-0">
          <svg viewBox="0 0 36 36" class="w-full h-full -rotate-90" role="img" :aria-label="releaseOutcome.summary">
            <circle cx="18" cy="18" r="15.9155" fill="none" stroke-width="4" class="stroke-gray-100 dark:stroke-gray-700" />
            <template v-for="segment in releaseOutcome.segments" :key="segment.key">
              <circle
                v-if="segment.count > 0"
                cx="18" cy="18" r="15.9155" fill="none" stroke-width="4"
                :class="segment.stroke"
                :stroke-dasharray="segment.share + ' ' + (100 - segment.share)"
                :stroke-dashoffset="-segment.offset"
              />
            </template>
          </svg>
          <div class="absolute inset-0 flex flex-col items-center justify-center" aria-hidden="true">
            <span class="text-2xl font-bold leading-none text-gray-900 dark:text-gray-100">{{ releaseOutcome.total }}</span>
            <span class="mt-1 text-[11px] text-gray-500 dark:text-gray-400">tracked</span>
          </div>
        </div>
        <ul class="space-y-1.5 text-sm text-gray-600 dark:text-gray-300">
          <li v-for="segment in releaseOutcome.segments" :key="segment.key" class="flex items-center gap-2" :title="segment.description">
            <span class="inline-block w-2.5 h-2.5 rounded-full shrink-0" :class="segment.dot" aria-hidden="true" />
            <span class="w-28">{{ segment.label }}</span>
            <span class="w-8 text-right font-semibold text-gray-900 dark:text-gray-100">{{ segment.count }}</span>
            <span class="w-10 text-right text-gray-500 dark:text-gray-400">{{ segment.percent }}%</span>
          </li>
        </ul>
        <div class="min-w-[10rem]">
          <div class="text-[11px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider">Current scope completion</div>
          <div class="text-4xl font-bold text-green-600 dark:text-green-400">{{ releaseOutcome.completionPercent === null ? 'n/a' : releaseOutcome.completionPercent + '%' }}</div>
          <div class="text-sm text-gray-600 dark:text-gray-300">{{ releaseOutcome.completed }} of {{ releaseOutcome.currentScope }} {{ releaseOutcome.currentScope === 1 ? 'feature' : 'features' }} completed</div>
          <div v-if="releaseOutcome.notCompleted > 0" class="mt-1 flex items-center">
            <button
              type="button"
              class="text-xs font-semibold text-primary-600 dark:text-primary-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 rounded"
              :aria-pressed="activeFilter === 'not-completed'"
              @click="setFilter('not-completed')"
            >{{ releaseOutcome.notCompleted }} {{ releaseOutcome.notCompleted === 1 ? 'feature' : 'features' }} to review</button>
            <AIInfoBubble hoverable label="About features to review" :text="METRIC_HELP.review" />
          </div>
        </div>
      </div>
      <p v-else class="text-sm text-gray-500 dark:text-gray-400">
        The outcome breakdown is not shown because some counts are unknown or incomplete. The cards below show each published value.
      </p>
    </div>

    <!-- Summary cards: the interactive overlay button and the info bubble are siblings, never nested -->
    <div v-if="canRenderTrackingData && !loading" class="flex flex-wrap gap-3 mb-3">
      <div
        v-for="card in summaryCards"
        :key="card.key"
        @click="card.clickable ? setFilter(card.key) : undefined"
        class="relative overflow-hidden flex-1 min-w-[9.5rem] bg-white dark:bg-gray-800 rounded-xl border px-4 py-3.5 transition-all duration-150"
        :class="[
          activeFilter === card.key ? card.activeClass : 'border-gray-200 dark:border-gray-700',
          card.clickable ? 'cursor-pointer ' + card.hoverClass : ''
        ]"
      >
        <div class="absolute top-0 left-0 w-1 h-full rounded-l-xl" :class="card.accent" />
        <button
          v-if="card.clickable"
          type="button"
          class="absolute inset-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500"
          :aria-pressed="activeFilter === card.key"
          :aria-label="'Show ' + card.label + ' features'"
        />
        <div class="flex items-center text-[11px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-1.5">
          {{ card.label }}
          <AIInfoBubble class="relative z-10" hoverable :label="'About ' + card.label" :text="METRIC_HELP[card.key]" />
        </div>
        <div class="text-2xl font-bold" :class="card.valueColor">{{ card.display }}</div>
      </div>
    </div>

    <!-- Baseline context -->
    <div
      v-if="canRenderTrackingData && !loading"
      class="mb-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400"
    >
      <span class="inline-flex items-center">
        Baseline:
        <span class="ml-1 font-semibold" :class="baselineSource === 'unknown' ? 'text-gray-500 dark:text-gray-400' : 'text-gray-700 dark:text-gray-200'">{{ baselineDate ? formatDate(baselineDate) : 'Unknown' }}</span>
        <span v-if="baselineSourceLabel(baselineSource)" class="ml-1">({{ baselineSourceLabel(baselineSource) }})</span>
        <AIInfoBubble hoverable label="About the baseline" :text="METRIC_HELP.baseline" />
      </span>
      <span aria-hidden="true">·</span>
      <span>{{ displayCount(currentData.featureCount) }} tracked features</span>
    </div>

    <!-- Unknown-baseline notice -->
    <div
      v-if="canRenderTrackingData && baselineSource === 'unknown' && currentData.scopePolicyState !== 'unconfigured'"
      class="mb-4 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 px-4 py-2.5 text-xs text-gray-600 dark:text-gray-400"
    >
      No baseline could be established for this release (no override configured and no release-start date in the registry), so features can't be classified as committed/added/dropped/moved. All {{ currentData.featureCount }} features are shown as scope Unknown.
    </div>

    <div
      v-if="canRenderTrackingData && currentData.scopePolicyState === 'unconfigured'"
      role="status"
      class="mb-4 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 px-4 py-2.5 text-xs text-gray-600 dark:text-gray-400"
    >
      A scope-baseline policy is not configured for this project. Committed, added, dropped, and moved counts remain Unknown; observed Features are shown with scope Unknown.
    </div>

    <ComponentStatusFilterBar
      v-if="canRenderTrackingData && !loading"
      class="mb-5 rounded-xl border border-gray-200 dark:border-gray-700"
      :component-options="componentOptions"
      :status-options="statusOptions"
      :team-options="teamOptions"
      :selected-components="selectedComponents"
      :selected-statuses="selectedStatuses"
      :selected-teams="selectedTeams"
      @toggle-component="toggleComponent"
      @toggle-status="toggleStatus"
      @toggle-team="toggleTeam"
      @clear="clearComponentStatusFilters"
    />

    <!-- Loading state -->
    <div v-if="loading" class="flex flex-col items-center justify-center py-16 gap-3">
      <svg class="animate-spin h-8 w-8 text-primary-500" fill="none" viewBox="0 0 24 24">
        <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" />
        <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
      </svg>
      <span class="text-sm text-gray-500 dark:text-gray-400">Loading feature tracking data...</span>
    </div>

    <!-- Error state -->
    <div v-else-if="error" class="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 px-5 py-4 text-sm text-red-700 dark:text-red-400 flex items-start gap-3">
      <svg class="w-5 h-5 text-red-500 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
        <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4.5c-.77-.833-2.694-.833-3.464 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z" />
      </svg>
      {{ error }}
    </div>

    <!-- Empty state: no releases published yet -->
    <div v-else-if="releases.length === 0" class="text-center py-16 text-gray-400 dark:text-gray-500">
      <svg class="w-12 h-12 mx-auto mb-3 opacity-40" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5">
        <path stroke-linecap="round" stroke-linejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
      </svg>
      <p class="text-sm font-medium">{{ trackingState === 'unavailable' ? trackingMessage : 'No feature tracking data has been published yet.' }}</p>
    </div>

    <!-- Data table -->
    <div
      v-else-if="currentData && !canRenderTrackingData"
      role="status"
      class="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 px-5 py-4 text-sm text-gray-600 dark:text-gray-300"
    >
      {{ currentData.message || currentData.error?.message || 'Feature tracking data is unavailable for this release.' }}
    </div>

    <template v-else-if="canRenderTrackingData">
      <div
        v-if="activeFilter"
        class="mb-3 flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium bg-gray-50 dark:bg-gray-800/60 text-gray-700 dark:text-gray-300"
      >
        <svg class="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" />
        </svg>
        <span>Showing {{ FILTER_LABELS[activeFilter] || activeFilter }} features only</span>
        <button
          @click="setFilter(null)"
          class="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold hover:bg-white/50 dark:hover:bg-gray-800/50 transition-colors"
        >
          Show all tracked features
          <svg class="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5">
            <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
      <FeatureTrackingTable
        :features="filteredFeatures"
        :release-names="releaseNames"
        :empty-message="tableEmptyMessage"
        :empty-message-detail="tableEmptyMessageDetail"
      />
    </template>
  </div>
</template>
