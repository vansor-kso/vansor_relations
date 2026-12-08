<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import NcDialog from '@nextcloud/vue/components/NcDialog'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from './Icon.vue'
import { api } from '../lib/api.js'
import { KIND_LABELS } from '../lib/model.js'
import { DELIMITERS, IMPORT_LIMITS, parseTable } from '../lib/import/csv.js'
import { IMPORT_KINDS, csvSourceRows, jsonSourceRows, mappingProblems, mappingTargets, suggestMapping } from '../lib/import/records.js'
import { buildImportPlan, rejectionReport, serverRowErrors } from '../lib/import/plan.js'
import ImportTemplates from './import/ImportTemplates.vue'

const props = defineProps({ records: { type: Array, default: () => [] }, initialKind: { type: String, default: 'organization' }, settings: { type: Object, default: () => ({}) }, recordsCapped: Boolean, workspaceId: { type: String, default: '' } })
const emit = defineEmits(['close', 'imported', 'refresh'])
const step = ref(1); const filename = ref(''); const format = ref('csv'); const text = ref(''); const table = ref(null)
const delimiter = ref('auto'); const kind = ref(props.initialKind); const mappings = ref([])
const sourceRows = ref([]); const choices = ref({}); const excluded = ref({}); const plan = ref(null); const server = ref(null)
const error = ref(''); const busy = ref(''); const importedCount = ref(null); const uncertain = ref(false); const duplicatePage = ref(0)
let requestEpoch = 0; let controller = null; let preparedWorkspace = props.workspaceId
const mixed = computed(() => mappings.value.some(mapping => mapping.target === 'kind'))
const targets = computed(() => mappingTargets(kind.value, mixed.value))
const mappingErrors = computed(() => format.value === 'csv' ? mappingProblems(mappings.value, kind.value) : [])
const rowErrors = computed(() => {
  const all = [...(plan.value?.errors || []), ...serverRowErrors(server.value, plan.value || { origins: [] })]
  return [...new Map(all.map(item => [`${item.key}:${item.message}`, item])).values()]
})
const errorRows = computed(() => new Set(rowErrors.value.map(item => item.key)).size)
const canCommit = computed(() => !busy.value && !uncertain.value && !!server.value?.valid && !rowErrors.value.length && !plan.value?.globalErrors.length && !!plan.value?.records.length && preparedWorkspace === props.workspaceId)
const visibleDuplicates = computed(() => (plan.value?.duplicates || []).slice(duplicatePage.value * 20, duplicatePage.value * 20 + 20))
const selectedCount = computed(() => plan.value?.records.length || 0)
const extraLocations = computed(() => plan.value ? plan.value.records.length - plan.value.included.length : 0)
const steps = computed(() => ['Upload', format.value === 'json' ? 'Transfer settings' : 'Map columns', 'Review', 'Import'])

/** Abort stale previews so a previous file's response cannot enable import. */
function invalidate() { requestEpoch++; controller?.abort(); controller = null; server.value = null; if (busy.value === 'preview') busy.value = '' }
function close() {
  if (busy.value) return
  if (importedCount.value !== null) emit('imported', importedCount.value)
  else { if (uncertain.value) emit('refresh'); emit('close') }
}
function goBack() { invalidate(); error.value = ''; step.value-- }
function download(contents, name, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([contents], { type }))
  const link = document.createElement('a'); link.href = url; link.download = name; link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function downloadReport() { download(rejectionReport(format.value === 'csv' ? table.value.headers : ['JSON record'], sourceRows.value, rowErrors.value, plan.value?.skipped || []), 'vansor-import-rejected-rows.csv') }
function downloadPreview() { download(JSON.stringify({ records: plan.value.records }, null, 2), 'vansor-import-preview.json', 'application/json') }
function example(column) { return table.value?.rows.map(row => row.cells[column]).find(value => value?.trim()) || 'Empty column' }

