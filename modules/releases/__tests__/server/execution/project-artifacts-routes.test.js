import { describe, it, expect, vi } from 'vitest'

const registerExecutionRoutes = require('../../../server/execution/routes')
const registerTrackingRoutes = require('../../../server/execution/feature-tracking-routes')

function makeStorage(initial = {}) {
  const data = { ...initial }
  return {
    readFromStorage(key) {
      return data[key] === undefined ? null : JSON.parse(JSON.stringify(data[key]))
    },
    writeToStorage(key, value) { data[key] = JSON.parse(JSON.stringify(value)) },
    listStorageFiles(prefix) {
      return Object.keys(data).filter(key => key.startsWith(`${prefix}/`)).map(key => key.slice(prefix.length + 1))
    },
    snapshot() { return JSON.parse(JSON.stringify(data)) }
  }
}

function makeRouter() {
  const routes = { get: {}, post: {}, delete: {} }
  return {
    get(path, ...handlers) { routes.get[path] = handlers },
    post(path, ...handlers) { routes.post[path] = handlers },
    delete(path, ...handlers) { routes.delete[path] = handlers },
    _routes: routes
  }
}

function makeResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this },
    json(value) { this.body = value; return this }
  }
}

function makeProfile(projectId, jiraProjectKey) {
  const isOsac = projectId === 'osac'
  return {
    projectId,
    displayName: isOsac ? 'OSAC' : projectId === 'flightctl' ? 'Flight Control' : 'Bluebird',
    jiraProjectKey,
    profileRevision: 'aaaaaaaaaaaaaaaa',
    executeRevision: 'bbbbbbbbbbbbbbbb',
    execution: {
      inventory: { source: isOsac ? 'legacy-feature-store' : 'jira-issues' }
    },
    capabilities: {
      execute: { state: 'supported', artifactKey: 'releases/execution/index.json' }
    }
  }
}

function makeProjects(profiles, generationByProject = {}) {
  const byId = new Map(profiles.map(profile => [profile.projectId, profile]))
  return {
    get: projectId => byId.get(projectId) || null,
    list: () => profiles,
    resolve(projectId) {
      const profile = byId.get(projectId)
      if (!profile) return null
      const generationId = generationByProject[projectId] || 'g1'
      return {
        profile,
        generationId,
        rootKey: `projects/${projectId}/generations/${generationId}`
      }
    }
  }
}

function envelope(profile, generationId, artifactKey, data, overrides = {}) {
  return {
    schemaVersion: 1,
    projectId: profile.projectId,
    profileRevision: profile.profileRevision,
    executeRevision: profile.executeRevision,
    generationId,
    artifactKey,
    state: overrides.state || 'supported',
    freshness: overrides.freshness || 'fresh',
    partial: overrides.partial === true,
    generatedAt: '2026-10-05T10:00:00Z',
    fetchedAt: '2026-10-05T09:55:00Z',
    observedAt: '2026-10-05T09:55:00Z',
    sourceRefs: {},
    error: overrides.error || null,
    data
  }
}

