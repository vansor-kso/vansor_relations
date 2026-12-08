<script setup>
import { computed, nextTick, ref } from 'vue'
import Icon from './Icon.vue'
import IntegrationSettings from './IntegrationSettings.vue'
import DocumentFolderSettings from './documents/DocumentFolderSettings.vue'
import BrandingSettings from './BrandingSettings.vue'
import AgentGuide from './AgentGuide.vue'
import AppUpdateSettings from './settings/AppUpdateSettings.vue'
import WorkspaceSettings from './settings/WorkspaceSettings.vue'
import { VERSION } from '../../shared/constants.js'

const props = defineProps({ boot: Object, records: Array })
const emit = defineEmits(['notify', 'settings', 'members', 'refresh', 'access-updated', 'import', 'export', 'switch-workspace', 'connections'])
const selected = ref('connections')
const tabButtons = ref([])
const canManage = computed(() => props.boot.capabilities?.canManage === true)
const sections = [
  { id: 'connections', label: 'Connections', icon: 'link' },
  { id: 'appearance', label: 'Appearance', icon: 'building' },
  { id: 'workspace', label: 'Workspace & data', icon: 'users' },
  { id: 'updates', label: 'Updates & help', icon: 'refresh' },
]

/** Use the standard tab keyboard pattern without discarding unsaved panel state. */
function navigateTabs(event, index) {
  const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End']
  if (!keys.includes(event.key)) return
  event.preventDefault()
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? sections.length - 1
    : (index + (event.key === 'ArrowRight' ? 1 : -1) + sections.length) % sections.length
  selected.value = sections[next].id
  nextTick(() => tabButtons.value[next]?.focus())
}
</script>

<template>
  <section class="page-section settings-page">
    <header class="page-heading settings-heading">
      <div><h1>Settings</h1><p>Set up your workspace and keep your connections working.</p></div>
      <div class="settings-workspace-label"><span>{{ boot.workspace.name }}</span><span class="version-label">{{ boot.version || VERSION }}</span></div>
    </header>
    <nav class="settings-navigation" aria-label="Settings sections" role="tablist">
      <button v-for="(section, index) in sections" :id="`settings-tab-${section.id}`" :key="section.id"
        :ref="element => tabButtons[index] = element" type="button" role="tab"
        :aria-selected="selected === section.id" :aria-controls="`settings-panel-${section.id}`"
        :tabindex="selected === section.id ? 0 : -1" :class="{ selected: selected === section.id }"
        @click="selected = section.id" @keydown="navigateTabs($event, index)">
        <Icon :name="section.icon" :size="19" /><span>{{ section.label }}</span>
      </button>
    </nav>
    <section v-show="selected === 'connections'" id="settings-panel-connections" role="tabpanel" aria-labelledby="settings-tab-connections" tabindex="0" class="settings-stack settings-panel">
      <div class="settings-section-heading"><h2>Connect your workspace</h2><p>Choose document folders for your team, then connect the Calendar, Deck and Mail apps you use.</p></div>
      <DocumentFolderSettings :can-manage="canManage" :workspace-id="boot.workspace.id"
        @changed="emit('refresh')" @notify="(message, type) => emit('notify', message, type)" />
      <IntegrationSettings :can-edit="boot.capabilities?.canEdit"
        @connections="emit('connections', $event)" @changed="emit('refresh')"
        @notify="(message, type) => emit('notify', message, type)" />
    </section>
    <section v-show="selected === 'appearance'" id="settings-panel-appearance" role="tabpanel" aria-labelledby="settings-tab-appearance" tabindex="0" class="settings-stack settings-panel">
      <div class="settings-section-heading"><h2>Make it your workspace</h2><p>Your company name and logo appear in the navigation for this workspace.</p></div>
      <BrandingSettings :branding="boot.settings.branding" :can-manage="canManage" :workspace-name="boot.workspace.name" :open="true"
        @settings="emit('settings', $event)" @notify="(message, type) => emit('notify', message, type)" />
    </section>
    <section v-show="selected === 'workspace'" id="settings-panel-workspace" role="tabpanel" aria-labelledby="settings-tab-workspace" tabindex="0" class="settings-stack settings-panel">
      <div class="settings-section-heading"><h2>Workspace & data</h2><p>Manage records, team access and the shared settings for {{ boot.workspace.name }}.</p></div>
      <WorkspaceSettings :boot="boot" :records="records"
        @settings="emit('settings', $event)" @members="emit('members', $event)" @refresh="emit('refresh')" @access-updated="emit('access-updated')"
        @import="emit('import')" @export="emit('export', $event)" @switch-workspace="emit('switch-workspace', $event)"
        @notify="(message, type) => emit('notify', message, type)" />
    </section>
    <section v-show="selected === 'updates'" id="settings-panel-updates" role="tabpanel" aria-labelledby="settings-tab-updates" tabindex="0" class="settings-stack settings-panel">
      <div class="settings-section-heading"><h2>Updates & help</h2><p>Check for a newer version and find the tools for maintaining your workspace.</p></div>
      <AppUpdateSettings :boot="boot" />
      <section class="settings-card settings-connection-help">
        <h2>Signing in and synchronization</h2>
        <p>Files, Calendar and Deck use your current Nextcloud sign-in. Connect email accounts through Nextcloud Mail, which handles their passwords and provider sign-in.</p>
        <p>Calendar and Deck synchronize while Relations is open and visible, or while an authorized client runs the synchronization protocol. Use <strong>Sync connected work now</strong> in Connections to retry pending work and review any conflicts in the affected record.</p>
      </section>
      <AgentGuide />
      <details class="settings-disclosure"><summary><span>Map & privacy</span><small>How locations and geography are handled</small></summary>
        <section class="settings-card"><p>The map uses bundled Natural Earth geography. It sends no addresses or coordinates to a third-party map provider.</p><p class="muted">Locations are entered manually with an accuracy label. Address search and street tiles are not enabled in this release.</p></section>
      </details>
    </section>
  </section>
</template>
