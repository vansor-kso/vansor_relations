<script setup>
import { computed, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import DocumentReadiness from '../documents/DocumentReadiness.vue'
import { useDocumentSummaries } from '../../composables/useDocumentSummaries.js'
import { KIND_LABELS } from '../../lib/model.js'
import { runtime } from '../../lib/api.js'

const props = defineProps({ records: { type: Array, default: () => [] } })
const emit = defineEmits(['select'])
const page = ref(1); const pageSize = 6
const candidates = computed(() => props.records.filter(record => !record.deletedAt
  && !['archived', 'cancelled'].includes(record.status) && record.data?.documentChecklist?.length)
  .sort((a, b) => ({ critical: 0, high: 1, normal: 2, low: 3 }[a.priority] ?? 2)
    - ({ critical: 0, high: 1, normal: 2, low: 3 }[b.priority] ?? 2) || a.name.localeCompare(b.name)))
const pages = computed(() => Math.max(1, Math.ceil(candidates.value.length / pageSize)))
const visible = computed(() => candidates.value.slice((page.value - 1) * pageSize, page.value * pageSize))
const { items, loading, error, refresh } = useDocumentSummaries(visible)
watch(pages, count => { page.value = Math.min(page.value, count) })
</script>

<template>
  <section v-if="candidates.length" class="overview-panel documents-overview" aria-label="Document preparation">
    <header class="overview-panel-heading"><div><h3>Document preparation</h3><p>See what is missing and which files still need review.</p></div><NcButton v-if="runtime().mode === 'nextcloud'" variant="tertiary" size="small" :disabled="loading" @click="refresh">{{ loading ? 'Checking…' : 'Refresh files' }}</NcButton></header>
    <p v-if="error" class="documents-overview-error" role="status">{{ error }} Open a record to check its Files access.</p>
    <p v-else-if="runtime().mode !== 'nextcloud'" class="muted">Open Relations inside Nextcloud to check the actual files.</p>
    <div class="documents-overview-list">
      <article v-for="record in visible" :key="record.id" class="documents-overview-row">
        <div><small>{{ KIND_LABELS[record.kind] }}</small><button class="overview-record-name" @click="emit('select', record.id)">{{ record.name }}</button></div>
        <DocumentReadiness :progress="items[record.id]?.progress" :status="loading ? 'checking' : items[record.id]?.status || 'unavailable'" compact />
        <NcButton variant="tertiary" size="small" @click="emit('select', record.id)">Open record</NcButton>
      </article>
    </div>
    <footer><span>{{ candidates.length }} {{ candidates.length === 1 ? 'record has' : 'records have' }} a checklist · requirements are set by your team.</span><div v-if="pages > 1" class="button-row"><NcButton variant="tertiary" size="small" :disabled="page === 1" @click="page--">Previous</NcButton><small>{{ page }} / {{ pages }}</small><NcButton variant="tertiary" size="small" :disabled="page === pages" @click="page++">Next</NcButton></div></footer>
  </section>
</template>

<style scoped>
.documents-overview { margin: 20px 0; min-width: 0; container-type: inline-size; }
.documents-overview-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(180px, 1fr) auto; align-items: center; gap: 18px; padding: 14px 20px; border-top: 1px solid var(--color-border); }
.documents-overview-row > div { min-width: 0; }
.documents-overview-row small { display: block; color: var(--color-text-maxcontrast); margin-bottom: 4px; }
.documents-overview-row button { overflow-wrap: anywhere; }
.documents-overview footer { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 12px 20px; font-size: 13px; color: var(--color-text-maxcontrast); }
.documents-overview-error { color: var(--color-error-text); }
@container (max-width: 700px) { .documents-overview-row { grid-template-columns: minmax(0, 1fr); gap: 8px; } .documents-overview-row > :last-child { justify-self: start; } }
@media (max-width: 760px) { .documents-overview-row { grid-template-columns: minmax(0, 1fr); gap: 8px; } .documents-overview-row > :last-child { justify-self: start; } }
</style>