function flightctlPublication(options = {}) {
  const project = makeProfile(options.projectId || 'flightctl', options.jiraProjectKey || 'EDM')
  if (options.workStatus) project.execution.workStatus = options.workStatus
  if (options.inventory) project.execution.inventory = options.inventory
  const generationId = options.generationId || 'fc-generation-1'
  const root = `projects/${project.projectId}/generations/${generationId}`
  const feature = {
    key: 'EDM-100',
    summary: 'Jira inventory item without pipeline metrics',
    status: 'Closed',
    statusCategory: 'Done',
    fixVersions: ['MVP Q1CY25'],
    epicCount: 1,
    issueCount: null,
    blockerCount: null,
    completionPct: null,
    health: null,
    executionState: 'unavailable',
    executionCoverage: 'unavailable',
    executionCoverageReason: 'no-compatible-feature-producer',
    preparationReadiness: 'unknown',
    team: null,
    coverage: { team: 'unknown', pipelineMetrics: 'unavailable', featureReadiness: 'unconfigured' },
    ...(options.featureExtras || {})
  }
  const epic = {
    key: 'EDM-200',
    summary: 'Linked Jira epic',
    status: 'Closed',
    statusCategory: 'Done',
    fixVersions: ['MVP Q1CY25'],
    fixVersionSource: 'direct',
    parentFeatureKey: 'EDM-100',
    components: ['FlightCtl-Core'],
    componentSource: 'direct',
    issues: [{ key: 'EDM-201', summary: 'Jira child', status: 'Closed', statusCategory: 'Done' }],
    executionIssueCount: null,
    doneExecutionIssueCount: null,
    issueStatusCoverage: 'complete',
    jiraStatusProgress: true,
    blockedCoverage: 'unavailable',
    producerMetricsState: 'unavailable',
    producerMetricsReason: 'no-compatible-feature-producer',
    completedViaStatus: null
  }
  const detail = {
    ...feature,
    metrics: null,
    epics: [epic],
    topology: { repos: [] },
    pullRequests: []
  }
  const releaseId = 'MVP Q1CY25'
  const trackingKey = 'releases/execution/tracking-data-MVP%20Q1CY25.json'
  const tracking = {
    projectId: project.projectId,
    releaseId,
    displayName: releaseId,
    featureCount: 1,
    baselineDate: null,
    baselineSource: 'unknown',
    scopePolicyState: 'unconfigured',
    counts: { committed: null, added: null, dropped: null, moved: null, unknown: 1, blockerPriority: 0 },
    features: [{ ...feature, scopeChange: 'unknown', isBlockerPriority: false }],
    ...(options.trackingExtras || {})
  }
  const indexData = {
    projectId: project.projectId,
    featureCount: 1,
    features: [feature],
    versionOptions: { feature: [releaseId], epics: [releaseId] },
    trackingReleases: [{ releaseId, artifactKey: trackingKey, displayName: releaseId, featureCount: 1, counts: tracking.counts }],
    coverage: { inventory: 'complete', team: 'unknown', pipelineMetrics: 'unavailable', readiness: 'unconfigured', scopeBaseline: 'unconfigured' }
  }
  const storage = makeStorage({
    [`${root}/releases/execution/index.json`]: envelope(project, generationId, 'releases/execution/index.json', indexData, options.index || {}),
    [`${root}/releases/execution/features/EDM-100.json`]: envelope(project, options.detailGenerationId || generationId, 'releases/execution/features/EDM-100.json', detail),
    [`${root}/${trackingKey}`]: envelope(project, generationId, trackingKey, tracking)
  })
  return { profile: project, projects: makeProjects([project], { [project.projectId]: generationId }), generationId, root, storage, feature, detail, releaseId, trackingKey }
}

function register(storage, projects) {
  const router = makeRouter()
  const requireAdmin = (req, res, next) => next()
  const requireScope = () => (req, res, next) => next()
  const context = {
    storage,
    projects,
    requireAuth: (req, res, next) => next(),
    requireAdmin,
    requireScope,
    registerDiagnostics: vi.fn(),
    secrets: {}
  }
  registerExecutionRoutes(router, context)
  registerTrackingRoutes(router, context)
  return router
}

