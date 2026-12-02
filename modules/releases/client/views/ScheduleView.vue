<template>
  <div class="max-w-5xl mx-auto py-6 px-4">
    <div class="flex items-center justify-between mb-6">
      <div>
        <h1 class="text-2xl font-bold text-gray-900 dark:text-gray-100">Release Schedule</h1>
        <p class="text-sm text-gray-500 dark:text-gray-400 mt-1">
          Milestone dates sourced from Jira release versions
        </p>
      </div>
      <button
        @click="fetchRegistry"
        :disabled="loading"
        class="px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-50 transition-colors"
      >
        {{ loading ? 'Loading...' : 'Refresh' }}
      </button>
    </div>

    <!-- Loading -->
    <div v-if="loading && !releases.length" class="text-center py-12 text-sm text-gray-500 dark:text-gray-400">
      Loading schedule...
    </div>

    <!-- Error -->
    <div
      v-else-if="error"
      class="text-center py-16 bg-white dark:bg-gray-800 rounded-lg border border-red-200 dark:border-red-700/50"
    >
      <h3 class="text-lg font-medium text-gray-900 dark:text-gray-100 mb-1">Failed to load schedule</h3>
      <p class="text-sm text-red-600 dark:text-red-400">{{ error }}</p>
      <button
        @click="fetchRegistry"
        class="mt-4 px-4 py-2 text-sm font-medium text-primary-600 dark:text-primary-400 hover:underline"
      >Try again</button>
    </div>

    <!-- Empty -->
    <div
      v-else-if="!releases.length"
      class="text-center py-16 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700"
    >
      <h3 class="text-lg font-medium text-gray-900 dark:text-gray-100 mb-1">No releases found</h3>
      <p class="text-sm text-gray-500 dark:text-gray-400">
        The release registry is empty.
      </p>
    </div>

    <template v-else>
      <div class="flex flex-wrap items-center gap-2 mb-3">
        <!-- Product filter -->
        <template v-if="products.length > 1">
          <button
            @click="selectedProduct = null"
            class="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border"
            :class="!activeProduct
              ? 'bg-primary-600 text-white border-primary-600'
              : 'bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:border-primary-300 dark:hover:border-primary-600'"
          >All</button>
          <button
            v-for="p in products"
            :key="p"
            @click="selectedProduct = p"
            class="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border"
            :class="activeProduct === p
              ? 'bg-primary-600 text-white border-primary-600'
              : 'bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:border-primary-300 dark:hover:border-primary-600'"
          >{{ p }}</button>
        </template>
        <div class="ml-auto flex items-center gap-4">
          <label
            v-if="archivedCount"
            class="inline-flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300 cursor-pointer"
          >
            <input v-model="showArchived" type="checkbox" class="rounded border-gray-300 dark:border-gray-600" />
            Show archived ({{ archivedCount }})
          </label>
          <label class="inline-flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300 cursor-pointer">
            <input
              v-model="hideReleased"
              type="checkbox"
              data-testid="hide-released"
              class="rounded border-gray-300 dark:border-gray-600"
            />
            Hide released
          </label>
        </div>
      </div>

      <!-- Version filter -->
      <div v-if="versionOptions.length > 1" class="flex flex-wrap items-center gap-1.5 mb-5" data-testid="version-filter">
        <button
          v-for="v in versionOptions"
          :key="v"
          @click="toggleVersion(v)"
          class="px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-colors border"
          :class="activeVersions.includes(v)
            ? 'bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 border-gray-900 dark:border-gray-100'
            : 'bg-white dark:bg-gray-800 text-gray-500 dark:text-gray-400 border-gray-200 dark:border-gray-600 hover:border-gray-400 dark:hover:border-gray-500'"
          :aria-pressed="activeVersions.includes(v)"
        >{{ v }}</button>
        <button
          v-if="activeVersions.length"
          @click="selectedVersions = []"
          class="px-2.5 py-0.5 rounded-full text-[11px] font-medium text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
        >Clear</button>
      </div>

      <!-- Milestone countdown cards -->
      <div v-if="milestoneCards.length" class="flex gap-4 mb-6 flex-wrap">
        <div
          v-for="card in milestoneCards"
          :key="card.releaseId + '-' + card.key"
          data-testid="milestone-countdown-card"
          class="flex-1 min-w-[140px] bg-white dark:bg-gray-800 border rounded-lg text-center py-5 px-4"
          :class="[
            card.estimated ? 'border-dashed' : '',
            card.na || card.past
              ? 'border-gray-200 dark:border-gray-700 opacity-75'
              : card.days <= 7
                ? 'border-blue-300 dark:border-blue-600'
                : 'border-gray-200 dark:border-gray-700'
          ]"
          :title="card.rule"
        >
          <div
            class="text-[42px] font-bold leading-none tabular-nums"
            :class="card.na || card.past
              ? 'text-gray-400 dark:text-gray-500'
              : card.days <= 7
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-gray-900 dark:text-gray-100'"
          >
            {{ card.na ? 'N/A' : card.past ? Math.abs(card.days) : (card.days === 0 ? 'Today' : card.days) }}
          </div>
          <div
            v-if="!card.na && (card.past || card.days !== 0)"
            class="text-[11px] font-medium uppercase tracking-wider mt-1 text-gray-400 dark:text-gray-500"
          >{{ card.past ? 'days ago' : 'days' }}</div>
          <div class="text-[13px] font-semibold text-gray-700 dark:text-gray-300 mt-2">{{ card.releaseName }}</div>
          <div class="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
            {{ card.label }}<template v-if="card.date"> · {{ formatShort(card.date) }}</template>
            <span
              v-if="card.estimated"
              data-testid="estimated-marker"
              :class="EST_MARKER_CLASS"
              :title="card.rule"
            >Est.</span>
          </div>
        </div>
      </div>

      <div
        v-if="!allSortedReleases.length"
        class="text-center py-12 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 text-sm text-gray-500 dark:text-gray-400"
      >
        No releases to show. Archived versions and release candidates are hidden.
      </div>

      <ReleaseTimeline
        v-if="allSortedReleases.length"
        :key="projectId"
        :releases="allSortedReleases"
        :focus-release-ids="focusReleaseIds"
        @select-release="toggleSelectedRelease"
      />

      <p
        v-if="hasInferredStatus"
        class="mb-3 text-xs text-gray-500 dark:text-gray-400"
        data-testid="inferred-status-note"
      >
        Status is inferred from milestone dates because Jira's released flag is not reliably maintained for this
        project. Dashed badges are inferred; solid badges are confirmed by Jira.
      </p>

      <!-- Releases table -->
      <div v-if="allSortedReleases.length" class="bg-white dark:bg-gray-900/50 rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden shadow-sm">
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead>
              <tr class="border-b border-gray-200 dark:border-gray-700 bg-gray-50/80 dark:bg-gray-800/50">
                <th class="px-4 py-2.5 text-left text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Release</th>
                <th class="px-4 py-2.5 text-left text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Status</th>
                <th
                  v-if="hasPlannedSchedule"
                  class="px-4 py-2.5 text-left text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider"
                  :title="PLANNED_SCHEDULE_NOTE"
                >Planned schedule</th>
                <th
                  v-for="column in milestoneColumns"
                  :key="column.key"
                  class="px-4 py-2.5 text-left text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider"
                >{{ column.label }}</th>
              </tr>
            </thead>
            <tbody ref="tableBody">
              <tr
                v-for="r in allSortedReleases"
                :key="r.id"
                :data-release-id="r.id"
                :data-selected="r.id === selectedReleaseId ? 'true' : undefined"
                :aria-selected="r.id === selectedReleaseId ? 'true' : undefined"
                class="border-b border-gray-100 dark:border-gray-800 last:border-0 transition-colors"
                :class="[
                  isReleased(r) ? 'opacity-75' : nextMilestoneUrgencyRow(r),
                  r.id === selectedReleaseId ? 'ring-2 ring-inset ring-primary-400 dark:ring-primary-500 bg-primary-50/60 dark:bg-primary-900/20' : ''
                ]"
              >
                <td class="px-4 py-3">
                  <a
                    v-if="releaseJiraUrl(r)"
                    :href="releaseJiraUrl(r)"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="font-semibold text-gray-900 dark:text-gray-100 hover:text-primary-600 dark:hover:text-primary-400 hover:underline"
                    :title="`Open ${r.displayName || r.id} in Jira`"
                  >{{ r.displayName || r.id }}</a>
                  <span v-else class="font-semibold text-gray-900 dark:text-gray-100">{{ r.displayName || r.id }}</span>
                </td>
                <td class="px-4 py-3">
                  <span
                    v-if="statusBadge(r)"
                    class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border"
                    :class="statusBadge(r).class"
                    :title="statusBadge(r).title"
                  >{{ statusBadge(r).text }}</span>
                  <span v-else class="text-gray-300 dark:text-gray-600">—</span>
                </td>
                <td v-if="hasPlannedSchedule" class="px-4 py-3">
                  <PlannedSchedule :release="r" />
                </td>
                <td v-for="column in milestoneColumns" :key="column.key" class="px-4 py-3">
                  <MilestoneCell
                    :milestone="resolveMilestone(r, column.key)"
                    :prev-date="previousMilestoneDate(r, column.key)"
                    :muted="isReleased(r)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted, watch, nextTick, h } from 'vue'
