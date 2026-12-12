/** Advance only acknowledged migration steps; recover an uncertain request by reading its journal. */
export async function advanceDocumentMigration(body, { run, readStatus, stop, shouldStop = () => false, onProgress = () => {}, isCurrent = () => true }) {
  let request = body
  /** Reconcile an uncertain mutation without retrying a move or stop request. */
  async function mutate(action, payload) {
    try { return await action(payload) }
    catch (error) {
      try {
        const latest = await readStatus()
        if (isCurrent()) onProgress(latest.migration)
        error.migration = latest.migration
      } catch { /* Keep the original error; a manual refresh is needed. */ }
      throw error
    }
  }
  while (isCurrent()) {
    // Let the in-flight folder finish before stopping; aborting HTTP cannot undo a native move.
    const result = await mutate(run, request)
    if (!isCurrent()) return null
    const state = result.migration
    onProgress(state)
    if (state?.id && ['running', 'paused'].includes(state.status) && shouldStop() && stop) {
      const stopped = await mutate(stop, { migrationId: state.id })
      if (!isCurrent()) return null
      onProgress(stopped.migration)
      return stopped.migration
    }
    if (!state?.id || state.status !== 'running') return state
    request = { migrationId: state.id }
  }
  return null
}