/** Surface the fields that matter when checking a research or roadmap import. */
function previewDetails(record) {
  const data = record.data || {}
  return [data.email, data.city, data.country, data.trl != null ? `TRL ${data.trl}` : '',
    Number.isFinite(data.valueAmount) ? `${data.currency || ''} ${data.valueAmount.toLocaleString()} potential value`.trim() : '',
    data.scheduledDates?.length ? `${data.scheduledDates.length} named dates` : '',
    data.deadlines?.length ? `${data.deadlines.length} application phases` : '',
    data.milestones?.length ? `${data.milestones.length} milestones` : '',
    record.roles?.join(', ')].filter(Boolean).join(' · ') || 'All mapped fields are in the preview download'
}

/** Parse locally, rebuilding suggestions when the delimiter changes. */
function parseFile() {
  invalidate(); error.value = ''; plan.value = null; choices.value = {}; excluded.value = {}
  try {
    if (format.value === 'json') sourceRows.value = jsonSourceRows(JSON.parse(text.value.replace(/^\uFEFF/, '')))
    else {
      table.value = parseTable(text.value, delimiter.value)
      if (!table.value.rows.length) throw new Error('This file has column headers but no data rows.')
      const hasKind = table.value.headers.some(header => /^(kind|record[\s_-]?(type|kind)|entity[\s_-]?type)$/i.test(header))
      mappings.value = suggestMapping(table.value.headers, kind.value, hasKind, props.settings)
    }
  } catch (failure) { table.value = null; sourceRows.value = []; error.value = failure.message }
}
async function chooseFile(event) {
  const file = event.target.files?.[0]
  if (!file) return
  invalidate(); const selection = requestEpoch; error.value = ''; filename.value = ''; table.value = null; sourceRows.value = []; plan.value = null; step.value = 1
  try {
    if (file.size > IMPORT_LIMITS.bytes) throw new Error('Choose a file smaller than 2 MiB. Split larger imports into batches.')
    if (!/\.(csv|tsv|json)$/i.test(file.name)) throw new Error('Choose a CSV, TSV or JSON file.')
    try { const buffer = await file.arrayBuffer(); if (selection !== requestEpoch) return; text.value = new TextDecoder('utf-8', { fatal: true }).decode(buffer) }
    catch { throw new Error('This file is not valid UTF-8. Export it as “CSV UTF-8” in your spreadsheet application and try again.') }
    filename.value = file.name; format.value = /\.json$/i.test(file.name) ? 'json' : 'csv'
    delimiter.value = /\.tsv$/i.test(file.name) ? '\t' : 'auto'; preparedWorkspace = props.workspaceId
    parseFile()
  } catch (failure) { error.value = failure.message }
  event.target.value = ''
}
function changeKind() { if (table.value) mappings.value = suggestMapping(table.value.headers, kind.value, mixed.value, props.settings); invalidate() }
function rebuildPlan() { invalidate(); error.value = ''; plan.value = buildImportPlan(sourceRows.value, props.records, choices.value, excluded.value) }
async function review() {
  if (mappingErrors.value.length || error.value) return
  if (format.value === 'csv') sourceRows.value = csvSourceRows(table.value, mappings.value, kind.value, props.settings)
  choices.value = {}; excluded.value = {}; duplicatePage.value = 0; preparedWorkspace = props.workspaceId
  rebuildPlan(); step.value = 3; await validatePlan()
}

