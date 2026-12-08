<script setup>
import { ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import { KIND_LABELS } from '../../lib/model.js'
import { IMPORT_KINDS } from '../../lib/import/records.js'
import { importTemplate, connectedExample } from '../../lib/import/templates.js'
import { importContract, fieldDictionaryCsv, agentInstructions } from '../../lib/import/contract.js'

const props = defineProps({ initialKind: { type: String, default: 'organization' }, settings: { type: Object, default: () => ({}) } })
const emit = defineEmits(['download'])
const kind = ref(props.initialKind)
const label = value => value === 'initiative' ? 'Products & ideas' : KIND_LABELS[value] || value
function template(mode) { emit('download', importTemplate(kind.value, mode), `relations-${kind.value}-${mode}.csv`) }
function contract() { emit('download', JSON.stringify(importContract(props.settings), null, 2), 'relations-import-contract.json', 'application/json') }
</script>

<template>
  <section class="import-template-box" aria-labelledby="import-template-heading">
    <div><h4 id="import-template-heading">Start with the right columns</h4><p>Choose what you are adding. The starter includes a fictional example you can replace. Some templates include linked supporting rows.</p></div>
    <label class="field"><span>Information to add</span><select v-model="kind"><option v-for="value in IMPORT_KINDS" :key="value" :value="value">{{ label(value) }}</option></select></label>
    <NcButton variant="secondary" @click="template('starter')"><template #icon><Icon name="download" :size="17" /></template>Download starter CSV</NcButton>
    <details class="import-agent-tools">
      <summary>Detailed templates & agent instructions</summary>
      <p>Give an analyst or agent the instructions and field contract. They can prepare one file with linked records, multiple dates, financial estimates, TRL and map styling. In Excel, save the finished sheet as <strong>CSV UTF-8</strong>.</p>
      <div class="import-actions">
        <NcButton size="small" variant="secondary" @click="template('full')">All columns CSV</NcButton>
        <NcButton size="small" variant="secondary" @click="emit('download', fieldDictionaryCsv(settings), 'relations-field-dictionary.csv')">Field dictionary</NcButton>
        <NcButton size="small" variant="secondary" @click="contract">JSON field contract</NcButton>
        <NcButton size="small" variant="secondary" @click="emit('download', agentInstructions(), 'relations-agent-instructions.md', 'text/markdown;charset=utf-8')">Agent instructions</NcButton>
        <NcButton size="small" variant="secondary" @click="emit('download', connectedExample(), 'relations-linked-example.csv')">Linked example CSV</NcButton>
      </div>
      <p class="muted">The Map, Overview, Gantt and Mindmap use the same records. Import each record once; its views update together. Imports add records and do not overwrite existing ones.</p>
      <p v-if="settings.customFields?.length" class="muted">Your field dictionary and JSON contract include this workspace’s custom fields and any required answers.</p>
    </details>
  </section>
</template>
