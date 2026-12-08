<script setup>
import NcButton from '@nextcloud/vue/components/NcButton'
import { computed, reactive, ref } from 'vue'
import Icon from './Icon.vue'
import IntegrationSettings from './IntegrationSettings.vue'
import DocumentFolderSettings from './documents/DocumentFolderSettings.vue'
import AgentGuide from './AgentGuide.vue'
import BrandingSettings from './BrandingSettings.vue'
import NcSelect from '@nextcloud/vue/components/NcSelect'
import { api, runtime } from '../lib/api.js'
import { dateLabel, DEFAULT_ROLES, KIND_LABELS, titleCase } from '../lib/model.js'
import { VERSION } from '../../shared/constants.js'
const props = defineProps({ boot: Object, records: Array })
const emit = defineEmits(['notify', 'settings', 'members', 'refresh', 'import', 'export', 'switch-workspace', 'connections'])
const settings = reactive(JSON.parse(JSON.stringify(props.boot.settings || {})))
const rolesText = ref((settings.roles || DEFAULT_ROLES).join(', ')); const saving = ref(false)
const workspaceName = ref(''); const newMember = ref(''); const memberRole = ref('editor'); const members = ref([...(props.boot.members || [])])
const deleted = ref([]); const deletedLoaded = ref(false); const loadingDeleted = ref(false)
const canManage = computed(() => props.boot.capabilities?.canManage)
const fields = computed(() => settings.customFields ||= [])
async function saveSettings() {
  saving.value = true
  try {
    const result = await api('/settings', { method: 'PUT', body: { roles: rolesText.value.split(',').map(s => s.trim()).filter(Boolean), staleDays: settings.staleDays, defaultCurrency: settings.defaultCurrency, customFields: settings.customFields } })
    emit('settings', result.settings); emit('notify', 'Workspace settings saved.')
  } catch (e) { emit('notify', e.message, 'error') } finally { saving.value = false }
}
async function createWorkspace() {
  if (!workspaceName.value.trim()) return
  saving.value = true
  try { const result = await api('/workspaces', { method: 'POST', body: { name: workspaceName.value.trim() } }); emit('switch-workspace', result.workspace?.id || result.id) }
  catch (e) { emit('notify', e.message, 'error') } finally { saving.value = false }
}
async function addMember() {
  if (!newMember.value.trim()) return
  saving.value = true
  try { await api('/members', { method: 'POST', body: { userId: newMember.value.trim(), role: memberRole.value } }); const result = await api('/bootstrap'); members.value = result.members; newMember.value = ''; emit('members', members.value); emit('notify', 'Workspace membership updated.'); emit('refresh') }
  catch (e) { emit('notify', e.message, 'error') } finally { saving.value = false }
}
async function removeMember(member) {
  if (!confirm(`Remove ${member.displayName} from this workspace?`)) return
  try { await api(`/members/${encodeURIComponent(member.userId)}`, { method: 'DELETE' }); const result = await api('/bootstrap'); members.value = result.members; emit('members', members.value); emit('notify', 'Workspace access removed.'); emit('refresh') }
  catch (e) { emit('notify', e.message, 'error') }
}
async function loadDeleted() {
  loadingDeleted.value = true
  try {
    const items = []; let offset = 0; let total = 0
    do { const page = await api(`/records?includeDeleted=1&limit=200&offset=${offset}`); items.push(...page.items); offset += page.items.length; total = page.total; if (!page.items.length) break } while (offset < total && offset < 10000)
    deleted.value = items.filter(r => r.deletedAt); deletedLoaded.value = true
  } catch (e) { emit('notify', e.message, 'error') } finally { loadingDeleted.value = false }
}
async function restore(record) {
  try { await api(`/records/${encodeURIComponent(record.id)}/restore`, { method: 'POST', body: { revision: record.revision } }); deleted.value = deleted.value.filter(r => r.id !== record.id); emit('notify', 'Record restored.'); emit('refresh') }
  catch (e) { emit('notify', e.message, 'error') }
}
async function sample() {
  saving.value = true
  try { const result = await api('/sample-data', { method: 'POST', body: {} }); emit('notify', `${result.created} fictional sample records added.`); emit('refresh') }
  catch (e) { emit('notify', e.message, 'error') } finally { saving.value = false }
}
function addField() { fields.value.push({ key: '', label: '', type: 'text', options: [], kinds: [], required: false }) }
const businessKinds = Object.keys(KIND_LABELS).filter(kind => !['view', 'feedback'].includes(kind))
</script>
<template>
  <section class="page-section settings-page">
    <header class="page-heading"><div><h1>Settings</h1><p>Connect your Nextcloud apps and adjust how your team works.</p></div><span class="version-label">{{ VERSION }}</span></header>
    <div class="settings-grid settings-progressive">
      <BrandingSettings :branding="boot.settings.branding" :can-manage="canManage" :workspace-name="boot.workspace.name" @settings="emit('settings', $event)" @notify="(message, type) => emit('notify', message, type)" />
      <DocumentFolderSettings :can-manage="canManage" :workspace-id="boot.workspace.id" @changed="emit('refresh')" @notify="(message, type) => emit('notify', message, type)" />
      <details class="settings-disclosure"><summary><span>Connected apps</span><small>Files, Calendar, Deck and email · personal connection settings</small></summary>
        <IntegrationSettings :can-edit="boot.capabilities?.canEdit" @connections="emit('connections', $event)" @changed="emit('refresh')" @notify="(message, type) => emit('notify', message, type)" />
      </details>

      <AgentGuide />
      <details class="settings-disclosure"><summary><span>Import & export</span><small>Bring in records or download your data</small></summary>
        <section class="settings-card"><p class="muted">Import new records or export the records you can access.</p><div class="button-row wrap"><NcButton v-if="boot.capabilities.canEdit" variant="secondary" @click="emit('import')"><template #icon><Icon name="upload" :size="17" /></template>Import records</NcButton><NcButton v-if="boot.capabilities.canExport" variant="secondary" @click="emit('export', 'csv')">Export CSV</NcButton><NcButton v-if="boot.capabilities.canExport" variant="tertiary" @click="emit('export', 'json')">Export JSON</NcButton></div><p class="page-footnote">Exports follow your record access. Linked file contents are not included.</p></section>
      </details>

      <details class="settings-disclosure"><summary><span>Workspace</span><small>{{ boot.workspace.name }} · switch or create a workspace</small></summary>
        <section class="settings-card"><p class="muted">Each workspace keeps its own records and team access.</p><label class="field"><span>Current workspace</span><select :value="boot.workspace.id" @change="emit('switch-workspace', $event.target.value)"><option v-for="workspace in boot.workspaces || [boot.workspace]" :key="workspace.id" :value="workspace.id">{{ workspace.name }}</option></select></label><form class="inline-form" @submit.prevent="createWorkspace"><label class="sr-only" for="new-workspace">New workspace name</label><input id="new-workspace" v-model="workspaceName" maxlength="120" required placeholder="New workspace name" /><NcButton type="submit" variant="secondary" :disabled="saving">Create workspace</NcButton></form></section>
      </details>

      <details class="settings-disclosure"><summary><span>Team access</span><small>{{ members.length }} {{ members.length === 1 ? 'person' : 'people' }} in this workspace</small></summary>
        <section class="settings-card"><div v-for="member in members" :key="member.userId" class="member-row"><span><strong>{{ member.displayName }}</strong><small>{{ member.userId }}</small></span><span class="status-pill">{{ titleCase(member.role) }}</span><button v-if="boot.capabilities.canManageMembers && member.userId !== boot.user.id" class="text-button danger-text" @click="removeMember(member)">Remove</button></div><form v-if="boot.capabilities.canManageMembers" class="inline-form member-form" @submit.prevent="addMember"><input v-model="newMember" required placeholder="Existing Nextcloud user ID" aria-label="Nextcloud user ID" /><select v-model="memberRole" aria-label="Workspace role"><option value="viewer">Viewer</option><option value="editor">Editor</option><option value="manager">Manager</option><option value="admin">Admin</option></select><NcButton type="submit" variant="secondary" :disabled="saving">Add / update</NcButton></form><p v-else class="page-footnote">{{ runtime().mode === 'review' ? 'This private review uses your signed-in identity. Native Nextcloud membership is managed on your server.' : 'Ask a workspace manager to change access.' }}</p><p class="page-footnote">Viewers read records. Editors maintain them. Managers manage settings, membership and recovery.</p></section>
      </details>

      <details class="settings-disclosure"><summary><span>Advanced workspace settings</span><small>Roles, custom fields, currency and follow-up rules</small></summary>
        <form class="settings-card" @submit.prevent="saveSettings"><p v-if="!canManage" class="muted">Workspace managers can edit these settings.</p><fieldset :disabled="!canManage || saving" class="form-fields"><label class="field"><span>Relationship roles</span><input v-model="rolesText" required /><small>Separate roles with commas. Existing records keep roles removed from this list.</small></label><div class="field-grid"><label class="field"><span>Reconnect after (days)</span><input v-model.number="settings.staleDays" type="number" min="1" max="3650" required /></label><label class="field"><span>Default currency</span><select v-model="settings.defaultCurrency"><option v-for="currency in ['EUR','DKK','SEK','NOK','GBP','USD','CAD','CHF']" :key="currency">{{ currency }}</option></select></label></div>
          <section class="editor-section"><h3>Custom fields <span class="muted">{{ fields.length }} defined</span></h3><div class="section-line"><p class="muted">Add structured details for your team.</p><button type="button" class="text-button" :disabled="fields.length >= 80" @click="addField"><Icon name="plus" :size="15" />Add field</button></div><p class="field-hint">Keep keys stable once records use them. Required fields are checked when records are saved.</p><div v-for="(field, index) in fields" :key="index" class="custom-field-row"><label class="field"><span>Key</span><input v-model="field.key" required pattern="[a-z][a-z0-9_]*" placeholder="technology_area" /></label><label class="field"><span>Label</span><input v-model="field.label" required placeholder="Technology area" /></label><label class="field"><span>Type</span><select v-model="field.type"><option value="text">Text</option><option value="number">Number</option><option value="date">Date</option><option value="url">URL</option><option value="email">Email</option><option value="boolean">Yes / no</option><option value="select">Choice list</option></select></label><label v-if="field.type === 'select'" class="field"><span>Choices</span><input :value="(field.options || []).join(', ')" placeholder="First choice, second choice" @input="field.options = $event.target.value.split(',').map(value => value.trim()).filter(Boolean)" /></label><div class="field"><NcSelect v-model="field.kinds" :options="businessKinds" multiple :get-option-label="kind => KIND_LABELS[kind]" input-label="Record types" placeholder="All record types" /></div><label class="checkbox-label"><input v-model="field.required" type="checkbox" />Required when saving this record type</label><button type="button" class="icon-button" aria-label="Remove custom field definition" @click="fields.splice(index, 1)"><Icon name="trash" :size="17" /></button></div></section>
          <footer v-if="canManage" class="settings-save"><NcButton type="submit" variant="primary" :disabled="saving">{{ saving ? 'Saving…' : 'Save workspace settings' }}</NcButton></footer>
        </fieldset></form>
      </details>

      <details v-if="canManage" class="settings-disclosure"><summary><span>Deleted records</span><small>Find and restore a deleted record</small></summary>
        <section class="settings-card"><div class="section-line"><p class="muted">Restoring rechecks record references and access.</p><NcButton variant="secondary" size="small" :disabled="loadingDeleted" @click="loadDeleted">{{ loadingDeleted ? 'Loading…' : deletedLoaded ? 'Refresh' : 'Show deleted' }}</NcButton></div><div v-for="record in deleted" :key="record.id" class="deleted-row"><span><strong>{{ record.name }}</strong><small>{{ KIND_LABELS[record.kind] }} · {{ dateLabel(record.deletedAt) }}</small></span><button class="text-button" @click="restore(record)">Restore</button></div><p v-if="deletedLoaded && !deleted.length" class="success-note"><Icon name="check" :size="16" />No deleted records.</p></section>
      </details>

      <details class="settings-disclosure"><summary><span>Map & privacy</span><small>How locations and geography are handled</small></summary><section class="settings-card"><p>The map uses bundled Natural Earth geography. It sends no addresses or coordinates to a third-party map provider.</p><p class="muted">Locations are entered manually with an accuracy label. Address search and street tiles are not enabled in this release.</p></section></details>
      <details v-if="canManage && !records.length" class="settings-disclosure"><summary><span>Try sample data</span><small>Explore this empty workspace with fictional records</small></summary><section class="settings-card"><p class="muted">Add clearly fictional contacts, locations and work for a review.</p><NcButton variant="secondary" :disabled="saving" @click="sample">Load fictional samples</NcButton></section></details>
    </div>
  </section>
</template>
