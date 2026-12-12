/** Primary destinations follow the main jobs a Workspace user comes here to do. */
export const PRIMARY_NAVIGATION = [
  { id: 'overview', label: 'Overview', icon: 'grid', section: 'overview' },
  { id: 'map', label: 'Map', icon: 'map', section: 'map' },
  { id: 'address-book', label: 'Stakeholders', icon: 'users', section: 'stakeholders' },
  { id: 'funding-overview', label: 'Funding and Opportunities', icon: 'globe', section: 'funding' },
  { id: 'products', label: 'Products & ideas', icon: 'target', section: 'products' },
  { id: 'nextcloud-work', label: 'Work', icon: 'tasks', section: 'work' },
]

/** Less common work records remain reachable without a long permanent sidebar. */
export const WORK_VIEWS = [
  { id: 'tasks', label: 'Tasks' }, { id: 'deadlines', label: 'Deadlines' },
  { id: 'projects', label: 'Projects' }, { id: 'pipeline', label: 'Opportunities' },
  { id: 'documents', label: 'Documents' }, { id: 'agreements', label: 'Agreements' },
  { id: 'activity', label: 'Activity' }, { id: 'relationships', label: 'Connections' },
  { id: 'nextcloud-work', label: 'Deck & Calendar' },
]
export const STAKEHOLDER_VIEWS = ['stakeholder-overview', 'address-book', 'directory', 'people', 'stakeholder-mindmap']
export const VALID_VIEWS = [...new Set([
  ...PRIMARY_NAVIGATION.map(item => item.id), ...WORK_VIEWS.map(item => item.id),
  ...STAKEHOLDER_VIEWS, 'funding-map', 'funding-opportunities', 'funding-gantt', 'funding-priorities', 'funding-applications', 'settings', 'review', 'reports',
])]

/** Preserve existing deep links while selecting one unambiguous primary destination. */
export function sectionForView(view) {
  view = resolveView(view)
  if (STAKEHOLDER_VIEWS.includes(view)) return 'stakeholders'
  if (WORK_VIEWS.some(item => item.id === view)) return 'work'
  if (['funding-overview', 'funding-opportunities', 'funding-gantt', 'funding-priorities', 'funding-applications'].includes(view)) return 'funding'
  return view
}

/** Keep searches within an entity context when changing its local presentation. */
export function searchContextForView(view) {
  view = resolveView(view)
  return view === 'map' || STAKEHOLDER_VIEWS.includes(view) ? 'network' : sectionForView(view)
}

/** Historical funding-map links now open the canonical map with the funding layer. */
export function resolveView(view) { return view === 'funding-map' ? 'map' : view }

/** Only substantive drill-down filters bypass the dedicated funding overview. */
export function fundingViewForFilters(filters = {}) { return Object.values(filters).some(Boolean) ? 'funding-opportunities' : 'funding-overview' }
