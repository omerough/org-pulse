import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import FeatureTrackingView from '../../client/execute/views/FeatureTrackingView.vue'
import { setDefaultProjectId } from '@shared/client/composables/useProjectId.js'

const mockApiRequest = vi.fn()
const mounted = []

vi.mock('@shared/client/services/api', () => ({
  apiRequest: (...args) => mockApiRequest(...args),
  SESSION_CACHE_PREFIX: 'tt_cache:session:'
}))

const tracking = (releaseId, fixVersion, extra = {}) => ({
  releaseId, displayName: `Release ${releaseId}`, fixVersions: [fixVersion], ...extra
})
const registryRelease = (id, fixVersion, ga) => ({
  id, displayName: `Release ${id}`, fixVersions: [fixVersion], state: 'active', milestones: { ga }
})

// Published order puts the earliest-shipping release first, so only the GA dates can pick 'next'.
const PUBLISHED = [tracking('past', 'P'), tracking('next', 'N'), tracking('later', 'L')]
const REGISTRY = [
  registryRelease('past', 'P', '2026-10-01'),
  registryRelease('next', 'N', '2026-12-20'),
  registryRelease('later', 'L', '2027-03-01')
]

function dataFor(releaseId) {
  return { releaseId, displayName: `Release ${releaseId}`, fixVersions: [], features: [], counts: null }
}

function mountView() {
  const wrapper = mount(FeatureTrackingView)
  mounted.push(wrapper)
  return wrapper
}

function trackingDataIds() {
  return mockApiRequest.mock.calls
    .map(([url]) => url)
    .filter(url => url.indexOf('/tracking/data') !== -1)
    .map(url => new URL(url, 'http://x').searchParams.get('releaseId'))
}

function respond({ published = PUBLISHED, registry = () => Promise.resolve({ releases: REGISTRY }) } = {}) {
  mockApiRequest.mockImplementation(url => {
    if (url.indexOf('/tracking/releases') !== -1) return Promise.resolve({ releases: published })
    if (url.indexOf('/modules/releases/registry') !== -1) return registry(url)
    return Promise.resolve(dataFor(new URL(url, 'http://x').searchParams.get('releaseId')))
  })
}

describe('FeatureTrackingView default release', () => {
  beforeEach(() => {
    mockApiRequest.mockReset()
    setDefaultProjectId('')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 6, 12))
  })

  afterEach(() => {
    mounted.splice(0).forEach(wrapper => wrapper.unmount())
    vi.useRealTimers()
    setDefaultProjectId('')
  })

  it('defaults to the release with the nearest upcoming GA, not the first published one', async () => {
    respond()
    mountView()
    await flushPromises()
    expect(trackingDataIds()).toEqual(['next'])
  })

  it('falls back to the latest past GA once every release has shipped', async () => {
    vi.setSystemTime(new Date(2027, 5, 1, 12))
    respond()
    mountView()
    await flushPromises()
    expect(trackingDataIds()).toEqual(['later'])
  })

  it('falls back to the first published release when the registry is unavailable', async () => {
    respond({ registry: () => Promise.reject(new Error('registry down')) })
    mountView()
    await flushPromises()
    expect(trackingDataIds()).toEqual(['past'])
  })

  it('falls back to the first published release when no registry release matches', async () => {
    respond({ registry: () => Promise.resolve({ releases: [registryRelease('other', 'X', '2026-12-20')] }) })
    mountView()
    await flushPromises()
    expect(trackingDataIds()).toEqual(['past'])
  })

  it('does not default to a release whose tracking artifact is unavailable', async () => {
    respond({ published: [PUBLISHED[0], tracking('next', 'N', { state: 'unavailable' }), PUBLISHED[2]] })
    mountView()
    await flushPromises()
    expect(trackingDataIds()).toEqual(['later'])
  })

  it('keeps a release the user picks while the registry is still loading', async () => {
    let resolveRegistry
    respond({ registry: () => new Promise(resolve => { resolveRegistry = () => resolve({ releases: REGISTRY }) }) })
    const wrapper = mountView()
    await flushPromises()
    expect(trackingDataIds()).toEqual([])

    await wrapper.findAll('button').find(b => b.text().includes('Release later')).trigger('click')
    await flushPromises()
    resolveRegistry()
    await flushPromises()

    expect(trackingDataIds()).toEqual(['later'])
  })

  it('ignores a stale project\'s loader that finishes before the new project\'s registry resolves', async () => {
    const otherPublished = [tracking('o-1', 'O1'), tracking('o-2', 'O2')]
    const otherRegistry = [registryRelease('o-1', 'O1', '2027-02-01'), registryRelease('o-2', 'O2', '2026-12-12')]
    const pendingRegistry = {}
    mockApiRequest.mockImplementation(url => {
      const projectKey = url.indexOf('projectId=other') !== -1 ? 'other' : 'first'
      if (url.indexOf('/tracking/releases') !== -1) {
        return Promise.resolve({ releases: projectKey === 'other' ? otherPublished : PUBLISHED })
      }
      if (url.indexOf('/modules/releases/registry') !== -1) {
        return new Promise(resolve => {
          pendingRegistry[projectKey] = () => resolve({ releases: projectKey === 'other' ? otherRegistry : REGISTRY })
        })
      }
      return Promise.resolve(dataFor(new URL(url, 'http://x').searchParams.get('releaseId')))
    })
    setDefaultProjectId('first')
    mountView()
    await flushPromises()

    setDefaultProjectId('other')
    await flushPromises()
    pendingRegistry.first()
    await flushPromises()
    expect(trackingDataIds()).toEqual([])

    pendingRegistry.other()
    await flushPromises()
    expect(trackingDataIds()).toEqual(['o-2'])
  })

  it('re-picks per project using that project\'s registry and releases', async () => {
    const otherPublished = [tracking('o-1', 'O1'), tracking('o-2', 'O2')]
    const otherRegistry = [registryRelease('o-1', 'O1', '2027-02-01'), registryRelease('o-2', 'O2', '2026-12-12')]
    mockApiRequest.mockImplementation(url => {
      const other = url.indexOf('projectId=other') !== -1
      if (url.indexOf('/tracking/releases') !== -1) return Promise.resolve({ releases: other ? otherPublished : PUBLISHED })
      if (url.indexOf('/modules/releases/registry') !== -1) return Promise.resolve({ releases: other ? otherRegistry : REGISTRY })
      return Promise.resolve(dataFor(new URL(url, 'http://x').searchParams.get('releaseId')))
    })
    setDefaultProjectId('first')
    mountView()
    await flushPromises()
    expect(trackingDataIds()).toEqual(['next'])

    setDefaultProjectId('other')
    await flushPromises()
    expect(trackingDataIds()).toEqual(['next', 'o-2'])
    const registryUrls = mockApiRequest.mock.calls.map(([url]) => url).filter(url => url.indexOf('/registry') !== -1)
    expect(registryUrls).toEqual([
      '/modules/releases/registry?projectId=first',
      '/modules/releases/registry?projectId=other'
    ])
  })
})
