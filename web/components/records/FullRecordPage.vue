<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcButton from '@nextcloud/vue/components/NcButton'

const props = defineProps({ name: String, title: String, subname: String, active: String, compact: Boolean, funding: Boolean })
const emit = defineEmits(['close', 'update:active', 'reveal-section'])
const page = ref(null)
const sections = computed(() => [
  { id: 'overview', label: 'Summary' }, { id: 'schedule', label: 'Schedule' },
  ...(props.funding ? [{ id: 'applications', label: 'Applications' }] : []),
  { id: 'documents', label: 'Documents' }, { id: 'work', label: 'Work' },
  { id: 'emails', label: 'Emails' }, { id: 'links', label: 'Connections' },
])

/** Full pages retain section actions that previously selected sidebar tabs. */
async function showSection(id) {
  if (!sections.value.some(section => section.id === id)) return
  emit('reveal-section', id)
  await nextTick()
  const section = page.value?.querySelector(`[data-record-section="${id}"]`)
  section?.scrollIntoView({ block: 'start' })
  section?.focus({ preventScroll: true })
}
function chooseSection(id) { if (props.active === id) showSection(id); else emit('update:active', id) }
watch(() => props.active, showSection)
onMounted(() => { if (page.value?.parentElement) page.value.parentElement.scrollTop = 0 })
</script>

<template>
  <article ref="page" class="full-record-page vansor-ui" :aria-label="name">
    <header class="full-record-heading">
      <NcButton variant="tertiary" @click="$emit('close')">Back to list / map</NcButton>
      <div class="full-record-title"><slot name="header" /><div><p>{{ subname }}</p><h2>{{ title || name }}</h2></div></div>
      <NcActions v-if="$slots['secondary-actions']" force-menu aria-label="Record actions"><slot name="secondary-actions" /></NcActions>
    </header>
    <slot name="description" />
    <nav class="full-record-section-links" aria-label="Record sections"><NcButton v-for="section in sections" :key="section.id" :pressed="active === section.id" variant="tertiary" @click="chooseSection(section.id)">{{ section.label }}</NcButton></nav>
    <div class="full-record-sections"><slot /></div>
  </article>
</template>

<style scoped>
.full-record-page { padding: clamp(16px, 3vw, 36px); max-width: 1800px; margin-inline: auto; width: 100%; box-sizing: border-box; }
.full-record-heading { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; margin-bottom: 20px; }
.full-record-title { display: flex; align-items: center; gap: 12px; flex: 1 1 360px; min-width: 0; overflow-wrap: anywhere; }
.full-record-title h2 { font-size: clamp(20px, 3vw, 30px); line-height: 1.25; }
.full-record-title p { color: var(--color-text-maxcontrast); margin: 0 0 4px; }
.full-record-section-links { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 16px; }
.full-record-sections { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; margin-top: 20px; }
.full-record-page :deep(.drawer-scroll) { overflow: visible; padding: 18px 0; }
.full-record-page :deep(.record-summary) { padding: 0; }
.full-record-page :deep(.funding-detail-value > strong) { font-size: 30px; }
.full-record-page :deep(.drawer-section) { overflow-wrap: anywhere; }
.full-record-page :deep([data-record-section]:focus-visible) { outline: 2px solid var(--color-primary-element); outline-offset: 3px; }
@media (min-height: 650px) {
  .full-record-section-links { position: sticky; top: 0; z-index: 5; flex-wrap: nowrap; overflow-x: auto; padding: 6px 0; background: var(--paper); border-bottom: 1px solid var(--line); }
  .full-record-section-links > * { flex-shrink: 0; }
  .full-record-page :deep([data-record-section]) { scroll-margin-top: 70px; }
}
</style>
