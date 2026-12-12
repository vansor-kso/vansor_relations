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
  // A round opened from the map or list has its own more precise focus target.
  if (id === 'applications' && section?.contains(document.activeElement)) return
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
    <nav class="full-record-section-links" aria-label="Record sections"><NcButton size="small" v-for="section in sections" :key="section.id" :pressed="active === section.id" variant="tertiary" @click="chooseSection(section.id)">{{ section.label }}</NcButton></nav>
    <div class="full-record-sections"><slot /></div>
  </article>
</template>

<style scoped>
.full-record-page { padding: clamp(16px, 3vw, 36px); max-width: 1800px; margin-inline: auto; width: 100%; box-sizing: border-box; }
.full-record-heading { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; margin-bottom: 12px; }
.full-record-title { display: flex; align-items: center; gap: 12px; flex: 1 1 360px; min-width: 0; overflow-wrap: anywhere; }
.full-record-title h2 { font-size: clamp(20px, 3vw, 30px); line-height: 1.25; }
.full-record-title p { color: var(--color-text-maxcontrast); margin: 0 0 4px; }
.full-record-section-links { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 16px; }
.full-record-sections { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; margin-top: 20px; }
.full-record-page :deep(.drawer-scroll) { overflow: visible; padding: 18px 0; }
.full-record-page :deep(.record-summary) { padding: 8px 0; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 20px; border-block: 1px solid var(--line); }
.full-record-page :deep(.record-summary .drawer-facts) { display: flex; flex-wrap: wrap; gap: 6px 20px; margin: 0; padding: 0; border: 0; min-width: 0; }
.full-record-page :deep(.drawer-facts > div) { display: flex; align-items: baseline; column-gap: 6px; flex-wrap: wrap; }
.full-record-page :deep(.drawer-facts > div > span) { margin: 0; }
.full-record-page :deep(.record-summary .role-stack) { margin: 0; }
.full-record-page :deep(.drawer-facts strong) { min-width: 0; overflow-wrap: anywhere; }
.full-record-page :deep(.record-summary .drawer-facts > div > strong) { font-size: 14px; }
@media (max-width: 820px) {
  .full-record-heading { justify-content: space-between; gap: 4px; }
  .full-record-title { order: 3; flex-basis: 100%; }
  .full-record-section-links { gap: 4px; margin-top: 10px; }
}
.full-record-page :deep(.funding-detail-value > strong) { font-size: clamp(20px, 6vw, 30px); }
.full-record-page :deep(.drawer-section) { overflow-wrap: anywhere; }
.full-record-page :deep([data-record-section]:focus-visible) { outline: 2px solid var(--color-primary-element); outline-offset: 3px; }
@media (min-height: 650px) and (min-width: 1080px) {
  .full-record-section-links { position: sticky; top: 0; z-index: 5; flex-wrap: wrap; padding: 6px 0; background: var(--paper); border-bottom: 1px solid var(--line); }

  .full-record-page :deep([data-record-section]) { scroll-margin-top: 94px; }
}
</style>
