import { computed, ref } from 'vue'
import { api, setWorkspace } from '../lib/api.js'
import { blankRecord, isDone } from '../lib/model.js'

/** A replaced workspace request should not display an error in the new workspace. */
export const isWorkspaceAbort = error => error?.name === 'AbortError'

/** Central state: every successful mutation comes from the authenticated server. */
export function useWorkspace({ request = api, selectWorkspace = setWorkspace } = {}) {
  const boot = ref(null); const records = ref([]); const loading = ref(true)
  const error = ref(''); const busy = ref(false); const notices = ref([]); const capped = ref(false)
  const canEdit = computed(() => !!boot.value?.capabilities?.canEdit)
  const canManage = computed(() => !!boot.value?.capabilities?.canManage)
  const byId = computed(() => new Map(records.value.map(record => [record.id, record])))
  let noticeId = 0; let generation = 0; let mutationCount = 0
  let readSequence = 0; let recordVersion = 0
  let controller = new AbortController()

  function notify(message, type = 'success') {
    const id = ++noticeId
    notices.value.push({ id, message, type })
    setTimeout(() => { notices.value = notices.value.filter(notice => notice.id !== id) }, type === 'error' ? 10000 : 4500)
  }

  /** A request owns the workspace generation in which it was started. */
  function context() { return { generation, signal: controller.signal } }
  function current(scope) { return scope.generation === generation && !scope.signal.aborted }
  function assertCurrent(scope) {
    if (!current(scope)) throw new DOMException('The active workspace changed.', 'AbortError')
  }

  /** Cancel reads, writes and late results before activating another workspace. */
  function stopRequests() {
    generation += 1
    controller.abort()
    controller = new AbortController()
    mutationCount = 0
    busy.value = false
  }

  /** Apply only the latest read, provided no successful write changed its snapshot. */
  async function readRecords(scope) {
    const sequence = ++readSequence; const version = recordVersion
    const superseded = () => sequence !== readSequence || version !== recordVersion
    const items = []; let offset = 0; let total = 0
    do {
      assertCurrent(scope)
      if (superseded()) return
      const page = await request(`/records?limit=200&offset=${offset}`, { signal: scope.signal })
      assertCurrent(scope)
      if (superseded()) return
      items.push(...page.items); total = page.total; offset += page.items.length
      if (!page.items.length) break
    } while (offset < total && offset < 10000)
    assertCurrent(scope)
    records.value = items
    capped.value = items.length < total
  }

  async function loadRecords() {
    const scope = context()
    try { return await readRecords(scope) }
    catch (failure) { assertCurrent(scope); throw failure }
  }

  /** Publish an acknowledged connector write without waiting for the whole workspace scan. */
  function applyServerRecord(record) {
    if (!record || !boot.value || record.workspaceId !== boot.value.workspace.id || !Number.isInteger(record.revision)) return false
    const index = records.value.findIndex(item => item.id === record.id)
    // Never resurrect an inaccessible/deleted record or replace a newer local save.
    if (index < 0 || record.deletedAt || record.revision <= records.value[index].revision) return false
    recordVersion += 1
    records.value.splice(index, 1, record)
    return true
  }

  async function load(workspace) {
    stopRequests()
    const scope = context()
    loading.value = true; error.value = ''; boot.value = null
    records.value = []; capped.value = false
    try {
      selectWorkspace(workspace || '')
      const access = await request('/bootstrap', { signal: scope.signal })
      assertCurrent(scope)
      boot.value = access
      selectWorkspace(access.workspace.id)
      await readRecords(scope)
    } catch (failure) {
      if (current(scope) && !isWorkspaceAbort(failure)) { error.value = failure.message; boot.value = null }
    } finally { if (current(scope)) loading.value = false }
  }

  /** Background access checks share the active workspace's cancellation scope. */
  async function refreshAccess() {
    const scope = context()
    try {
      const access = await request('/bootstrap', { signal: scope.signal })
      assertCurrent(scope)
      boot.value = access
      await readRecords(scope)
      assertCurrent(scope)
      return access
    } catch (failure) {
      assertCurrent(scope)
      throw failure
    }
  }

  function beginMutation() {
    const scope = context()
    mutationCount += 1; busy.value = true
    return scope
  }
  function endMutation(scope) {
    if (current(scope)) { mutationCount = Math.max(0, mutationCount - 1); busy.value = mutationCount > 0 }
  }

  async function save(record) {
    const scope = beginMutation()
    try {
      const result = await request(record.id ? `/records/${encodeURIComponent(record.id)}` : '/records', {
        signal: scope.signal, method: record.id ? 'PUT' : 'POST', body: record,
      })
      assertCurrent(scope)
      recordVersion += 1
      const index = records.value.findIndex(item => item.id === result.record.id)
      if (index >= 0) records.value.splice(index, 1, result.record); else records.value.unshift(result.record)
      if (record.id && (record.visibility === 'restricted' || record.allowedUserIds?.length)) await readRecords(scope)
      assertCurrent(scope)
      notify(record.id ? 'Changes saved.' : 'Record created.')
      return result.record
    } catch (failure) {
      assertCurrent(scope)
      if ([401, 403, 404].includes(failure.status)) {
        try { await readRecords(scope) } catch { if (current(scope)) records.value = [] }
      }
      assertCurrent(scope)
      if (failure.status === 409) notify('Someone changed this record. Your draft is preserved; close it and reload before trying again.', 'error')
      throw failure
    } finally { endMutation(scope) }
  }

  async function toggleTask(task) {
    const completed = !isDone(task)
    try { await save({ ...task, status: completed ? 'completed' : 'open', data: { ...task.data, completedAt: completed ? new Date().toISOString() : null } }) }
    catch (failure) { if (!isWorkspaceAbort(failure)) notify(failure.message, 'error') }
  }
  async function archive(record) {
    try { return await save({ ...record, status: record.status === 'archived' ? 'active' : 'archived' }) }
    catch (failure) { if (!isWorkspaceAbort(failure)) notify(failure.message, 'error'); return null }
  }
  async function remove(record) {
    const scope = beginMutation()
    try {
      await request(`/records/${encodeURIComponent(record.id)}`, {
        signal: scope.signal, method: 'DELETE', body: { revision: record.revision },
      })
      assertCurrent(scope)
      recordVersion += 1
      records.value = records.value.filter(item => item.id !== record.id)
      notify('Record moved to deleted records.')
    } catch (failure) {
      assertCurrent(scope)
      throw failure
    } finally { endMutation(scope) }
  }
  const newRecord = (kind, related) => {
    const record = blankRecord(kind, boot.value?.user, related)
    if (['opportunity', 'agreement'].includes(kind)) record.data.currency = boot.value?.settings?.defaultCurrency || 'EUR'
    return record
  }
  return { boot, records, loading, error, busy, notices, capped, canEdit, canManage, byId, load, loadRecords, applyServerRecord,
    refreshAccess, stopRequests, save, archive, remove, toggleTask, notify, newRecord }
}
