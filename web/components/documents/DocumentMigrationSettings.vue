<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import { DOCUMENT_SECTIONS } from '../../../shared/document-workspaces.js'
import { documentMigrationStatus, pickDocumentFolder, previewDocumentMigration, runDocumentMigration, stopDocumentMigration } from '../../lib/documents/api.js'
import { advanceDocumentMigration } from '../../lib/documents/migration.js'
import { documentUrl } from '../../lib/documents/model.js'

const props = defineProps({ revision: Number, disabled: Boolean, workspaceId: String })
const emit = defineEmits(['changed', 'notify'])
const section = ref('funding'); const destination = ref(null); const includeRestricted = ref(false)
const plan = ref(null); const state = ref(null); const error = ref(''); const busy = ref(false)
const moving = ref(false); const stopRequested = ref(false)
const confirmAccess = ref(false); const confirmRestricted = ref(false)
let generation = 0
const active = computed(() => ['running', 'paused'].includes(state.value?.status))
const locked = computed(() => props.disabled || busy.value)
const actions = { move: 'Move', keep: 'Already here', excluded: 'Keep in current folder', blocked: 'Needs attention' }
const showBlocked = ref(false); const sectionPicker = ref(null)
const counts = computed(() => {
  const totals = { move: 0, keep: 0, excluded: 0, blocked: 0 }
  for (const entry of plan.value?.entries || []) totals[entry.action]++
  return totals
})
const rows = computed(() => showBlocked.value ? plan.value.entries.filter(entry => entry.action === 'blocked') : plan.value.entries)
const nextSection = computed(() => {
  const keys = Object.keys(DOCUMENT_SECTIONS)
  const index = keys.indexOf(state.value?.section)
  return index < 0 ? undefined : keys[index + 1]
})

/** Reuse only the visible, writable destination. Each new section needs its own preview and confirmations. */
function prepareNextSection() {
  if (locked.value || state.value?.status !== 'completed' || !nextSection.value || !state.value.destination?.canUpload) return
  discardPlan(); includeRestricted.value = false; error.value = ''
  section.value = nextSection.value; destination.value = state.value.destination
  nextTick(() => sectionPicker.value?.focus())
}

/** A changed destination or restricted-record choice must be previewed again. */
function discardPlan() { plan.value = null; confirmAccess.value = false; confirmRestricted.value = false; showBlocked.value = false }
async function refresh() {
  const token = ++generation; busy.value = true; error.value = ''; discardPlan()
  try { const result = await documentMigrationStatus(); if (token === generation) state.value = result.migration }
  catch (failure) { if (token === generation) error.value = failure.message }
  finally { if (token === generation) busy.value = false }
}
async function choose() {
  if (locked.value || active.value) return
  const token = generation; busy.value = true; error.value = ''
  try { const folder = await pickDocumentFolder(); if (token === generation && folder) { destination.value = folder; discardPlan() } }
  catch (failure) { if (token === generation) error.value = failure.message }
  finally { if (token === generation) busy.value = false }
}
async function preview() {
  if (locked.value || active.value || !destination.value) return
  const token = generation; busy.value = true; error.value = ''; discardPlan()
  try {
    const result = await previewDocumentMigration({ revision: props.revision, section: section.value, folderId: destination.value.id, includeRestricted: includeRestricted.value })
    if (token === generation && result.revision === props.revision) plan.value = result
    else if (token === generation) error.value = 'Folder settings changed. Refresh the connections and preview the move again.'
  } catch (failure) { if (token === generation) error.value = failure.message }
  finally { if (token === generation) busy.value = false }
}
/** Each successful request advances one record folder; interruption resumes the server's saved journal. */
async function run(resume = false) {
  if (locked.value) return
  if (!resume && (!plan.value?.canStart || !confirmAccess.value || (includeRestricted.value && !confirmRestricted.value))) return
  if (resume && (!active.value || !state.value.canResume)) return
  const token = generation; busy.value = true; moving.value = true; stopRequested.value = false; error.value = ''
  const body = resume ? { migrationId: state.value.id } : {
    revision: plan.value.revision, section: plan.value.section, folderId: plan.value.folderId,
    includeRestricted: plan.value.includeRestricted, planHash: plan.value.planHash,
    confirmFilesAccess: confirmAccess.value, confirmRestrictedAccess: confirmRestricted.value,
  }
  try {
    const result = await advanceDocumentMigration(body, { run: runDocumentMigration, readStatus: documentMigrationStatus,
      stop: stopDocumentMigration, shouldStop: () => stopRequested.value,
      onProgress: value => { state.value = value }, isCurrent: () => token === generation })
    if (result?.status === 'completed') { discardPlan(); emit('changed'); emit('notify', `${DOCUMENT_SECTIONS[result.section].label} destination updated. ${result.moved} folders moved, ${result.excluded} excluded.`) }
    if (result?.status === 'stopped') { discardPlan(); emit('changed'); emit('notify', 'Migration stopped. Completed folder moves are kept.') }
  } catch (failure) { if (token === generation) error.value = `${failure.message} Refresh migration status before resuming.` }
  finally { if (token === generation) { busy.value = false; moving.value = false; stopRequested.value = false } }
}
/** Stopping keeps completed native moves and their bindings, and leaves pending folders in place. */
async function stop() {
  if (moving.value) { stopRequested.value = true; return }
  if (locked.value || !active.value) return
  const token = generation; busy.value = true; error.value = ''
  try {
    const result = await stopDocumentMigration({ migrationId: state.value.id })
    if (token === generation) { state.value = result.migration; discardPlan(); emit('changed'); emit('notify', 'Migration stopped. Completed folder moves are kept.') }
  } catch (failure) { if (token === generation) error.value = failure.message }
  finally { if (token === generation) busy.value = false }
}
watch(section, () => { includeRestricted.value = false; discardPlan() })
watch([includeRestricted, () => props.revision], discardPlan)
watch(() => props.workspaceId, () => { section.value = 'funding'; includeRestricted.value = false; destination.value = null; state.value = null; moving.value = false; stopRequested.value = false; refresh() }, { immediate: true })
onBeforeUnmount(() => { generation++ })
</script>

