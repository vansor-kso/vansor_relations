<script setup>
import { ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import { titleCase } from '../../lib/model.js'
import { fundingAmount, deadlineSummary, stageLabel, locationSummary } from '../../lib/funding/model.js'
import '../../styles/funding-overview.css'
const props = defineProps({ records: { type: Array, default: () => [] }, selectedId: String, canEdit: Boolean })
const emit = defineEmits(['select', 'open-page', 'assess', 'create'])
const limit = ref(30)
watch(() => props.records, () => { limit.value = 30 })
</script>
<template>
  <div class="funding-opportunities" aria-label="Funding opportunities">
    <div v-if="records.length" class="funding-opportunities-table"><table><caption class="sr-only">Funding opportunities, potential amounts and next dates</caption><thead><tr><th>Opportunity</th><th>Available funding</th><th>Next date</th><th>Next step</th></tr></thead><tbody>
      <tr v-for="record in records.slice(0, limit)" :key="record.id" :class="{ selected: record.id === selectedId }">
        <td data-label="Opportunity"><button class="funding-opportunity-name" @click="emit('select', record.id)">{{ record.name }}</button><small>{{ locationSummary(record) }}</small><span class="status-pill">{{ stageLabel(record) }}</span></td>
        <td data-label="Available funding"><span>{{ fundingAmount(record) }}</span><small>{{ record.data.amountBasis || 'Check the amount and its conditions' }}</small></td>
        <td data-label="Next date"><strong>{{ deadlineSummary(record) }}</strong><small>{{ record.data.fundingType === 'natural-benefit' ? 'In-kind support' : titleCase(record.data.fundingType) }}</small></td>
        <td data-label="Next step"><div class="funding-opportunity-actions"><NcButton variant="secondary" size="small" :aria-label="`Open full page for ${record.name}`" @click="emit('open-page', record.id)">Open</NcButton><NcButton v-if="canEdit" variant="tertiary" size="small" :aria-label="`Assess priority for ${record.name}`" @click="emit('assess', record)">Assess priority</NcButton></div></td>
      </tr>
    </tbody></table></div>
    <div v-else class="funding-dashboard-empty"><h3>No matching opportunities</h3><p>Adjust the filters or add a funding opportunity.</p><NcButton v-if="canEdit" variant="secondary" @click="emit('create', 'funding')">Add funding</NcButton></div>
    <NcButton v-if="records.length > limit" variant="tertiary" @click="limit += 30">Show more ({{ records.length - limit }} remaining)</NcButton>
  </div>
</template>