describe('project-qualified Execute publication routes', () => {
  it('serves Flight Control inventory, hierarchy and release versions from one generation', () => {
    const fixture = flightctlPublication()
    const router = register(fixture.storage, fixture.projects)

    const list = makeResponse()
    router._routes.get['/features'].at(-1)({ query: { projectId: 'flightctl', status: 'Closed' } }, list)
    expect(list.body).toMatchObject({ projectId: 'flightctl', generationId: fixture.generationId, featureCount: 1 })
    expect(list.body.features[0]).toMatchObject({ key: 'EDM-100', issueCount: null, blockerCount: null, team: null })

    const detail = makeResponse()
    router._routes.get['/features/:key'].at(-1)({ params: { key: 'EDM-100' }, query: { projectId: 'flightctl' } }, detail)
    expect(detail.body).toMatchObject({ projectId: 'flightctl', key: 'EDM-100', detailState: 'supported' })
    expect(detail.body.epics[0]).toMatchObject({ key: 'EDM-200', parentFeatureKey: 'EDM-100', jiraStatusProgress: true, executionIssueCount: null })

    const versions = makeResponse()
    router._routes.get['/versions'].at(-1)({ query: { projectId: 'flightctl', scope: 'epics' } }, versions)
    expect(versions.body.versions).toEqual(['MVP Q1CY25'])

    const tree = makeResponse()
    router._routes.get['/epics'].at(-1)({ query: { projectId: 'flightctl', version: 'MVP Q1CY25' } }, tree)
    expect(tree.body.features).toHaveLength(1)
    expect(tree.body.features[0]).toMatchObject({ key: 'EDM-100', team: null, coverage: { team: 'unknown' } })
    expect(tree.body.features[0].epics[0].key).toBe('EDM-200')
  })

  it('returns the profile’s configured inactive work statuses with the Feature list only when configured', () => {
    function list(fixture) {
      const response = makeResponse()
      register(fixture.storage, fixture.projects)._routes.get['/features'].at(-1)({ query: { projectId: 'flightctl' } }, response)
      return response.body
    }
    expect(list(flightctlPublication({ workStatus: { inactiveStatuses: ['Backlog'] } })).workStatusProfile)
      .toEqual({ inactiveStatuses: ['Backlog'] })
    expect(list(flightctlPublication())).not.toHaveProperty('workStatusProfile')
  })

  it('returns terminal-outcome and Closed-visibility policy with the Feature list', () => {
    function list(fixture) {
      const response = makeResponse()
      register(fixture.storage, fixture.projects)._routes.get['/features'].at(-1)({ query: { projectId: 'flightctl' } }, response)
      return response.body
    }
    const terminalOutcomes = { completed: ['Done'], nonDelivery: ["Won't Do"] }
    const configured = list(flightctlPublication({
      workStatus: { terminalOutcomes },
      inventory: { closedFeatureVisibility: 'all' }
    }))
    expect(configured.terminalOutcomeProfile).toEqual(terminalOutcomes)
    expect(configured.closedFeatureVisibility).toBe('all')

    const defaults = list(flightctlPublication())
    expect(defaults).not.toHaveProperty('terminalOutcomeProfile')
    expect(defaults.closedFeatureVisibility).toBe('release-scoped')
    expect(list(flightctlPublication({ inventory: { closedFeatureVisibility: 'bogus' } })).closedFeatureVisibility)
      .toBe('release-scoped')
  })

  it('passes producer-published resolution and terminalOutcome through the project-qualified list unchanged', () => {
    const featureExtras = {
      resolution: { id: '10000', name: 'Done' },
      terminalOutcome: { source: 'jira-resolution', state: 'completed' }
    }
    const fixture = flightctlPublication({
      featureExtras,
      workStatus: { terminalOutcomes: { completed: ['Done'], nonDelivery: ["Won't Do"] } }
    })
    const response = makeResponse()
    register(fixture.storage, fixture.projects)._routes.get['/features'].at(-1)({ query: { projectId: 'flightctl' } }, response)
    expect(response.body.features[0]).toMatchObject(featureExtras)
  })

  describe('terminalOutcomes profile validation', () => {
    function list(terminalOutcomes) {
      const fixture = flightctlPublication({ workStatus: { terminalOutcomes } })
      const response = makeResponse()
      register(fixture.storage, fixture.projects)._routes.get['/features'].at(-1)({ query: { projectId: 'flightctl' } }, response)
      return response.body
    }

    it.each([
      ['an array', []],
      ['a string', 'Done'],
      ['an empty object', {}],
      ['a missing nonDelivery list', { completed: ['Done'] }],
      ['a non-list completed value', { completed: 'Done', nonDelivery: [] }],
      ['a blank resolution', { completed: ['Done', ' '], nonDelivery: [] }],
      ['a non-string resolution', { completed: ['Done'], nonDelivery: [1] }],
      ['both lists empty', { completed: [], nonDelivery: [] }],
      ['overlapping lists', { completed: ['Done'], nonDelivery: ['done'] }],
      ['overlap across apostrophe styles', { completed: ["Won't Do"], nonDelivery: ['Won’t Do'] }]
    ])('reports the publication unavailable for %s', (_label, terminalOutcomes) => {
      const body = list(terminalOutcomes)
      expect(body).toMatchObject({
        projectId: 'flightctl',
        state: 'unavailable',
        partial: true,
        reason: 'invalid-terminal-outcome-profile',
        featureCount: 0,
        features: []
      })
      expect(body.error).toContain('execution.workStatus.terminalOutcomes')
      expect(body).not.toHaveProperty('terminalOutcomeProfile')
    })

    it('publishes a normalized copy of a valid policy, allowing one empty list', () => {
      const body = list({ completed: ['Done'], nonDelivery: [], ignored: true })
      expect(body.terminalOutcomeProfile).toEqual({ completed: ['Done'], nonDelivery: [] })
      expect(body.features).toHaveLength(1)
      expect(list({ completed: [], nonDelivery: ["Won't Do"] }).terminalOutcomeProfile)
        .toEqual({ completed: [], nonDelivery: ["Won't Do"] })
    })

    it('keeps legacy behavior when no policy is configured', () => {
      const body = list(undefined)
      expect(body).not.toHaveProperty('terminalOutcomeProfile')
      expect(body.features).toHaveLength(1)
      expect(list(null)).not.toHaveProperty('terminalOutcomeProfile')
    })
  })

  it('reads Feature Tracking using encoded release IDs within the selected project generation', () => {
    const fixture = flightctlPublication()
    const router = register(fixture.storage, fixture.projects)

    const releases = makeResponse()
    router._routes.get['/tracking/releases'].at(-1)({ query: { projectId: 'flightctl' } }, releases)
    expect(releases.body.projectId).toBe('flightctl')
    expect(releases.body.releases[0]).toMatchObject({ releaseId: 'MVP Q1CY25', state: 'supported', counts: { committed: null, added: null, unknown: 1 } })

    const tracking = makeResponse()
    router._routes.get['/tracking/data'].at(-1)({ query: { projectId: 'flightctl', releaseId: 'MVP Q1CY25' } }, tracking)
    expect(tracking.body).toMatchObject({ projectId: 'flightctl', releaseId: 'MVP Q1CY25', state: 'supported' })
    expect(tracking.body.features[0]).toMatchObject({ key: 'EDM-100', scopeChange: 'unknown', team: null })
  })

  it('passes the published initialScopeCount, completedCount and addedFrom through, and reports null when the artifact omits it', () => {
    const addedFrom = { type: 'release', fixVersion: '0.3', releaseId: 'osac-0.3' }
    const published = flightctlPublication({
      trackingExtras: {
        initialScopeCount: 4,
        completedCount: 2,
        features: [{ key: 'EDM-100', scopeChange: 'added', addedFrom, completion: 'completed' }]
      }
    })
    const router = register(published.storage, published.projects)
    const releases = makeResponse()
    router._routes.get['/tracking/releases'].at(-1)({ query: { projectId: 'flightctl' } }, releases)
    expect(releases.body.releases[0].initialScopeCount).toBe(4)
    expect(releases.body.releases[0].completedCount).toBe(2)
    const data = makeResponse()
    router._routes.get['/tracking/data'].at(-1)({ query: { projectId: 'flightctl', releaseId: 'MVP Q1CY25' } }, data)
    expect(data.body.initialScopeCount).toBe(4)
    expect(data.body.completedCount).toBe(2)
    expect(data.body.features[0]).toMatchObject({ addedFrom, completion: 'completed' })

    const legacy = flightctlPublication()
    const legacyRouter = register(legacy.storage, legacy.projects)
    const legacyReleases = makeResponse()
    legacyRouter._routes.get['/tracking/releases'].at(-1)({ query: { projectId: 'flightctl' } }, legacyReleases)
    expect(legacyReleases.body.releases[0].initialScopeCount).toBeNull()
    expect(legacyReleases.body.releases[0].completedCount).toBeNull()
  })

  it('returns 404 for unknown projects and never uses root OSAC artifacts as a fallback', () => {
    const fixture = flightctlPublication()
    fixture.storage.writeToStorage('releases/execution/index.json', { features: [{ key: 'OSAC-1', summary: 'Root OSAC record' }] })
    const router = register(fixture.storage, fixture.projects)

    const unknown = makeResponse()
    router._routes.get['/features'].at(-1)({ query: { projectId: 'not-configured' } }, unknown)
    expect(unknown.statusCode).toBe(404)

    const flight = makeResponse()
    router._routes.get['/features'].at(-1)({ query: { projectId: 'flightctl' } }, flight)
    expect(flight.body.features.map(feature => feature.key)).toEqual(['EDM-100'])
  })

  it('returns partial detail when a feature artifact belongs to a different generation', () => {
    const fixture = flightctlPublication({ detailGenerationId: 'old-generation' })
    const router = register(fixture.storage, fixture.projects)

    const detail = makeResponse()
    router._routes.get['/features/:key'].at(-1)({ params: { key: 'EDM-100' }, query: { projectId: 'flightctl' } }, detail)
    expect(detail.body).toMatchObject({ projectId: 'flightctl', detailState: 'unavailable', partial: true, reason: 'EXECUTE_GENERATION_MISMATCH' })
    expect(detail.body.epics).toEqual([])
  })

  it('preserves publication failure state and reason when the inventory has no data', () => {
    const fixture = flightctlPublication({ index: { state: 'error', partial: true, error: { code: 'JIRA_TIMEOUT', message: 'Jira timed out' } } })
    const indexKey = `${fixture.root}/releases/execution/index.json`
    const failedIndex = fixture.storage.readFromStorage(indexKey)
    failedIndex.data = null
    fixture.storage.writeToStorage(indexKey, failedIndex)
    const router = register(fixture.storage, fixture.projects)
    const response = makeResponse()

    router._routes.get['/features'].at(-1)({ query: { projectId: 'flightctl' } }, response)
    expect(response.body).toMatchObject({ projectId: 'flightctl', state: 'error', partial: true, reason: 'JIRA_TIMEOUT', featureCount: 0 })
  })

  it('allows a third project through the same profile-driven route path', () => {
    const fixture = flightctlPublication({ projectId: 'bluebird', jiraProjectKey: 'BLUEBIRD' })
    const router = register(fixture.storage, fixture.projects)
    const response = makeResponse()

    router._routes.get['/features'].at(-1)({ query: { projectId: 'bluebird' } }, response)
    expect(response.body).toMatchObject({ projectId: 'bluebird', features: [{ key: 'EDM-100' }] })
  })

  it('rejects Flight Control refresh, config and edit actions before any OSAC mutation', async () => {
    const fixture = flightctlPublication()
    fixture.storage.writeToStorage('releases/execution/config.json', { enabled: false })
    fixture.storage.writeToStorage('releases/execution/features/EDM-100.json', { key: 'EDM-100', summary: 'OSAC root must stay untouched' })
    const before = fixture.storage.snapshot()
    const router = register(fixture.storage, fixture.projects)

    const calls = [
      ['/refresh', router._routes.post['/refresh'].at(-1), { query: { projectId: 'flightctl' }, body: {} }],
      ['/config GET', router._routes.get['/config'].at(-1), { query: { projectId: 'flightctl' }, body: {} }],
      ['/config POST', router._routes.post['/config'].at(-1), { query: { projectId: 'flightctl' }, body: { projectId: 'flightctl', enabled: true } }],
      ['/feature refresh', router._routes.post['/features/:key/refresh'].at(-1), { params: { key: 'EDM-100' }, query: { projectId: 'flightctl' }, body: {} }],
      ['/AI review bulk', router._routes.post['/ai-review/bulk'].at(-1), { query: { projectId: 'flightctl' }, body: { projectId: 'flightctl', features: [{ key: 'EDM-100', aiReview: { title: 'should not persist' } }] } }],
      ['/AI review delete', router._routes.delete['/ai-review'].at(-1), { query: { projectId: 'flightctl' }, body: {} }]
    ]
    for (const [name, handler, request] of calls) {
      const response = makeResponse()
      if (name.endsWith('GET')) handler(request, response)
      else await handler(request, response)
      expect(response.statusCode, name).toBe(409)
      expect(response.body.projectId, name).toBe('flightctl')
    }

    expect(fixture.storage.snapshot()).toEqual(before)
  })

  it('rejects conflicting project IDs in action query and body', async () => {
    const fixture = flightctlPublication()
    const router = register(fixture.storage, fixture.projects)
    const response = makeResponse()

    await router._routes.post['/config'].at(-1)({
      query: { projectId: 'flightctl' },
      body: { projectId: 'osac', enabled: true }
    }, response)

    expect(response.statusCode).toBe(400)
    expect(response.body.reason).toBe('project-context-mismatch')
  })
})