/** Server validation remains authoritative for field rules, references and access. */
async function validatePlan() {
  if (!plan.value?.records.length || plan.value.globalErrors.length || uncertain.value) return false
  invalidate(); const epoch = requestEpoch; const workspace = props.workspaceId
  controller = new AbortController(); const activeController = controller
  const timer = setTimeout(() => activeController.abort(), 45000)
  busy.value = 'preview'; error.value = ''
  try {
    const result = await api('/import/preview', { method: 'POST', body: { records: plan.value.records }, signal: activeController.signal })
    if (epoch !== requestEpoch || workspace !== props.workspaceId) return false
    server.value = result; return !!result.valid && !plan.value.errors.length
  } catch (failure) {
    if (epoch === requestEpoch) error.value = failure.name === 'AbortError' ? 'Validation timed out. No records were imported. Try validation again.' : failure.message
    return false
  } finally { clearTimeout(timer); if (epoch === requestEpoch) { busy.value = ''; controller = null } }
}
async function changeChoice(key, value) { choices.value = { ...choices.value, [key]: value }; rebuildPlan(); await validatePlan() }
async function excludeInvalid() {
  const next = { ...excluded.value }
  for (const issue of rowErrors.value) next[issue.key] = [next[issue.key], issue.message].filter(Boolean).join(' | ')
  excluded.value = next; rebuildPlan(); await validatePlan()
}
async function restoreExcluded() { excluded.value = {}; rebuildPlan(); await validatePlan() }

/** Submit one create-only transaction; uncertain outcomes require a refresh before retry. */
async function commit() {
  if (!canCommit.value) return
  const workspace = props.workspaceId; step.value = 4
  if (!(await validatePlan()) || workspace !== props.workspaceId) { step.value = 3; return }
  busy.value = 'commit'; error.value = ''
  const abort = new AbortController(); const timer = setTimeout(() => abort.abort(), 90000)
  try {
    const result = await api('/import/commit', { method: 'POST', body: { records: plan.value.records, confirmed: true }, signal: abort.signal })
    importedCount.value = result.created
  } catch (failure) {
    if (!failure.status || failure.status >= 500) {
      uncertain.value = true
      error.value = 'The connection ended before the import outcome could be confirmed. Close this dialog and refresh the workspace before trying again; the server may already have saved the records.'
    } else {
      step.value = 3; server.value = failure.details?.rows ? { valid: false, rows: failure.details.rows } : null
      error.value = `${failure.message} Review and validate the selection again before retrying.`
    }
  } finally { clearTimeout(timer); busy.value = '' }
}
watch(() => props.workspaceId, () => { invalidate(); step.value = 1; filename.value = ''; table.value = null; sourceRows.value = []; plan.value = null; error.value = 'The workspace changed. Choose the file again for this workspace.' })
onBeforeUnmount(() => { requestEpoch++; controller?.abort() })
</script>

