import { onMounted, onBeforeUnmount, ref } from 'vue'

/** Contain keyboard focus in a modal and return focus to its opener on close. */
export function useDialog(onClose) {
  const dialog = ref(null); let opener
  function keydown(event) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); return }
    if (event.key !== 'Tab') return
    const nodes = [...(dialog.value?.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex="0"]') || [])].filter(node => node.offsetParent !== null)
    if (!nodes.length) { event.preventDefault(); return }
    const first = nodes[0]; const last = nodes.at(-1)
    if (event.shiftKey && document.activeElement === first) { last.focus(); event.preventDefault() }
    if (!event.shiftKey && document.activeElement === last) { first.focus(); event.preventDefault() }
  }
  onMounted(() => { opener = document.activeElement; requestAnimationFrame(() => dialog.value?.querySelector('input, button, select, textarea')?.focus()) })
  onBeforeUnmount(() => opener?.focus?.())
  return { dialog, keydown }
}
