import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { DEFAULT_SETTINGS } from '../../shared/constants.js'
import { workspaceAccessScope } from '../lib/workspace-access.js'

const keys = ['roles', 'staleDays', 'defaultCurrency', 'customFields']
const copy = value => JSON.parse(JSON.stringify(value))
const equal = (left, right) => JSON.stringify(left) === JSON.stringify(right)
const editable = settings => Object.fromEntries(keys.map(key => [key, copy(settings?.[key] ?? DEFAULT_SETTINGS[key])]))
const labels = { roles: 'Relationship roles', staleDays: 'Reconnect after', defaultCurrency: 'Default currency', customFields: 'Custom fields' }

/** A missing server snapshot is an error, never a request to restore default settings. */
function checkedSettings(result) {
  const value = result?.settings
  if (!value || !Array.isArray(value.roles) || !Array.isArray(value.customFields)
    || !Number.isInteger(value.staleDays) || typeof value.defaultCurrency !== 'string') {
    throw new Error('Current workspace settings could not be read. Reload Settings before saving again.')
  }
  return value
}

/** Keep Settings drafts and asynchronous work within their original access scope. */
export function useWorkspaceSettings({ boot, request, emit }) {
  const settings = reactive(editable(boot().settings))
  const rolesText = ref(settings.roles.join(', '))
  const baseline = ref(editable(boot().settings)); const server = ref(copy(baseline.value))
  const saving = ref(false); const workspaceName = ref(''); const error = ref('')
  const deleted = ref([]); const deletedLoaded = ref(false); const deletedTruncated = ref(false)
  const loadingDeleted = ref(false); const restoringId = ref('')
  const canManage = computed(() => boot().capabilities?.canManage === true)
  let active = true; let generation = 0; let controller = new AbortController()
  let deletedSequence = 0; let deletedController
  const identity = () => JSON.stringify([boot().workspace.id, boot().user.id])
  let currentIdentity = identity()

  const draft = () => ({ ...copy(settings), roles: rolesText.value.split(',').map(value => value.trim()).filter(Boolean) })
  const dirtyKeys = computed(() => keys.filter(key => !equal(draft()[key], baseline.value[key])))
  const dirty = computed(() => dirtyKeys.value.length > 0)
  const conflicts = computed(() => dirtyKeys.value.filter(key => !equal(server.value[key], baseline.value[key])
    && !equal(server.value[key], draft()[key])).map(key => labels[key]))
  const scope = () => ({ generation, signal: controller.signal })
  const current = token => active && generation === token.generation && !token.signal.aborted

  /** Refresh untouched fields while preserving edits and surfacing same-field conflicts. */
  function receive(value) {
    const next = editable(value); const local = draft()
    for (const key of keys) {
      if (equal(local[key], baseline.value[key]) || equal(local[key], next[key])) {
        settings[key] = copy(next[key]); baseline.value[key] = copy(next[key])
        if (key === 'roles') rolesText.value = next.roles.join(', ')
      }
    }
    server.value = next
  }

  /** Discard only this panel's edits, using the latest observed server settings. */
  function discardSettings() {
    Object.assign(settings, copy(server.value)); baseline.value = copy(server.value)
    rolesText.value = settings.roles.join(', '); error.value = ''
  }

  function cancelDeleted() {
    deletedSequence++; deletedController?.abort(); loadingDeleted.value = false
  }

  /** Abort pending paging and writes before a workspace, identity or role changes. */
  function reset() {
    const switched = currentIdentity !== identity(); currentIdentity = identity()
    generation++; controller.abort(); controller = new AbortController(); cancelDeleted()
    saving.value = false; restoringId.value = ''
    deleted.value = []; deletedLoaded.value = false; deletedTruncated.value = false
    if (switched) {
      workspaceName.value = ''; server.value = editable(boot().settings); discardSettings()
    } else { receive(boot().settings); error.value = '' }
  }
  watch(() => workspaceAccessScope(boot()), reset, { flush: 'sync' })
  watch(() => JSON.stringify(editable(boot().settings)), () => receive(boot().settings))
  onBeforeUnmount(() => { active = false; generation++; controller.abort(); cancelDeleted() })

  /** Send only changed fields; a refreshed conflicting draft must be reconciled first. */
  async function saveSettings() {
    if (!active || saving.value || !canManage.value || !dirty.value) return
    const token = scope(); saving.value = true; error.value = ''
    try {
      const latest = await request('/settings', { signal: token.signal })
      if (!current(token)) return
      receive(checkedSettings(latest))
      if (conflicts.value.length) throw new Error(`${conflicts.value.join(', ')} changed in another session. Review the current settings before saving your draft.`)
      const local = draft()
      const body = Object.fromEntries(dirtyKeys.value.map(key => [key, local[key]]))
      if (!Object.keys(body).length) { emit('settings', latest.settings); return }
      const result = await request('/settings', { method: 'PUT', body, signal: token.signal })
      if (!current(token)) return
      receive(checkedSettings(result)); discardSettings()
      emit('settings', result.settings); emit('notify', 'Workspace settings saved.')
    } catch (failure) {
      if (current(token) && failure.name !== 'AbortError') error.value = failure.message
    } finally { if (current(token)) saving.value = false }
  }

  /** A delayed creation response must not navigate away from a newer workspace. */
  async function createWorkspace() {
    if (!active || saving.value || !workspaceName.value.trim()) return
    const token = scope(); saving.value = true
    try {
      const result = await request('/workspaces', { method: 'POST', body: { name: workspaceName.value.trim() }, signal: token.signal })
      if (current(token)) emit('switch-workspace', result.workspace?.id || result.id)
    } catch (failure) {
      if (current(token) && failure.name !== 'AbortError') emit('notify', failure.message, 'error')
    } finally { if (current(token)) saving.value = false }
  }

  /** Never merge pages from different workspaces or let an old read undo a restore. */
  async function loadDeleted() {
    if (!active || !canManage.value || saving.value) return
    cancelDeleted(); const sequence = deletedSequence; const token = scope()
    deletedController = new AbortController(); const signal = deletedController.signal
    loadingDeleted.value = true
    try {
      const items = []; let offset = 0; let total = 0
      do {
        if (!current(token) || sequence !== deletedSequence) return
        const page = await request(`/records?includeDeleted=1&limit=200&offset=${offset}`, { signal })
        if (!current(token) || sequence !== deletedSequence) return
        items.push(...page.items); offset += page.items.length; total = page.total
        if (!page.items.length) break
      } while (offset < total && offset < 10000)
      deleted.value = items.filter(record => record.deletedAt)
      deletedTruncated.value = offset < total; deletedLoaded.value = true
    } catch (failure) {
      if (current(token) && sequence === deletedSequence && failure.name !== 'AbortError') emit('notify', failure.message, 'error')
    } finally { if (current(token) && sequence === deletedSequence) loadingDeleted.value = false }
  }

  /** Serialize restoration clicks and apply only the acknowledged current response. */
  async function restore(record) {
    if (!active || !canManage.value || saving.value) return
    cancelDeleted(); const token = scope(); saving.value = true; restoringId.value = record.id
    try {
      await request(`/records/${encodeURIComponent(record.id)}/restore`, { method: 'POST', body: { revision: record.revision }, signal: token.signal })
      if (!current(token)) return
      deleted.value = deleted.value.filter(item => item.id !== record.id)
      emit('notify', 'Record restored.'); emit('refresh')
    } catch (failure) {
      if (current(token) && failure.name !== 'AbortError') emit('notify', failure.message, 'error')
    } finally { if (current(token)) { saving.value = false; restoringId.value = '' } }
  }

  /** Explicit fictional examples remain an action for the current workspace manager. */
  async function sample() {
    if (!active || !canManage.value || saving.value) return
    const token = scope(); saving.value = true
    try {
      const result = await request('/sample-data', { method: 'POST', body: {}, signal: token.signal })
      if (!current(token)) return
      emit('notify', `${result.created} fictional sample records added.`); emit('refresh')
    } catch (failure) {
      if (current(token) && failure.name !== 'AbortError') emit('notify', failure.message, 'error')
    } finally { if (current(token)) saving.value = false }
  }

  return { settings, rolesText, saving, workspaceName, error, canManage, dirty, conflicts,
    deleted, deletedLoaded, deletedTruncated, loadingDeleted, restoringId,
    saveSettings, discardSettings, createWorkspace, loadDeleted, restore, sample }
}
