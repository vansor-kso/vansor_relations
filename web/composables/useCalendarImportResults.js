import { onScopeDispose, ref, watch } from 'vue'

/** Keep Calendar search results and selection tied to the visible search controls. */
export function useCalendarImportResults({ calendarKey, from, to }, search) {
  const events = ref([]); const selected = ref(new Set())
  const loading = ref(false); const searched = ref(false)
  const error = ref(''); const truncated = ref(false)
  let generation = 0; let controller

  /** Changing the calendar or dates invalidates both results and pending requests. */
  function reset() {
    generation++; controller?.abort()
    events.value = []; selected.value = new Set()
    loading.value = false; searched.value = false; truncated.value = false; error.value = ''
  }

  /** Late responses can never restore events from a different calendar or period. */
  async function load() {
    reset()
    if (!calendarKey.value || !from.value || !to.value || from.value > to.value) return
    const request = generation; controller = new AbortController()
    const signal = controller.signal; loading.value = true
    try {
      const result = await search(calendarKey.value, from.value, to.value, signal)
      if (request !== generation || signal.aborted) return
      events.value = result.items; truncated.value = Boolean(result.truncated); searched.value = true
    } catch (failure) {
      if (request === generation && !signal.aborted) error.value = failure.message
    } finally { if (request === generation) loading.value = false }
  }

  watch([calendarKey, from, to], reset, { flush: 'sync' })
  onScopeDispose(() => { generation++; controller?.abort() })
  return { events, selected, loading, searched, error, truncated, load }
}
