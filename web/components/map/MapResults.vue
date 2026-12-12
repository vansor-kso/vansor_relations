<script setup>
import { computed, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import StakeholderMarker from './StakeholderMarker.vue'
import { deadlineSummary, fundingAmount, locationMeaning } from '../../lib/funding/model.js'
import { titleCase } from '../../lib/model.js'
const props = defineProps({ rows: { type: Array, default: () => [] }, selectedId: String, cluster: Boolean, canEdit: Boolean })
const emit = defineEmits(['select', 'clear-cluster', 'close', 'location'])
const limit = ref(30)
const fundingMarker = { data: { mapIcon: 'investor', mapColor: 'purple' } }
const productMarker = { data: { mapIcon: 'hardware', mapColor: 'orange' } }
const shown = computed(() => props.rows.slice(0, limit.value))
watch(() => props.rows, () => { limit.value = 30 })
</script>
<template>
  <aside class="map-results" aria-label="Matching map records">
    <header><div><h3>{{ cluster ? 'Selected locations' : 'Matching records' }}</h3><span>{{ rows.length }} {{ rows.length === 1 ? 'record' : 'records' }}</span></div><NcButton variant="tertiary" size="small" aria-label="Close map results" @click="emit('close')"><template #icon><Icon name="close" :size="18" /></template></NcButton></header>
    <NcButton v-if="cluster" variant="tertiary" size="small" @click="emit('clear-cluster')">Show all matching records</NcButton>
    <div :key="cluster ? rows[0]?.record.id : 'all'" class="map-results-scroll">
      <article v-for="row in shown" :key="row.record.id" :class="{ selected: row.record.id === selectedId }">
        <small>{{ row.category === 'products' ? titleCase(row.record.data.initiativeType) : row.category === 'funding' ? 'Funding opportunity' : row.record.kind === 'person' ? 'Person' : 'Organisation' }}<span v-if="!row.mapped"> · Not mapped</span></small>
        <button class="map-result-title" @click="emit('select', row.record.id)"><StakeholderMarker :record="row.category === 'funding' ? fundingMarker : row.category === 'products' ? productMarker : row.record" :size="30" /><span>{{ row.record.name }}</span></button>
        <span>{{ row.location }}</span>
        <template v-if="row.category === 'funding'"><small>{{ locationMeaning(row.record) }}</small><p>{{ fundingAmount(row.record) }}</p><small>{{ deadlineSummary(row.record) }}</small></template>
        <template v-else-if="row.category === 'products'"><small>{{ row.meaning }}</small><small>{{ titleCase(row.record.data.stage || 'evaluating') }}</small></template>
        <small v-else>{{ row.record.roles?.join(' · ') }}</small>
        <NcButton v-if="canEdit && row.category === 'stakeholders' && !row.mapped" size="small" variant="secondary" @click="emit('location', row.record)">Add location on map</NcButton>
      </article>
      <p v-if="!rows.length" class="map-results-empty">No matching records. Select a category or adjust the filters.</p>
      <NcButton v-if="limit < rows.length" variant="tertiary" wide @click="limit += 30">Show more ({{ rows.length - limit }} remaining)</NcButton>
    </div>
  </aside>
</template>
