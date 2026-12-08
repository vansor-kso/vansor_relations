<script setup>
import { computed, ref } from 'vue'
import { qualityQueues } from '../../lib/data-quality.js'
import { KIND_LABELS } from '../../lib/model.js'
const props = defineProps({ records: Array })
const emit = defineEmits(['select'])
const selected = ref('contact')
const queues = computed(() => qualityQueues(props.records))
const current = computed(() => queues.value.find(queue => queue.key === selected.value))
</script>
<template>
  <section class="report-card wide quality-queues">
    <div class="section-line"><div><h2>More data checks</h2><p class="muted">Choose one check, then open a record to update it.</p></div><label>Check<select v-model="selected" aria-label="Data quality check"><option v-for="queue in queues" :key="queue.key" :value="queue.key">{{ queue.title }} ({{ queue.records.length }})</option></select></label></div>
    <p class="muted">{{ current?.hint }}</p>
    <div v-if="current?.records.length" class="quality-record-list"><button v-for="record in current.records.slice(0, 30)" :key="record.id" class="quality-record" @click="emit('select', record.id)"><strong>{{ record.name }}</strong><span>{{ KIND_LABELS[record.kind] }} · {{ record.ownerName || 'Owner to add' }}</span></button></div>
    <p v-else class="success-note">No accessible active records need attention for this check.</p>
    <p v-if="current?.records.length > 30" class="page-footnote">Showing the first 30 of {{ current.records.length }} records.</p>
  </section>
</template>
<style scoped>
.quality-queues label { display: grid; gap: 5px; }
.quality-queues select { max-width: 100%; }
.quality-queues .section-line { flex-wrap: wrap; gap: 14px; }
.quality-record-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(210px, 100%), 1fr)); gap: 8px; margin-top: 12px; }
.quality-record { min-width: 0; overflow-wrap: anywhere; display: grid; gap: 3px; text-align: left; padding: 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--paper); }
.quality-record:hover { background: var(--canvas); }
.quality-record span { color: var(--muted); font-size: .9rem; }
</style>
