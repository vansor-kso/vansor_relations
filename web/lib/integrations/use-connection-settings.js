import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { getIntegrationStatus, saveIntegrationSettings } from '../integrations.js'
import { connectionChanges, connectionSettings, refreshConnectionDraft } from './settings-state.js'

/** Isolate each connection's draft, errors and requests from other Settings cards. */
export function useConnectionSettings(kind, checkResources, notify) {
  const draft = reactive(connectionSettings(kind))
  const saved = ref(connectionSettings(kind))
  const status = ref(null)
  const loading = ref(false)
  const saving = ref(false)
  const error = ref('')
  const message = ref('')
  const checkedAt = ref('')
  const dirty = computed(() => Object.keys(connectionChanges(kind, draft, saved.value)).length > 0)
  let controller; let active = true

  /** Refresh uses ordinary permission-checked reads and retains unsaved choices. */
  async function refresh() {
    controller?.abort()
    const request = new AbortController(); controller = request
    loading.value = true; error.value = ''; checkedAt.value = ''
    try {
      const current = await getIntegrationStatus(request.signal)
      request.signal.throwIfAborted()
      Object.assign(draft, refreshConnectionDraft(kind, draft, saved.value, current.settings))
      saved.value = connectionSettings(kind, current.settings)
      status.value = current
      await checkResources(current, request.signal)
      request.signal.throwIfAborted()
      checkedAt.value = new Date().toISOString()
    } catch (failure) {
      if (active && controller === request && failure.name !== 'AbortError') error.value = failure.message
    } finally {
      if (active && controller === request) loading.value = false
    }
  }

  /** Save one connector only; syncing work remains an explicit, separately labelled action. */
  async function save(validate) {
    if (saving.value || loading.value || !status.value) return false
    error.value = ''; message.value = ''
    try { validate?.() } catch (failure) { error.value = failure.message; return false }
    const changes = connectionChanges(kind, draft, saved.value)
    if (!Object.keys(changes).length) return true
    saving.value = true
    try {
      const current = await saveIntegrationSettings(changes)
      if (!active) return false
      status.value = current
      saved.value = connectionSettings(kind, current.settings)
      Object.assign(draft, saved.value)
      message.value = `${kind === 'calendar' ? 'Calendar' : 'Deck'} settings saved.`
      notify?.(message.value)
      await refresh()
      return true
    } catch (failure) {
      if (active && failure.name !== 'AbortError') error.value = failure.message
      return false
    } finally { if (active) saving.value = false }
  }

  /** Reset affects only this card's local draft, never native resources or record links. */
  function reset() {
    Object.assign(draft, saved.value)
    message.value = ''; error.value = ''
    return refresh()
  }

  onMounted(refresh)
  onBeforeUnmount(() => { active = false; controller?.abort() })
  return { draft, saved, status, loading, saving, error, message, checkedAt, dirty, refresh, save, reset }
}