// The shell leaves projectId empty only when OSAC is the sole published project; the client
// then sends no projectId to /versions and /epics but an explicit one to /registry.
describe('single published OSAC project (empty shell project id)', () => {
  const { registerRegistryRoutes } = require('../../../server/registry')

  function singleOsac() {
    const fixture = flightctlPublication({ projectId: 'osac', jiraProjectKey: 'OSAC' })
    const published = { schemaVersion: 1, releases: [{ id: 'osac-published', fixVersions: ['MVP Q1CY25'], state: 'active', milestones: { ga: '2026-12-31' } }] }
    const legacy = { schemaVersion: 1, releases: [{ id: 'legacy-root', fixVersions: ['legacy'], state: 'active', milestones: {} }] }
    fixture.storage.writeToStorage(`${fixture.root}/releases/registry.json`,
      envelope(fixture.profile, fixture.generationId, 'releases/registry.json', published))
    fixture.storage.writeToStorage('releases/registry.json', legacy)
    const projects = {
      ...fixture.projects,
      readArtifact(projectId, artifactKey) {
        const key = `${fixture.root}/${artifactKey}`
        const value = fixture.storage.readFromStorage(key)
        return value ? { key, generationId: fixture.generationId, profile: fixture.profile, value } : null
      }
    }
    const router = register(fixture.storage, projects)
    registerRegistryRoutes(router, {
      storage: fixture.storage,
      projects,
      requireAuth: (req, res, next) => next(),
      requirePlanningManager: (req, res, next) => next(),
      requireScope: () => (req, res, next) => next()
    })
    return { router, fixture }
  }

  const call = (router, path, query) => {
    const response = makeResponse()
    router._routes.get[path].at(-1)({ query }, response)
    return response
  }

  it('serves /versions and /epics from the same project with or without an explicit projectId', () => {
    const { router, fixture } = singleOsac()
    for (const [path, extra] of [['/versions', { scope: 'epics' }], ['/epics', { version: fixture.releaseId }]]) {
      const unqualified = call(router, path, extra)
      const explicit = call(router, path, { ...extra, projectId: 'osac' })
      expect(unqualified.statusCode, path).toBe(200)
      expect(unqualified.body, path).toEqual(explicit.body)
      expect(unqualified.body.projectId, path).toBe('osac')
    }
  })

  it('reads the published project registry only when projectId is explicit', () => {
    const { router } = singleOsac()
    expect(call(router, '/registry', { projectId: 'osac' }).body.releases.map(r => r.id)).toEqual(['osac-published'])
    expect(call(router, '/registry', {}).body.releases.map(r => r.id)).toEqual(['legacy-root'])
  })

  it('requires an explicit projectId once several projects are published', () => {
    const { fixture } = singleOsac()
    const multi = register(fixture.storage, makeProjects([fixture.profile, makeProfile('flightctl', 'EDM')]))
    const response = call(multi, '/versions', { scope: 'epics' })
    expect(response.statusCode).toBe(400)
    expect(response.body.reason).toBe('project-selection-required')
  })
})
