import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import FeatureTrackingTable from '../../client/execute/components/FeatureTrackingTable.vue'

describe('FeatureTrackingTable', function() {
  it('shows the default filter-empty message when no props are given', function() {
    var wrapper = mount(FeatureTrackingTable, { props: { features: [] } })
    expect(wrapper.text()).toContain('No features match this filter.')
  })

  it('shows a caller-supplied empty message and detail line instead of the default', function() {
    var wrapper = mount(FeatureTrackingTable, {
      props: {
        features: [],
        emptyMessage: 'No Feature-level scope was found for this release or milestone.',
        emptyMessageDetail: 'Epics may still be assigned to this milestone and are shown in Epics by Release.'
      }
    })
    expect(wrapper.text()).toContain('No Feature-level scope was found for this release or milestone.')
    expect(wrapper.text()).toContain('Epics may still be assigned to this milestone and are shown in Epics by Release.')
    expect(wrapper.text()).not.toContain('No features match this filter.')
  })

  it('does not render any empty-state message when features are present', function() {
    var wrapper = mount(FeatureTrackingTable, {
      props: {
        features: [{ key: 'OSAC-1', summary: 'Feature one', status: 'In Progress', components: [] }],
        emptyMessage: 'No Feature-level scope was found for this release or milestone.'
      }
    })
    expect(wrapper.text()).not.toContain('No Feature-level scope was found for this release or milestone.')
  })

  describe('Added From', function() {
    function scopeCell(feature, releaseNames) {
      var wrapper = mount(FeatureTrackingTable, { props: { features: [feature], releaseNames: releaseNames || {} } })
      return wrapper.find('tbody tr td:nth-child(3)')
    }
    var base = { key: 'F-1', summary: 'One', components: [], scopeChange: 'added' }

    it('names a known source release with its Fix Version', function() {
      var cell = scopeCell({ ...base, addedFrom: { type: 'release', fixVersion: '0.3', releaseId: 'rel-3' } }, { 'rel-3': 'Release 3' })
      expect(cell.text()).toContain('← Release 3 (0.3)')
    })

    it('falls back to the Fix Version when the source release is not in the registry', function() {
      var cell = scopeCell({ ...base, addedFrom: { type: 'release', fixVersion: 'Backlog', releaseId: null } })
      expect(cell.text()).toContain('← Backlog')
    })

    it('labels newly created features', function() {
      expect(scopeCell({ ...base, addedFrom: { type: 'new' } }).text()).toContain('← New')
    })

    it.each([
      ['unassigned', { type: 'unassigned' }],
      ['null', null],
      ['absent', undefined]
    ])('shows no source line when addedFrom is %s', function(_name, addedFrom) {
      var cell = scopeCell({ ...base, addedFrom: addedFrom })
      expect(cell.text()).toBe('Added')
      expect(cell.text()).not.toContain('←')
    })

    it('words the tooltip without a dangling label when the source Fix Version is unavailable', function() {
      var cell = scopeCell({ ...base, addedFrom: { type: 'release', fixVersion: null, releaseId: null } })
      expect(cell.text()).not.toContain('←')
      expect(cell.find('[title]').attributes('title')).toBe('Replaced another Fix Version')
      var named = scopeCell({ ...base, addedFrom: { type: 'release', fixVersion: '0.3', releaseId: null } })
      expect(named.find('[title]').attributes('title')).toContain('Replaced Fix Version 0.3')
    })

    it('ignores addedFrom on rows that are not added', function() {
      var cell = scopeCell({ ...base, scopeChange: null, addedFrom: { type: 'new' } })
      expect(cell.text()).not.toContain('←')
    })
  })
})