import { apiRequest } from '@shared/client/services/api.js'
import { useProjectId, projectQuery } from '@shared/client/composables/useProjectId.js'
import ReleaseTimeline from '../components/ReleaseTimeline.vue'
import {
  MILESTONE_DEFINITIONS,
  STATUS_LABELS,
  chronologicalMilestones,
  compareReleasesNewestFirst,
  daysFromNow,
  formatShort,
  isReleaseCandidate,
  milestoneProgress,
  releaseJiraUrl,
  releaseProduct,
  releaseStatus,
  resolveMilestone,
  resolveMilestones,
  versionName
} from '../utils/releaseSchedule.js'

const PLANNED_SCHEDULE_NOTE = 'Based on scheduled dates, not engineering progress'
const EST_MARKER_CLASS =
  'ml-1 inline-flex items-center px-1 rounded border border-dashed border-gray-400 dark:border-gray-500 text-[10px] font-medium text-gray-500 dark:text-gray-400'

// ── Data ──

const projectId = useProjectId()
const releases = ref([])
const loading = ref(true)
const error = ref(null)
const selectedProduct = ref(null)
const showArchived = ref(false)
const hideReleased = ref(false)
const selectedVersions = ref([])
const focusReleaseIds = ref([])
const selectedReleaseId = ref(null)
const tableBody = ref(null)

