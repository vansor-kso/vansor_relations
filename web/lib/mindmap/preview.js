/** Keep an open preview stable while the pointer crosses other graph items to reach it. */
export function createMindmapPreview(onChange, { schedule = setTimeout, cancel = clearTimeout, canShow = () => true } = {}) {
  let current = null
  let replacementTimer = null
  let hideTimer = null

  /** Entering the preview cancels both hiding and an incidental replacement. */
  function keep() {
    cancel(replacementTimer)
    cancel(hideTimer)
    replacementTimer = null
    hideTimer = null
  }

  /** First hover and keyboard focus are immediate; replacing a preview requires a pause. */
  function show(value, immediate = false) {
    if (!canShow()) { close(); return }
    keep()
    const sameItem = current?.type === value.type && current?.id === value.id
    if (!current || sameItem || immediate) {
      current = value
      onChange(value)
      return
    }
    replacementTimer = schedule(() => {
      replacementTimer = null
      if (!canShow()) { close(); return }
      current = value
      onChange(value)
    }, 400)
  }

  /** A brief gap between the card and preview should not dismiss the visible information. */
  function leave() {
    keep()
    hideTimer = schedule(() => {
      hideTimer = null
      current = null
      onChange(null)
    }, 1200)
  }

  /** Explicit closing, selection and dragging cancel every pending preview update. */
  function close() {
    keep()
    current = null
    onChange(null)
  }

  return { show, keep, leave, close, dispose: keep }
}
