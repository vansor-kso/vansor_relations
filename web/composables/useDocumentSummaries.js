import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { api, runtime } from '../lib/api.js'

/** Load bounded live Files summaries without keeping a former workspace's results. */
export function createDocumentSummaryState({ request = fetchSummaries, native = () => runtime().mode === 'nextcloud' } = {}) {
  const items = ref({}); const loading = ref(false); const error = ref(''); const checkedAt = ref('')
  let generation = 0; let controller = null

  /** Cancel first: even a transport that ignores abort cannot restore stale data. */
  function stop() {
    generation++
    controller?.abort()
    controller = null
    items.value = {}; checkedAt.value = ''; loading.value = false; error.value = ''
  }

  /** Publish one complete snapshot; a failed batch never leaves false readiness behind. */
  async function load(records) {
    stop()
    if (!native()) return
    const ids = [...new Set(records.filter(record => !record.deletedAt && record.data?.documentChecklist?.length).map(record => record.id))]
    if (!ids.length) return
    const sequence = generation
    controller = new AbortController()
    const signal = controller.signal
    const current = () => generation === sequence && !signal.aborted
    loading.value = true
    const next = {}
    try {
      for (let offset = 0; offset < ids.length; offset += 50) {
        const batch = ids.slice(offset, offset + 50)
        const result = await request(batch, signal)
        if (!current()) return
        for (const item of result.items || []) if (batch.includes(item.recordId)) next[item.recordId] = item
      }
      if (current()) { items.value = next; checkedAt.value = new Date().toISOString() }
    } catch (failure) {
      if (current() && failure.name !== 'AbortError') {
        items.value = {}; checkedAt.value = ''
        error.value = failure.message || 'Document progress could not be checked. Try refreshing.'
      }
    } finally { if (current()) loading.value = false }
  }
  return { items, loading, error, checkedAt, load, stop }
}

/** Refresh the visible page only; the native API rechecks both record and Files access. */
export function useDocumentSummaries(records) {
  const state = createDocumentSummaryState()
  const snapshot = computed(() => records.value.map(record => `${record.id}:${record.revision}`).join('|'))
  const refresh = () => document.hidden ? state.stop() : state.load(records.value)
  const visibleRefresh = refresh
  const unwatch = watch(snapshot, refresh, { immediate: true })
  let timer
  onMounted(() => {
    timer = setInterval(visibleRefresh, 60000)
    window.addEventListener('focus', visibleRefresh)
    window.addEventListener('vansor-documents-changed', visibleRefresh)
    window.addEventListener('vansor-documents-checked', visibleRefresh)
    document.addEventListener('visibilitychange', visibleRefresh)
  })
  onBeforeUnmount(() => {
    unwatch(); state.stop(); clearInterval(timer)
    window.removeEventListener('focus', visibleRefresh)
    window.removeEventListener('vansor-documents-changed', visibleRefresh)
    window.removeEventListener('vansor-documents-checked', visibleRefresh)
    document.removeEventListener('visibilitychange', visibleRefresh)
  })
  return { ...state, refresh }
}

/** The server accepts at most fifty record identifiers per request. */
function fetchSummaries(ids, signal) {
  return api(`/document-workspaces/summary?ids=${encodeURIComponent(ids.join(','))}`, { signal })
}