// Only the latest request may publish results, and `releases` always belong to
// `releasesProjectId`, so a slow response never shows another project's data.
let latestRequestId = 0
let releasesProjectId = null

async function fetchRegistry() {
  const requestId = ++latestRequestId
  const requestProjectId = projectId.value
  if (requestProjectId !== releasesProjectId) {
    releases.value = []
    selectedVersions.value = []
    focusReleaseIds.value = []
    selectedReleaseId.value = null
    releasesProjectId = requestProjectId
  }
  loading.value = true
  error.value = null
  try {
    const data = await apiRequest(`/modules/releases/registry${projectQuery(requestProjectId)}`)
    if (requestId !== latestRequestId) return
    releases.value = data.releases || []
  } catch (e) {
    if (requestId !== latestRequestId) return
    error.value = e.message || 'Failed to load schedule data'
    console.error('[schedule] Failed to fetch registry:', e)
  } finally {
    if (requestId === latestRequestId) loading.value = false
  }
}

function onKeydown(event) {
  if (event.key === 'Escape' && selectedReleaseId.value) selectedReleaseId.value = null
}

onMounted(() => {
  fetchRegistry()
  document.addEventListener('keydown', onKeydown)
})
onUnmounted(() => document.removeEventListener('keydown', onKeydown))