<template>
  <NcDialog :open="true" name="Import records" :no-close="!!busy" :close-on-click-outside="false" size="large" class="vansor-dialog vansor-import-dialog" @update:open="!$event && close()">
    <div class="import-wizard vansor-ui">
      <ol class="import-steps" aria-label="Import progress"><li v-for="(label, index) in steps" :key="index" :class="{ current: step === index + 1, complete: step > index + 1 }" :aria-current="step === index + 1 ? 'step' : undefined"><span>{{ index + 1 }}</span>{{ label }}</li></ol>
      <div class="modal-body import-body">
        <div v-if="error" class="message error" role="alert">{{ error }}</div>
        <template v-if="step === 1">
          <h3>Add information from a file</h3>
          <p>Add stakeholders, funding, products or work. Upload a CSV, TSV or JSON file, check its columns, then review the exact records before saving. Imports create new records; existing records are never overwritten.</p>
          <label class="upload-zone"><Icon name="upload" :size="30" /><strong>{{ filename || 'Choose a CSV, TSV or JSON file' }}</strong><span>UTF-8 · up to 2 MiB · 1,000 records including linked locations</span><input type="file" accept=".csv,.tsv,.json,text/csv,text/tab-separated-values,application/json" :disabled="!!busy" @change="chooseFile" /></label>
          <p v-if="table" class="success-note">{{ table.rows.length }} source {{ table.rows.length === 1 ? 'row' : 'rows' }} and {{ table.headers.length }} {{ table.headers.length === 1 ? 'column' : 'columns' }} found. Detected {{ DELIMITERS.find(item => item.value === table.delimiter)?.label.toLowerCase() }}.</p>
          <p v-else-if="sourceRows.length" class="success-note">{{ sourceRows.length }} JSON {{ sourceRows.length === 1 ? 'record' : 'records' }} found. Linked source IDs will be remapped to new identities.</p>
          <ImportTemplates :initial-kind="initialKind" :settings="settings" @download="download" />
          <div class="info-card"><Icon name="shield" /><p>Your file is parsed in this browser. Only mapped records are sent to Nextcloud for validation and import. Workspace IDs, owners and previous user grants do not grant any access.</p></div>
        </template>

        <template v-if="step === 2">
          <template v-if="format === 'csv'">
            <h3>Match spreadsheet columns to record fields</h3>
            <div class="import-controls"><label class="field"><span>Column delimiter</span><select v-model="delimiter" @change="parseFile"><option value="auto">Detect automatically</option><option v-for="item in DELIMITERS" :key="item.value" :value="item.value">{{ item.label }}</option></select></label><label class="field"><span>Default record kind</span><select v-model="kind" @change="changeKind"><option v-for="value in IMPORT_KINDS" :key="value" :value="value">{{ KIND_LABELS[value] || value }}</option></select></label></div>
            <p class="muted">A mapped Kind column can mix kinds or override the default. Changing the delimiter or kind rebuilds suggested mappings. Keep extra information as a custom value, or choose Ignore.</p>
            <div v-for="message in mappingErrors" :key="message" class="message warning">{{ message }}</div>
            <div v-if="table" class="import-table-wrap"><table class="import-mapping-table"><thead><tr><th>Spreadsheet column</th><th>Import into</th><th>Custom-value name</th></tr></thead><tbody><tr v-for="(header, index) in table.headers" :key="index"><td><strong>{{ header }}</strong><small :title="example(index)">{{ example(index) }}</small><span v-if="mappings[index]?.protected" class="import-protected">Account/access metadata — ignored by default</span></td><td><label :for="`import-column-${index}`" class="sr-only">Map {{ header }}</label><select :id="`import-column-${index}`" v-model="mappings[index].target" @change="invalidate"><option value="ignore">Ignore this column</option><option value="custom">Custom value</option><option v-for="target in targets" :key="target.key" :value="target.key">{{ target.label }}</option></select></td><td><label v-if="mappings[index].target === 'custom'"><span class="sr-only">Custom name for {{ header }}</span><input v-model="mappings[index].customKey" maxlength="64" @input="invalidate" /></label><span v-else class="muted">—</span></td></tr></tbody></table></div>
            <p class="page-footnote">Organisation/person addresses create separate linked Location records. Coordinates must be supplied as a pair; no address is sent for geocoding. Links accept a source ID in this file, an existing ID, or an exact unique name/email. Dates use YYYY-MM-DD. Named date columns (date1Label/date1At through date3Label/date3At) add several dates to one record; JSON columns support longer lists.</p>
          </template>
          <template v-else><h3>Transfer the JSON business records</h3><p>This file already names its fields. Its organisations, people, locations and other linked records can be transferred together.</p><ul class="import-explanation"><li>Source IDs connect records inside this file; the server assigns new IDs.</li><li>Owners become the importing user. Workspace IDs, audit fields, assignments and earlier user grants are not transferred.</li><li>Restricted records remain private to the importing owner.</li><li>Nextcloud file IDs remain source information rather than silently granting file access.</li><li>Use a server backup to restore files, users, settings and audit history.</li></ul></template>
        </template>

        <template v-if="step === 3 && plan">
          <h3>Review the import</h3>
          <div class="import-summary"><div><strong>{{ plan.sourceCount }}</strong><span>source {{ plan.sourceCount === 1 ? 'row' : 'rows' }}</span></div><div><strong>{{ selectedCount }}</strong><span>new {{ selectedCount === 1 ? 'record' : 'records' }} selected</span></div><div><strong>{{ plan.skipped.length }}</strong><span>source {{ plan.skipped.length === 1 ? 'row' : 'rows' }} skipped</span></div><div :class="{ 'danger-text': errorRows }"><strong>{{ errorRows }}</strong><span>{{ errorRows === 1 ? 'row needs' : 'rows need' }} attention</span></div></div>
          <p v-if="extraLocations" class="muted">The selected count includes {{ extraLocations }} separate linked location{{ extraLocations === 1 ? '' : 's' }} from flat address columns.</p>
          <p v-if="recordsCapped" class="message warning">The directory is only partly loaded. Duplicate and name/email checks cover accessible records currently loaded. Use exact IDs for other links; the server validates access.</p>
          <p v-for="message in plan.globalErrors" :key="message" class="message error" role="alert">{{ message }}</p>
          <section v-if="plan.duplicates.length" class="import-section"><h4>Possible duplicates · {{ plan.duplicates.length }} source {{ plan.duplicates.length === 1 ? 'row' : 'rows' }}</h4><p>Exact names, emails, registration IDs or source IDs matched accessible records or earlier rows. Each match defaults to Skip. Choose Create only for a separate new record. Skipping a row also skips its generated location.</p><div class="import-table-wrap"><table class="compact-table import-duplicates"><thead><tr><th>Source row</th><th>Possible match</th><th>Action</th></tr></thead><tbody><tr v-for="duplicate in visibleDuplicates" :key="duplicate.key"><td><strong>{{ duplicate.name }}</strong><small>Line/record {{ duplicate.line }}</small></td><td><span v-for="(match, index) in duplicate.matches.slice(0, 3)" :key="index">{{ match.record.name }} · {{ match.existing ? 'workspace' : `file row ${match.line}` }} · {{ match.reasons.join(', ') }}</span><small v-if="duplicate.matchCount > 3">{{ duplicate.matchCount - 3 }} more {{ duplicate.matchCount === 4 ? 'match' : 'matches' }}; use IDs for ambiguous links.</small></td><td><label :for="`duplicate-${duplicate.key}`" class="sr-only">Action for {{ duplicate.name }}</label><select :id="`duplicate-${duplicate.key}`" :value="choices[duplicate.key] || 'skip'" :disabled="!!busy" @change="changeChoice(duplicate.key, $event.target.value)"><option value="skip">Skip this source row</option><option value="create">Create a separate record</option></select></td></tr></tbody></table></div><div v-if="plan.duplicates.length > 20" class="import-pagination"><NcButton :disabled="!duplicatePage || !!busy" @click="duplicatePage--">Previous matches</NcButton><span>Page {{ duplicatePage + 1 }} / {{ Math.ceil(plan.duplicates.length / 20) }}</span><NcButton :disabled="(duplicatePage + 1) * 20 >= plan.duplicates.length || !!busy" @click="duplicatePage++">Next matches</NcButton></div></section>
          <div v-if="busy === 'preview'" class="import-progress" role="status"><progress aria-label="Validating records" /><span>Validating selected records and permissions with Nextcloud…</span></div>
          <section v-if="rowErrors.length" class="import-section"><h4>{{ errorRows }} source {{ errorRows === 1 ? 'row needs' : 'rows need' }} attention</h4><p>Fix the file/mapping, or explicitly exclude {{ errorRows === 1 ? 'this source row' : 'these source rows' }}. {{ errorRows === 1 ? 'Its' : 'Their' }} linked records may also need attention after exclusion.</p><div v-for="(issue, index) in rowErrors.slice(0, 30)" :key="`${issue.key}-${index}`" class="import-row-error"><strong>Line/record {{ issue.line }}</strong><span>{{ issue.message }}</span></div><p v-if="rowErrors.length > 30" class="muted">Showing 30 messages. The downloaded report includes every rejected or skipped source row.</p><div class="import-actions"><NcButton :disabled="!!busy" @click="downloadReport">Download rejected-row report</NcButton><NcButton :disabled="!!busy" @click="excludeInvalid">Exclude {{ errorRows }} {{ errorRows === 1 ? 'row' : 'rows' }} with errors</NcButton></div></section>
          <div v-if="Object.keys(excluded).length" class="import-actions"><span>{{ Object.keys(excluded).length }} source {{ Object.keys(excluded).length === 1 ? 'row' : 'rows' }} explicitly excluded.</span><NcButton :disabled="!!busy" @click="restoreExcluded">Restore excluded {{ Object.keys(excluded).length === 1 ? 'row' : 'rows' }}</NcButton></div>
          <section class="import-section"><h4>Preview of selected records</h4><p v-if="!selectedCount" class="message warning">No new records are selected. Review duplicate choices or choose another file.</p><div v-else class="import-table-wrap"><table class="compact-table"><thead><tr><th>Name</th><th>Kind</th><th>Details</th></tr></thead><tbody><tr v-for="(record, index) in plan.records.slice(0, 8)" :key="index"><td>{{ record.name }}<small>Source line/record {{ plan.origins[index].line }}</small></td><td>{{ KIND_LABELS[record.kind] || record.kind }}</td><td>{{ previewDetails(record) }}</td></tr></tbody></table></div><p v-if="selectedCount > 8" class="muted">Showing 8 of {{ selectedCount }} selected records.</p><div class="import-actions"><NcButton v-if="selectedCount" :disabled="!!busy" @click="downloadPreview">Download full mapped preview</NcButton><NcButton v-if="plan.skipped.length && !rowErrors.length" :disabled="!!busy" @click="downloadReport">Download skipped-row report</NcButton><NcButton v-if="!server && selectedCount && !busy" @click="validatePlan">Validate again</NcButton></div></section>
          <p v-if="canCommit" class="success-note"><Icon name="check" :size="17" /> Every selected record passed validation. Confirm to create {{ selectedCount }} new {{ selectedCount === 1 ? 'record' : 'records' }} in this workspace.</p>
        </template>

        <template v-if="step === 4">
          <div v-if="busy" class="import-completion" role="status"><Icon name="upload" :size="36" /><h3>{{ busy === 'preview' ? 'Checking the selection once more' : selectedCount === 1 ? 'Importing your record' : 'Importing your records' }}</h3><progress :aria-label="busy === 'preview' ? 'Final validation' : selectedCount === 1 ? 'Importing record' : 'Importing records'" /><p>Saving one validated batch. Keep this dialog open until the result is confirmed.</p></div>
          <div v-else-if="importedCount !== null" class="import-completion" role="status"><Icon name="check" :size="42" /><h3>{{ importedCount }} {{ importedCount === 1 ? 'record' : 'records' }} imported</h3><p>Your {{ importedCount === 1 ? 'record is' : 'records are' }} saved in Nextcloud. {{ plan.skipped.length ? `${plan.skipped.length} ${plan.skipped.length === 1 ? 'source row was' : 'source rows were'} skipped or excluded.` : 'Every selected source row was included.' }}</p><NcButton v-if="plan.skipped.length" @click="downloadReport">Download skipped-row report</NcButton></div>
        </template>
      </div>
      <footer class="modal-footer import-footer"><span class="muted">{{ importedCount !== null ? 'Import complete.' : 'No existing records will be overwritten.' }}</span><div><NcButton variant="secondary" :disabled="!!busy" @click="close">{{ importedCount !== null ? 'Done' : uncertain ? 'Close and refresh' : 'Cancel' }}</NcButton><NcButton v-if="step > 1 && step < 4" variant="secondary" :disabled="!!busy" @click="goBack">Back</NcButton><NcButton v-if="step === 1" variant="primary" :disabled="!!error || (!table && !sourceRows.length) || !!busy" @click="step = 2">{{ format === 'json' ? 'Transfer settings' : 'Map columns' }}</NcButton><NcButton v-if="step === 2" variant="primary" :disabled="!!error || !!mappingErrors.length || !!busy || (!table && format === 'csv')" @click="review">Review import</NcButton><NcButton v-if="step === 3" variant="primary" :disabled="!canCommit" @click="commit">Import {{ selectedCount }} {{ selectedCount === 1 ? 'record' : 'records' }}</NcButton></div></footer>
    </div>
  </NcDialog>
</template>
