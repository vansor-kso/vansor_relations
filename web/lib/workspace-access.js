import { ref } from 'vue'

export const WORKSPACE_ACCESS_ROLES = [
  { value: 'viewer', label: 'Viewer', detail: 'Read records that are visible to them.' },
  { value: 'editor', label: 'Editor', detail: 'Create and maintain records that are visible to them.' },
  { value: 'manager', label: 'Manager', detail: 'Manage workspace settings, membership and recovery, and see restricted records.' },
  { value: 'admin', label: 'Administrator', detail: 'Manage all workspace access, including managers and administrators. Assigned to individuals only.' },
]
const kinds = ['user', 'group', 'team']
const roleValues = WORKSPACE_ACCESS_ROLES.map(role => role.value)

/** Remount only the access panel when bootstrap changes its authorization scope. */
export function workspaceAccessScope(boot) {
  return JSON.stringify([boot.workspace.id, boot.user.id,
    boot.workspaces?.find(workspace => workspace.id === boot.workspace.id)?.role,
    boot.capabilities?.canManage, boot.capabilities?.canManageMembers, boot.capabilities?.canEdit])
}

/** Native groups and Teams can grant manager access, but never administrator access. */
export function workspaceAccessRoles(kind, canGrantManager) {
  return WORKSPACE_ACCESS_ROLES.filter(role => canGrantManager ? kind === 'user' || role.value !== 'admin' : ['viewer', 'editor'].includes(role.value))
}

/** Explain inherited access without confusing it with an editable individual grant. */
export function workspaceAccessSource(source) {
  const role = WORKSPACE_ACCESS_ROLES.find(item => item.value === source.role)?.label || source.role
  if (source.kind === 'user') return `Individual access · ${role}`
  return `${source.kind === 'team' ? 'Team' : 'Group'}: ${source.displayName || source.id} · ${role}`
}

/** Only an administrator can change an existing manager or administrator grant. */
export function canChangeAccessRole(state, role) {
  return Boolean(state?.canManageGrants && (state.canGrantManager || !['manager', 'admin'].includes(role)))
}

/** Direct grants are always included, even when the inherited roster is incomplete. */
export function isLastIndividualAdmin(state, member) {
  return member?.enabled !== false && member?.directRole === 'admin'
    && state.members.filter(person => person.enabled !== false && person.directRole === 'admin').length <= 1
}

/** Reject an unreadable response instead of claiming there are no grants or members. */
function accessSnapshot(value) {
  const text = field => typeof field === 'string' && field.trim() !== ''
  const sourceValid = source => source && kinds.includes(source.kind) && text(source.id)
    && typeof source.displayName === 'string' && roleValues.includes(source.role)
  if (!value || !Number.isInteger(value.revision) || value.revision < 1 || !roleValues.includes(value.role) || !Array.isArray(value.grants)
    || !Array.isArray(value.members) || typeof value.canManageGrants !== 'boolean'
    || typeof value.canGrantManager !== 'boolean' || typeof value.membersComplete !== 'boolean'
    || typeof value.providers?.groups?.available !== 'boolean' || typeof value.providers?.teams?.available !== 'boolean'
    || value.grants.some(grant => !grant || !text(grant.id) || !['group', 'team'].includes(grant.kind)
      || !text(grant.principalId) || typeof grant.displayName !== 'string' || !['viewer', 'editor', 'manager'].includes(grant.role)
      || typeof grant.available !== 'boolean')
    || value.members.some(member => !member || !text(member.userId) || typeof member.displayName !== 'string'
      || !roleValues.includes(member.role) || (member.directRole !== null && !roleValues.includes(member.directRole))
      || typeof member.enabled !== 'boolean' || !Array.isArray(member.sources) || member.sources.some(source => !sourceValid(source)))) {
    throw new Error('Workspace access could not be read. Refresh before changing any grants.')
  }
  return value
}

/** A grant action must name a selected native principal and an allowed role. */
function selectedPrincipal(kind, principalId, role, state) {
  if (!kinds.includes(kind) || typeof principalId !== 'string' || !principalId.trim()) throw new Error('Choose a person, Nextcloud group or Team from the search results.')
  if (!state?.canManageGrants) throw new Error('A workspace manager or administrator must change access.')
  if (role !== null && !workspaceAccessRoles(kind, state.canGrantManager).some(option => option.value === role)) throw new Error('Choose a role you can grant to this person, group or Team.')
}

