/** Keep newly saved records ahead of the remaining background integration scan. */
export function createPendingRecordQueue() {
  const priority = new Set()

  /** Deduplicate queued requests, but retain a new save made during that record's run. */
  function request(ids = []) {
    const newest = new Set(ids.filter(id => typeof id === 'string' && id))
    if (!newest.size) return
    // A real save must move ahead of an older hydration/revision batch, even
    // when its ID was already queued. Preserve order within the new batch.
    for (const id of priority) newest.add(id)
    priority.clear()
    for (const id of newest) priority.add(id)
  }

  /** Finish the active record before taking newly requested work; never interrupt an acknowledgement. */
  async function drain(ids, run, signal) {
    const remaining = new Set(ids)
    while (priority.size || remaining.size) {
      signal?.throwIfAborted()
      const id = (priority.size ? priority : remaining).values().next().value
      priority.delete(id); remaining.delete(id)
      await run(id)
    }
    signal?.throwIfAborted()
  }

  return { request, drain, hasPending: () => priority.size > 0 }
}