// Re-fetch when the project context changes
watch(projectId, () => fetchRegistry())

// ── Helpers ──

function nextMilestone(release) {
  const milestones = chronologicalMilestones(release)
  for (let i = 0; i < milestones.length; i++) {
    const days = daysFromNow(milestones[i].date)
    if (days !== null && days >= 0) return { ...milestones[i], days }
  }
  return null
}

// Nearest strictly earlier date: a same-day predecessor would make a zero-length interval.
function previousMilestoneDate(release, key) {
  const milestones = chronologicalMilestones(release)
  const current = milestones.find(m => m.key === key)
  const earlier = current ? milestones.filter(m => m.date < current.date) : []
  return earlier.length ? earlier[earlier.length - 1].date : null
}

// ── Computed ──

// Release candidates stay in the registry but are never scheduled here.
const scheduledReleases = computed(() => releases.value.filter(r => !isReleaseCandidate(r)))

const archivedCount = computed(() => scheduledReleases.value.filter(r => r.state === 'archived').length)

const listedReleases = computed(() =>
  showArchived.value ? scheduledReleases.value : scheduledReleases.value.filter(r => r.state !== 'archived')
)

const products = computed(() => [...new Set(listedReleases.value.map(releaseProduct))].sort())

const activeProduct = computed(() => (products.value.includes(selectedProduct.value) ? selectedProduct.value : null))

const productReleases = computed(() =>
  activeProduct.value
    ? listedReleases.value.filter(r => releaseProduct(r) === activeProduct.value)
    : listedReleases.value
)

const versionOptions = computed(() =>
  [...new Set(productReleases.value.slice().sort(compareReleasesNewestFirst).map(versionName))]
)

const activeVersions = computed(() => selectedVersions.value.filter(v => versionOptions.value.includes(v)))

function toggleVersion(version) {
  if (activeVersions.value.includes(version)) {
    selectedVersions.value = activeVersions.value.filter(v => v !== version)
    focusReleaseIds.value = []
    return
  }
  const matching = productReleases.value.filter(r => versionName(r) === version)
  // Selecting a released version must make it visible rather than filter it out.
  if (hideReleased.value && matching.some(isReleased)) hideReleased.value = false
  selectedVersions.value = activeVersions.value.concat(version)
  focusReleaseIds.value = matching.map(r => r.id)
}

const allSortedReleases = computed(() => {
  let filtered = productReleases.value
  if (activeVersions.value.length) filtered = filtered.filter(r => activeVersions.value.includes(versionName(r)))
  if (hideReleased.value) filtered = filtered.filter(r => !isReleased(r))
  return filtered.slice().sort((a, b) =>
    releaseProduct(a).localeCompare(releaseProduct(b)) || compareReleasesNewestFirst(a, b)
  )
})

// A milestone column is shown only when a listed release resolves it; Release Date always shows.
const milestoneColumns = computed(() =>
  MILESTONE_DEFINITIONS.filter(d =>
    d.key === 'ga' || allSortedReleases.value.some(r => resolveMilestone(r, d.key))
  )
)

const hasPlannedSchedule = computed(() => allSortedReleases.value.some(r => resolveMilestones(r).length >= 2))

const hasInferredStatus = computed(() =>
  allSortedReleases.value.some(r => {
    const status = releaseStatus(r)
    return status !== null && !status.confirmed
  })
)

function milestoneCard(release, milestone, days) {
  return {
    releaseId: release.id,
    releaseName: release.displayName || release.id,
    key: milestone.key,
    label: milestone.label,
    date: milestone.date,
    estimated: milestone.basis === 'estimated',
    rule: milestone.rule,
    days,
    past: days < 0
  }
}