/** Keep reads, search results and writes scoped to the mounted workspace panel. */
export function createWorkspaceAccessState({ request, onMembers, onChanged } = {}) {
  const data = ref(null); const loading = ref(false); const busy = ref(false); const error = ref(''); const needsRefresh = ref(false)
  const searchItems = ref([]); const searchLoading = ref(false); const searchError = ref(''); const searchHasMore = ref(false); const searchComplete = ref(false)
  let active = true; let generation = 0; let searchGeneration = 0; let readController; let searchController; let writeController

  /** Clear both visible options and any late response from the previous search. */
  function clearSearch() {
    searchGeneration++; searchController?.abort(); searchItems.value = []; searchLoading.value = false; searchError.value = ''; searchHasMore.value = false; searchComplete.value = false
  }

  /** Refresh never writes grants or treats a failed provider read as an empty workspace. */
  async function load() {
    if (!active || busy.value) return false
    readController?.abort(); clearSearch(); const token = ++generation
    readController = new AbortController(); loading.value = true; error.value = ''; data.value = null
    try {
      const current = accessSnapshot(await request('/access', { signal: readController.signal }))
      if (!active || token !== generation) return false
      data.value = current; needsRefresh.value = false; onMembers?.(current.members)
      return true
    } catch (failure) {
      if (active && token === generation && failure.name !== 'AbortError') {
        error.value = failure.message; needsRefresh.value = true
        if ([401, 403, 404].includes(failure.status)) onChanged?.()
      }
      return false
    } finally { if (active && token === generation) loading.value = false }
  }

  /** Search uses Nextcloud's filtered directory; an empty query never enumerates accounts. */
  async function search(kind, query) {
    clearSearch(); const term = String(query || '').trim()
    if (!active || !data.value?.canManageGrants || !kinds.includes(kind) || term === '') return
    if (kind !== 'user' && !data.value.providers[kind === 'group' ? 'groups' : 'teams'].available) return
    const token = searchGeneration; const scope = generation; searchController = new AbortController(); searchLoading.value = true
    try {
      const current = await request(`/access/search?${new URLSearchParams({ kind, q: term })}`, { signal: searchController.signal })
      if (!active || scope !== generation || token !== searchGeneration) return
      if (!Array.isArray(current.items) || current.items.some(item => item.kind !== kind || typeof item.id !== 'string' || !item.id || typeof item.displayName !== 'string')) throw new Error('The search results could not be read. Try again.')
      searchItems.value = current.items; searchHasMore.value = current.hasMore === true; searchComplete.value = true
    } catch (failure) {
      if (active && scope === generation && token === searchGeneration && failure.name !== 'AbortError') {
        searchError.value = failure.message
        if ([401, 403, 404].includes(failure.status)) onChanged?.()
      }
    } finally { if (active && scope === generation && token === searchGeneration) searchLoading.value = false }
  }

  /** One explicit write is followed by a fresh read; failed or uncertain writes are never retried automatically. */
  async function change(path, options, verify) {
    if (!active || loading.value || busy.value || needsRefresh.value || !data.value?.canManageGrants) return false
    const token = generation; writeController = new AbortController(); busy.value = true; error.value = ''; clearSearch()
    let accepted = false
    try {
      await request(path, { ...options, signal: writeController.signal }); accepted = true
      if (!active || token !== generation) return false
      const current = accessSnapshot(await request('/access', { signal: writeController.signal }))
      if (!active || token !== generation) return false
      data.value = current; onMembers?.(current.members)
      if (!verify(current)) throw new Error('The saved access differs from the requested change. Refresh and review the current grants before saving again.')
      onChanged?.()
      return true
    } catch (failure) {
      if (active && token === generation && failure.name !== 'AbortError') {
        error.value = failure.status === 409
          ? `${failure.message} Refresh access and review the current grants before retrying.`
          : accepted ? `${failure.message} The request was accepted, but its final access could not be confirmed. Refresh before retrying.`
            : `${failure.message} Refresh access before retrying; the request may already have taken effect.`
        needsRefresh.value = true
        if (accepted || [401, 403, 404].includes(failure.status)) onChanged?.()
      }
      return false
    } finally { if (active && token === generation) busy.value = false }
  }

  /** Upsert a selected person or a revisioned native group/Team grant. */
  async function savePrincipal(kind, principalId, role) {
    try {
      selectedPrincipal(kind, principalId, role, data.value)
      const existing = kind === 'user' ? data.value.members.find(member => member.userId === principalId)
        : data.value.grants.find(grant => grant.kind === kind && grant.principalId === principalId)
      const previousRole = kind === 'user' ? existing?.directRole : existing?.role
      if (!canChangeAccessRole(data.value, previousRole) || (kind === 'user' && !canChangeAccessRole(data.value, existing?.role))) throw new Error('An administrator must change this existing access grant.')
      if (kind === 'user' && role !== 'admin' && isLastIndividualAdmin(data.value, existing)) throw new Error('Keep at least one active individual administrator in this workspace.')
      if (kind === 'user') return change('/members', { method: 'POST', body: { userId: principalId, role } },
        current => current.members.some(member => member.userId === principalId && member.directRole === role))
      return change('/access/grants', { method: 'POST', body: { kind, principalId, role, revision: data.value.revision } },
        current => current.grants.some(grant => grant.kind === kind && grant.principalId === principalId && grant.role === role))
    } catch (failure) { error.value = failure.message; return false }
  }

  /** Remove one group/Team grant; other sources of a person's effective access are preserved. */
  async function removeGrant(grant) {
    const existing = data.value?.grants.find(item => item.id === grant?.id)
    if (!existing || !canChangeAccessRole(data.value, existing.role)) { error.value = 'Refresh access or ask an administrator to change this existing grant.'; return false }
    return change(`/access/grants/${encodeURIComponent(existing.id)}`, { method: 'DELETE', body: { revision: data.value.revision } },
      current => !current.grants.some(item => item.id === existing.id))
  }

  /** Remove only direct access, never a person's native group or Team membership. */
  async function removePerson(member, currentUserId) {
    const existing = data.value?.members.find(person => person.userId === member?.userId)
    if (!existing?.directRole || existing.userId === currentUserId || !canChangeAccessRole(data.value, existing.directRole) || !canChangeAccessRole(data.value, existing.role)
      || isLastIndividualAdmin(data.value, existing)) { error.value = 'Keep your own access and at least one individual administrator. An administrator must change protected grants.'; return false }
    return change(`/members/${encodeURIComponent(existing.userId)}`, { method: 'DELETE' },
      current => !current.members.some(person => person.userId === existing.userId && person.directRole))
  }

  /** Invalidate pending work when leaving this workspace; late responses cannot reappear in another one. */
  function stop() {
    active = false; generation++; clearSearch(); readController?.abort(); writeController?.abort()
    data.value = null; loading.value = false; busy.value = false
  }
  return { data, loading, busy, error, needsRefresh, searchItems, searchLoading, searchError, searchHasMore, searchComplete,
    load, search, clearSearch, savePrincipal, removeGrant, removePerson, stop }
}