<template>
  <details class="document-migration" :open="active || moving">
    <summary>Move existing documents to a shared or Team folder<span v-if="state?.status === 'completed'"> · {{ DOCUMENT_SECTIONS[state.section]?.label }} completed</span></summary>
    <p class="document-hint">Move all eligible record folders and their contents one section at a time. To cover the whole workspace, repeat for Funding, Stakeholders, Products &amp; ideas and Work. Each section needs a separate preview and permission check.</p>
    <p class="document-hint">Choose an existing destination in Nextcloud Files. Record links and file IDs are checked after each move. Folders without a record connection stay in their current location.</p>
    <p class="document-hint">Move local personal folders or shares backed by them into a local personal, shared or Team destination. For folders already inside Team folders, use Nextcloud Files.</p>
    <p v-if="error" class="message error" role="alert">{{ error }}</p>
    <div v-if="state" class="migration-progress" role="status" aria-live="polite">
      <strong>{{ DOCUMENT_SECTIONS[state.section]?.label }} · {{ state.status }}</strong>
      <span>{{ state.moved }} moved · {{ state.kept }} already in place · {{ state.pending }} remaining · {{ state.excluded }} excluded</span>
      <a v-if="documentUrl(state.destination?.url)" :href="documentUrl(state.destination.url)" target="_blank" rel="noopener noreferrer">Open destination in Files</a>
      <template v-if="state.status === 'completed' && nextSection && state.destination?.canUpload">
        <span class="migration-path">{{ state.destination.path || state.destination.name }}</span>
        <NcButton type="button" variant="secondary" :disabled="locked" @click="prepareNextSection">Use this folder for {{ DOCUMENT_SECTIONS[nextSection].label }}</NcButton>
      </template>
      <p v-if="state.error" class="message error">{{ state.error.message }}</p>
      <p v-if="active && !state.canResume" class="document-hint">The account that prepared this migration can resume it. A workspace manager can stop it and create a fresh preview.</p>
      <p v-if="state.status === 'stopped'" class="document-hint">Completed moves remain connected. The section’s destination for new records was kept. Create a fresh preview to move remaining folders.</p>
    </div>
    <div v-if="active || moving" class="document-actions">
      <NcButton v-if="state?.canResume && !moving" variant="primary" :disabled="locked" @click="run(true)">Resume migration</NcButton>
      <span v-if="moving" role="status">{{ stopRequested ? 'Finishing the current folder before stopping…' : 'Moving and verifying folders…' }}</span>
      <NcButton variant="secondary" :disabled="disabled || stopRequested || (busy && !moving)" @click="stop">{{ stopRequested ? 'Stop requested' : 'Stop remaining moves' }}</NcButton>
    </div>
    <form v-if="!active" @submit.prevent="preview">
      <div class="field-grid">
        <label class="field-control field"><span>Section</span><select ref="sectionPicker" v-model="section" :disabled="locked"><option v-for="(item, key) in DOCUMENT_SECTIONS" :key="key" :value="key">{{ item.label }}</option></select></label>
        <div class="field-control field"><span>Destination</span><NcButton type="button" variant="secondary" :disabled="locked" @click="choose">{{ destination ? 'Change destination' : 'Choose shared or Team folder' }}</NcButton><small v-if="destination" class="migration-path">{{ destination.path || destination.name }}</small></div>
      </div>
      <label class="checkbox-label"><input v-model="includeRestricted" type="checkbox" :disabled="locked" />Include restricted records and records linked to them</label>
      <p class="document-hint">Restricted records are excluded by default. Moving a folder can change who can read its files through the destination’s sharing.</p>
      <NcButton variant="secondary" type="submit" :disabled="locked || !destination">Preview folder moves</NcButton>
    </form>
    <section v-if="plan && !active" class="migration-plan">
      <h4>{{ DOCUMENT_SECTIONS[plan.section].label }} → {{ plan.destination.path || plan.destination.name }}</h4>
      <p role="status">{{ counts.move }} to move · {{ counts.keep }} already here · {{ counts.excluded }} excluded · {{ counts.blocked }} blocked</p>
      <p v-if="plan.futureRecords" class="document-hint">Records without a connected folder ({{ plan.futureRecords }}) will use this destination when a folder is created.</p>
      <p v-if="!counts.move && plan.canStart" class="document-hint">No existing folders will move. Confirming only updates the destination for new folders in this section.</p>
      <a v-if="documentUrl(plan.destination.url)" :href="documentUrl(plan.destination.url)" target="_blank" rel="noopener noreferrer">Check destination access in Files</a>
      <p v-if="!plan.canStart" class="message error" role="alert">Review the blocked folders below, resolve any conflicts in Files, then preview again.</p>
      <label v-if="counts.blocked" class="checkbox-label"><input v-model="showBlocked" type="checkbox" />Show only blocked folders</label>
      <ul v-if="rows.length" class="folder-setup-preview"><li v-for="entry in rows" :key="entry.recordId"><div><strong>{{ entry.name }}</strong><span v-if="entry.targetName">{{ entry.source?.path }} → {{ entry.targetName }}</span><small v-if="entry.reason">{{ entry.reason }}</small></div><span>{{ actions[entry.action] }}</span></li></ul>
      <p class="document-hint">After completion, new records in this section use the selected destination. Excluded and deleted records keep their existing folder bindings.</p>
      <p class="document-hint">{{ plan.permissionsNote }}</p>
      <label class="checkbox-label"><input v-model="confirmAccess" type="checkbox" :disabled="locked" />I have checked the destination’s collaborators and permissions in Files.</label>
      <label v-if="includeRestricted" class="checkbox-label"><input v-model="confirmRestricted" type="checkbox" :disabled="locked" />The destination’s audience is appropriate for the included restricted records.</label>
      <NcButton variant="primary" :disabled="locked || !plan.canStart || !confirmAccess || (includeRestricted && !confirmRestricted)" @click="run(false)">{{ counts.move ? 'Move folders and update destination' : 'Update destination' }}</NcButton>
    </section>
    <NcButton variant="tertiary" size="small" :disabled="locked" @click="refresh">Refresh migration status</NcButton>
  </details>
</template>

<style scoped>
.document-migration { margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--doc-border); }
.document-migration > summary { cursor: pointer; font-weight: 600; }
.document-migration form, .migration-plan, .migration-progress { display: grid; gap: 12px; margin-block: 16px; }
.migration-progress { border: 1px solid var(--doc-border); border-radius: 8px; padding: 14px; }
.folder-setup-preview { list-style: none; padding: 0; max-height: 360px; overflow-y: auto; }
.folder-setup-preview li { display: flex; justify-content: space-between; gap: 12px; border-bottom: 1px solid var(--doc-border); padding: 10px 0; }
.folder-setup-preview li > div { display: grid; gap: 4px; min-width: 0; }
.folder-setup-preview span, .folder-setup-preview small { font-size: 13px; overflow-wrap: anywhere; }
.migration-path, .migration-plan h4 { overflow-wrap: anywhere; }
.migration-plan, .migration-progress, .document-migration form { grid-template-columns: minmax(0, 1fr); }
</style>