// Archived rows shown via the toggle are history, not upcoming work.
const milestoneCards = computed(() => {
  const current = allSortedReleases.value.filter(r => r.state !== 'archived')
  const upcoming = []
  const past = []
  for (const release of current) {
    const released = isReleased(release)
    for (const milestone of resolveMilestones(release)) {
      const days = daysFromNow(milestone.date)
      if (days === null) continue
      if (days >= 0 && !released) upcoming.push(milestoneCard(release, milestone, days))
      else if (days < 0) past.push(milestoneCard(release, milestone, days))
    }
  }
  if (upcoming.length) return upcoming.sort((a, b) => a.days - b.days).slice(0, 4)
  if (past.length) return past.sort((a, b) => b.days - a.days).slice(0, 4)
  return current.slice(0, 4).map(release => ({
    releaseId: release.id,
    releaseName: release.displayName || release.id,
    key: 'ga',
    label: 'Release Date',
    date: null,
    days: null,
    na: true
  }))
})

// ── Selection (timeline → table) ──

function toggleSelectedRelease(releaseId) {
  selectedReleaseId.value = selectedReleaseId.value === releaseId ? null : releaseId
  if (!selectedReleaseId.value) return
  nextTick(() => {
    const rows = tableBody.value ? Array.from(tableBody.value.rows) : []
    const row = rows.find(tr => tr.dataset.releaseId === selectedReleaseId.value)
    if (row && typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  })
}

watch(allSortedReleases, list => {
  if (selectedReleaseId.value && !list.some(r => r.id === selectedReleaseId.value)) selectedReleaseId.value = null
})

function isReleased(release) {
  const status = releaseStatus(release)
  if (status) return status.key === 'released'
  const days = daysFromNow(release.milestones?.ga)
  return days !== null && days < 0
}

const STATUS_CLASSES = {
  released: 'bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-300 border-green-200 dark:border-green-700/50',
  'in-progress': 'bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-700/50'
}
const DEFAULT_STATUS_CLASS = 'bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700'

// Inferred statuses come from milestone dates, not from Jira's released flag;
// they are drawn with a dashed border and explained once by the table note.
function statusBadge(release) {
  const status = releaseStatus(release)
  if (!status) return null
  const label = STATUS_LABELS[status.key] || status.key
  return status.confirmed
    ? { text: label, class: STATUS_CLASSES[status.key] || DEFAULT_STATUS_CLASS, title: 'Confirmed by Jira' }
    : {
        text: label,
        class: `${STATUS_CLASSES[status.key] || DEFAULT_STATUS_CLASS} border-dashed`,
        title: 'Inferred from milestone dates'
      }
}

function nextMilestoneUrgencyRow(release) {
  const nm = nextMilestone(release)
  if (!nm) return ''
  if (nm.days <= 7) return 'bg-blue-50/50 dark:bg-blue-900/10'
  return ''
}

function estimatedMarker(milestone) {
  return h('span', { class: EST_MARKER_CLASS, title: milestone.rule, 'data-testid': 'estimated-marker' }, 'Est.')
}

// ── Inline sub-components ──

/**
 * Dots for the milestones a release actually has, in date order. Passed dates
 * are neutral (never "completed"): only the Status badge reports release state.
 */
const PlannedSchedule = {
  props: { release: { type: Object, required: true } },
  setup(props) {
    return () => {
      const milestones = chronologicalMilestones(props.release)
      if (milestones.length < 2) return h('span', { class: 'text-gray-300 dark:text-gray-600' }, '—')
      const nextIndex = milestones.findIndex(m => {
        const days = daysFromNow(m.date)
        return days !== null && days >= 0
      })
      const nodes = []
      milestones.forEach((m, i) => {
        if (i > 0) nodes.push(h('div', { class: 'flex-1 h-px min-w-[8px] bg-gray-300 dark:bg-gray-600' }))
        const estimated = m.basis === 'estimated'
        const state = i === nextIndex ? 'next' : nextIndex === -1 || i < nextIndex ? 'passed' : 'upcoming'
        let dotClass = 'w-2.5 h-2.5 rounded-full shrink-0 '
        if (state === 'next') {
          dotClass += estimated
            ? 'border-2 border-dashed border-blue-500 dark:border-blue-400 ring-2 ring-blue-200 dark:ring-blue-800'
            : 'bg-blue-500 dark:bg-blue-400 ring-2 ring-blue-200 dark:ring-blue-800'
        } else if (state === 'passed') {
          dotClass += estimated
            ? 'border border-dashed border-gray-500 dark:border-gray-400'
            : 'bg-gray-500 dark:bg-gray-400'
        } else {
          dotClass += estimated
            ? 'border border-dashed border-gray-400 dark:border-gray-500'
            : 'border border-gray-400 dark:border-gray-500 bg-white dark:bg-gray-800'
        }
        const title = [`${m.label}${estimated ? ' (Est.)' : ''} · ${formatShort(m.date)}`, m.rule].filter(Boolean).join('\n')
        nodes.push(h('div', {
          class: dotClass,
          title,
          'data-testid': 'planned-schedule-dot',
          'data-state': state,
          'data-basis': m.basis
        }))
      })
      const next = nextIndex === -1 ? null : milestones[nextIndex]
      return h('div', { class: 'flex flex-col gap-1 min-w-[120px]', title: PLANNED_SCHEDULE_NOTE }, [
        h('div', { class: 'flex items-center' }, nodes),
        h('span', { class: 'text-[10px] text-gray-500 dark:text-gray-400' }, next
          ? [`Next: ${next.label}`, next.basis === 'estimated' ? estimatedMarker(next) : null]
          : 'All scheduled dates passed')
      ])
    }
  }
}

const MilestoneCell = {
  props: {
    milestone: { type: Object, default: null },
    prevDate: { type: String, default: null },
    muted: { type: Boolean, default: false }
  },
  setup(props) {
    return () => {
      const milestone = props.milestone
      if (!milestone) {
        return h('span', { class: 'text-gray-300 dark:text-gray-600' }, '—')
      }
      const estimated = milestone.basis === 'estimated'
      const days = daysFromNow(milestone.date)

      const dateClass = props.muted
        ? 'text-gray-600 dark:text-gray-300'
        : 'text-gray-900 dark:text-gray-100'

      let countdownEl = null
      if (days !== null) {
        let countdownClass = 'text-[11px] tabular-nums '
        if (props.muted) {
          countdownClass += 'text-gray-500 dark:text-gray-400'
        } else if (days < 0) {
          countdownClass += 'text-gray-400 dark:text-gray-500'
        } else if (days === 0) {
          countdownClass += 'font-semibold text-blue-600 dark:text-blue-400'
        } else if (days <= 7) {
          countdownClass += 'font-medium text-blue-600 dark:text-blue-400'
        } else if (days <= 14) {
          countdownClass += 'text-blue-500 dark:text-blue-400'
        } else {
          countdownClass += 'text-gray-400 dark:text-gray-500'
        }

        let countdownText
        if (days < 0) countdownText = Math.abs(days) + 'd ago'
        else if (days === 0) countdownText = 'Today'
        else countdownText = days + 'd'

        countdownEl = h('span', { class: countdownClass }, countdownText)
      }

      // Progress from the previous resolved milestone; shown only while this one is ahead.
      let progressEl = null
      const pct = !props.muted && days !== null && days > 0 && props.prevDate
        ? milestoneProgress(milestone.date, props.prevDate)
        : null
      if (pct !== null) {
        progressEl = h('div', {
          class: 'h-1 rounded-full overflow-hidden mt-1 ' + (estimated
            ? 'border border-dashed border-gray-300 dark:border-gray-600'
            : 'bg-gray-200 dark:bg-gray-700'),
          'data-testid': 'milestone-progress'
        }, [
          h('div', {
            class: 'h-full rounded-full ' + (estimated
              ? 'bg-gray-300 dark:bg-gray-600'
              : days <= 7 ? 'bg-blue-400 dark:bg-blue-500' : 'bg-gray-400 dark:bg-gray-500'),
            style: { width: pct + '%' }
          })
        ])
      }

      return h('div', { class: 'flex flex-col', title: milestone.rule }, [
        h('span', { class: 'text-sm tabular-nums ' + dateClass }, [
          formatShort(milestone.date),
          estimated ? estimatedMarker(milestone) : null
        ]),
        countdownEl,
        progressEl
      ])
    }
  }
}
</script>
