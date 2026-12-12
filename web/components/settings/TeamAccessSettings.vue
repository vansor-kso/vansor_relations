<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import { api, runtime } from '../../lib/api.js'
import { WORKSPACE_ACCESS_ROLES, canChangeAccessRole, createWorkspaceAccessState, isLastIndividualAdmin, workspaceAccessRoles, workspaceAccessSource } from '../../lib/workspace-access.js'

const props = defineProps({ boot: { type: Object, required: true } })
const emit = defineEmits(['members', 'notify', 'access-updated'])
const native = runtime().mode === 'nextcloud'
const kind = ref('user'); const query = ref(''); const selected = ref(null); const chosenRole = ref('editor')
const notice = ref(''); const peopleFilter = ref(''); const searchInput = ref(null); const selectionSummary = ref(null)
const state = createWorkspaceAccessState({ request: api, onMembers: members => emit('members', members), onChanged: () => emit('access-updated') })
const { data, loading, busy, error, needsRefresh, searchItems, searchLoading, searchError, searchHasMore, searchComplete } = state
const canManage = computed(() => data.value?.canManageGrants === true && props.boot.capabilities?.canManage === true)
const disabled = computed(() => loading.value || busy.value || needsRefresh.value || !canManage.value)
const selectedMember = computed(() => selected.value?.kind === 'user' ? data.value?.members.find(member => member.userId === selected.value.id) : null)
const selectedGrant = computed(() => data.value?.grants.find(grant =>
  grant.kind === selected.value?.kind && grant.principalId === selected.value?.id))
const existingRole = computed(() => selectedMember.value?.directRole || selectedGrant.value?.role)
const selectionProtected = computed(() => !canChangeAccessRole(data.value, existingRole.value)
  || Boolean(selectedMember.value && !canChangeAccessRole(data.value, selectedMember.value.role)))
const roleOptions = computed(() => workspaceAccessRoles(kind.value, data.value?.canGrantManager === true)
  .filter(role => !selectedMember.value || !isLastIndividualAdmin(data.value, selectedMember.value) || role.value === 'admin'))
const roleDetail = computed(() => WORKSPACE_ACCESS_ROLES.find(role => role.value === chosenRole.value)?.detail)
const currentMember = computed(() => data.value?.members.find(member => member.userId === props.boot.user.id))
const visibleMembers = computed(() => {
  const term = peopleFilter.value.trim().toLocaleLowerCase()
  return (data.value?.members || []).filter(member => !term || `${member.displayName} ${member.userId}`.toLocaleLowerCase().includes(term))
})
const providerAvailable = computed(() => kind.value === 'user' || data.value?.providers[kind.value === 'group' ? 'groups' : 'teams'].available === true)
const providerWarnings = computed(() => Object.entries(data.value?.providers || {}).filter(([, provider]) => !provider.available))
const kindLabel = value => value === 'team' ? 'Team' : value === 'group' ? 'Nextcloud group' : 'Person'
const roleLabel = value => WORKSPACE_ACCESS_ROLES.find(role => role.value === value)?.label || value
/** Show known grants beside native directory matches. A partial roster cannot prove lack of access. */
function listedAccess(principal) {
  if (principal.kind === 'user') {
    const member = data.value?.members.find(item => item.userId === principal.id)
    if (!member) return ''
    if (!member.directRole) return `Inherited role · ${roleLabel(member.role)}`
    const effective = member.directRole === member.role ? '' : ` · Effective role · ${roleLabel(member.role)}`
    return `Individual role · ${roleLabel(member.directRole)}${effective}`
  }
  const grant = data.value?.grants.find(item => item.kind === principal.kind && item.principalId === principal.id)
  return grant ? `Workspace grant · ${roleLabel(grant.role)}` : ''
}
const matches = computed(() => searchItems.value.map(principal => ({ principal, access: listedAccess(principal) })))
const canEditPerson = member => canManage.value && member.enabled && canChangeAccessRole(data.value, member.role) && canChangeAccessRole(data.value, member.directRole)
const canRemovePerson = member => canManage.value && member.directRole && member.userId !== props.boot.user.id
  && canChangeAccessRole(data.value, member.role) && canChangeAccessRole(data.value, member.directRole) && !isLastIndividualAdmin(data.value, member)

/** Editing the search invalidates its previous selection and results without changing access. */
function clearSelection() {
  selected.value = null; notice.value = ''; state.clearSearch()
  if (!roleOptions.value.some(role => role.value === chosenRole.value)) chosenRole.value = 'editor'
}

/** An explicit refresh discards only this access form's unsaved selection. */
async function refresh() {
  clearSelection()
  await state.load()
}

async function search() {
  selected.value = null; notice.value = ''
  await state.search(kind.value, query.value)
}

/** A selected result carries its native identity; typing a name alone never grants access. */
function choose(principal, role = null) {
  kind.value = principal.kind; selected.value = principal; chosenRole.value = role || existingRole.value || 'viewer'; state.clearSearch(); notice.value = ''
  if (selectedMember.value && isLastIndividualAdmin(data.value, selectedMember.value)) chosenRole.value = 'admin'
  nextTick(() => selectionSummary.value?.focus())
}

function editGrant(grant) {
  choose({ kind: grant.kind, id: grant.principalId, displayName: grant.displayName }, grant.role)
}

function editPerson(member) {
  choose({ kind: 'user', id: member.userId, displayName: member.displayName }, member.directRole || 'viewer')
}

/** Success is announced only after the server's current grants have been read back. */
async function save() {
  if (!selected.value || disabled.value || selectionProtected.value) return
  const principal = selected.value
  if (await state.savePrincipal(principal.kind, principal.id, chosenRole.value)) {
    selected.value = null; query.value = ''
    notice.value = `${kindLabel(principal.kind)} access saved for ${principal.displayName}.`
    emit('notify', notice.value)
  }
}

/** Removing a grant never removes anyone from the underlying Nextcloud group or Team. */
async function removeGrant(grant) {
  if (disabled.value || !confirm(`Remove ${grant.displayName}’s ${roleLabel(grant.role)} grant to this workspace? People keep access through any other individual, group or Team grant. Their Nextcloud group or Team membership will not change.`)) return
  notice.value = ''
  if (await state.removeGrant(grant)) {
    selected.value = null
    notice.value = 'Workspace grant removed. Other access sources remain in effect.'
    emit('notify', notice.value)
  }
}

async function removePerson(member) {
  if (disabled.value || !confirm(`Remove individual access for ${member.displayName}? Access through any Nextcloud group or Team remains in effect.`)) return
  notice.value = ''
  if (await state.removePerson(member, props.boot.user.id)) {
    selected.value = null
    notice.value = 'Individual access removed. Any group or Team access remains in effect.'
    emit('notify', notice.value)
  }
}

onMounted(() => { if (native) state.load() })
onBeforeUnmount(() => state.stop())
</script>

<template>
  <section class="settings-card team-access" aria-labelledby="team-access-heading">
    <header class="team-access__heading">
      <div><h2 id="team-access-heading">Team access</h2><p class="muted">Choose which people, Nextcloud groups and Teams can use <strong>{{ boot.workspace.name }}</strong>.</p></div>
      <NcButton v-if="native" variant="secondary" :disabled="loading || busy" @click="refresh"><template #icon><Icon name="refresh" /></template>{{ loading ? 'Refreshing access…' : 'Refresh access' }}</NcButton>
    </header>

    <p v-if="!native" class="info-card">This review uses your signed-in identity. Open Workspace inside Nextcloud to manage individual, group and Team access.</p>
    <template v-else>
      <p v-if="loading" role="status" class="muted">Reading current workspace permissions…</p>
      <p v-if="error" class="message error" role="alert">{{ error }}</p>
      <p v-if="notice" class="success-note" role="status">{{ notice }}</p>
      <p v-if="needsRefresh" class="inline-warning">Refresh access before making another change. The permissions may have changed in another session.</p>

      <template v-if="data">
        <div class="team-access__current">
          <p><strong>Your role: {{ roleLabel(data.role) }}</strong><span v-if="!canManage"> · A workspace manager or administrator can change access.</span></p>
          <ul v-if="currentMember?.sources.length" class="team-access__sources"><li v-for="source in currentMember.sources" :key="`${source.kind}:${source.id}`">{{ workspaceAccessSource(source) }}</li></ul>
        </div>
        <p class="team-access__explanation">For shared documents, choose Connections → Document folders → Move existing documents to a shared or Team folder. Files permissions are managed separately.</p>
        <p class="team-access__explanation">People inherit a grant while they belong to its Nextcloud group or Team. If several grants apply, their highest role wins. Removing one grant may leave access through another.</p>
        <p v-for="[provider, details] in providerWarnings" :key="provider" class="inline-warning">{{ details.message || `${provider === 'teams' ? 'Teams' : 'Group'} membership is unavailable.` }} Existing individual access remains available.</p>

        <div v-if="canManage" class="team-access__add">
          <h3>Add or change access</h3>
          <div class="team-access__search-controls">
            <label class="field"><span>Share this workspace with</span><select v-model="kind" :disabled="disabled" @change="query = ''; clearSelection()"><option value="user">Person</option><option value="group" :disabled="!data.providers.groups.available">Nextcloud group</option><option value="team" :disabled="!data.providers.teams.available">Team</option></select></label>
            <label class="field team-access__query"><span>Find {{ kind === 'user' ? 'a person' : kind === 'group' ? 'a group' : 'a Team' }}</span><input ref="searchInput" v-model="query" type="search" maxlength="255" autocomplete="off" :disabled="disabled || !providerAvailable" placeholder="Search by name" @input="clearSelection" @keydown.enter.prevent="search" /></label>
            <NcButton variant="secondary" :disabled="disabled || !providerAvailable || !query.trim() || searchLoading" @click="search">{{ searchLoading ? 'Searching…' : 'Search' }}</NcButton>
          </div>
          <p class="page-footnote">Search for an existing Nextcloud account, group or Team. Select a match, choose a role and save access. Repeat for each person or group. Results follow Nextcloud’s sharing rules.</p>
          <p v-if="searchError" class="message error" role="alert">{{ searchError }}</p>
          <p v-if="searchLoading" role="status" class="muted">Searching the Nextcloud directory…</p>
          <p v-if="searchComplete && !searchItems.length" role="status" class="muted">No matching entries are visible to you. Try another name or check the native group or Team settings.</p>
          <ul v-if="searchItems.length" class="team-access__results" aria-label="Matching people, groups or Teams">
            <li v-for="{ principal, access } in matches" :key="`${principal.kind}:${principal.id}`">
              <button type="button" :disabled="disabled" @click="choose(principal)">
                <span><strong>{{ principal.displayName }}</strong><small>{{ kindLabel(principal.kind) }} · {{ principal.id }}</small><small v-if="access">{{ access }}</small></span>
                <span class="team-access__select">Select</span>
              </button>
            </li>
          </ul>
          <p v-if="searchHasMore" class="page-footnote">More results are available. Use a more specific name to narrow the search.</p>
          <form v-if="selected" class="team-access__selection" @submit.prevent="save">
            <p ref="selectionSummary" tabindex="-1" class="team-access__selected"><strong>{{ selected.displayName }}</strong><span>{{ kindLabel(selected.kind) }} · {{ selected.id }}</span></p>
            <p v-if="selectionProtected" class="inline-warning">A workspace administrator must change manager or administrator access.</p>
            <p v-if="existingRole" class="page-footnote">Current {{ selected.kind === 'user' ? 'individual' : kindLabel(selected.kind) }} role · {{ roleLabel(existingRole) }}</p>
            <p v-else-if="selectedMember" class="page-footnote">This person already inherits {{ roleLabel(selectedMember.role) }} access. A new individual grant is independent of their groups and Teams.</p>
            <p v-if="selected.kind !== 'user'" class="page-footnote">This role applies to all current and future members while they belong to the selected {{ kindLabel(selected.kind) }}.</p>
            <label class="field"><span>Workspace role</span><select v-model="chosenRole" :disabled="disabled || selectionProtected"><option v-for="role in roleOptions" :key="role.value" :value="role.value">{{ role.label }}</option></select><small>{{ roleDetail }}</small></label>
            <div class="team-access__actions"><NcButton type="submit" variant="primary" :disabled="disabled || selectionProtected">{{ busy ? 'Saving access…' : 'Save access' }}</NcButton><NcButton type="button" variant="tertiary" :disabled="busy" @click="clearSelection(); nextTick(() => searchInput?.focus())">Cancel selection</NcButton></div>
          </form>
          <p v-if="!data.canGrantManager" class="page-footnote">Only a workspace administrator can change manager or administrator access.</p>
        </div>

        <section v-if="canManage" class="team-access__grants" aria-labelledby="group-grants-heading">
          <h3 id="group-grants-heading">Groups & Teams with access</h3>
          <p v-if="!data.grants.length" class="muted">No groups or Teams have a workspace grant yet. Add one above to give its current members access.</p>
          <ul v-else class="team-access__list">
            <li v-for="grant in data.grants" :key="grant.id" class="team-access__grant">
              <div class="team-access__identity"><strong>{{ grant.displayName }}</strong><span>{{ kindLabel(grant.kind) }} · {{ grant.principalId }}</span><small v-if="!grant.available" class="inline-warning">This group or Team cannot currently be checked. Refresh or review it in Nextcloud.</small></div>
              <span class="status-pill">{{ roleLabel(grant.role) }}</span>
              <div v-if="canChangeAccessRole(data, grant.role)" class="team-access__actions"><NcButton variant="tertiary" :disabled="disabled || !grant.available" @click="editGrant(grant)">Change role</NcButton><NcButton variant="tertiary" :disabled="disabled" @click="removeGrant(grant)">Remove grant</NcButton></div>
              <span v-else class="muted">Administrator required</span>
            </li>
          </ul>
        </section>

        <details class="team-access__people">
          <summary>People with access · {{ data.members.length }}{{ data.membersComplete ? '' : ' listed' }}</summary>
          <p v-if="!data.membersComplete" class="inline-warning">This member list is incomplete because a group or Team could not be fully read or its display limit was reached. Absence from this list does not prove that someone has no access. The server checks actual membership for every request.</p>
          <label v-if="data.members.length > 6" class="field"><span>Filter the listed people</span><input v-model="peopleFilter" type="search" placeholder="Name or user ID" /></label>
          <p v-if="!visibleMembers.length" class="muted">No listed people match this filter.</p>
          <ul class="team-access__list">
            <li v-for="member in visibleMembers" :key="member.userId" class="team-access__person">
              <div class="team-access__identity"><strong>{{ member.displayName }}{{ member.userId === boot.user.id ? ' (you)' : '' }}</strong><span>{{ member.userId }}{{ member.enabled ? '' : ' · account unavailable' }}</span><ul v-if="member.sources.length" class="team-access__sources"><li v-for="source in member.sources" :key="`${source.kind}:${source.id}`">{{ workspaceAccessSource(source) }}</li></ul><small v-else-if="!member.directRole">Access is inherited through a group or Team.</small></div>
              <span class="status-pill">{{ roleLabel(member.role) }}</span>
              <div v-if="canEditPerson(member) || canRemovePerson(member)" class="team-access__actions"><NcButton v-if="canEditPerson(member)" variant="tertiary" :disabled="disabled" @click="editPerson(member)">{{ member.directRole ? 'Change individual access' : 'Add individual access' }}</NcButton><NcButton v-if="canRemovePerson(member)" variant="tertiary" :disabled="disabled" @click="removePerson(member)">Remove individual access</NcButton></div>
              <small v-if="isLastIndividualAdmin(data, member)" class="muted">Keep at least one active individual administrator.</small>
            </li>
          </ul>
        </details>

        <details class="team-access__help"><summary>What each role can do</summary><dl><template v-for="role in WORKSPACE_ACCESS_ROLES" :key="role.value"><dt>{{ role.label }}</dt><dd>{{ role.detail }}</dd></template></dl><p>Administrator access is assigned to individuals. A Workspace administrator is different from a Nextcloud server administrator.</p></details>
        <p class="team-access__boundary">Files, Calendar, Deck and Mail keep their own permissions. To work with the same group or Team there, review sharing in each native app. A workspace grant does not share folders, calendars, boards or mailboxes. Restricted records retain their individual access rules; workspace managers and administrators can see them.</p>
      </template>
    </template>
  </section>
</template>

<style scoped>
.team-access { display: grid; gap: 18px; min-width: 0; }
.team-access p { margin: 0; line-height: 1.55; }
.team-access h3 { margin: 0 0 12px; font-size: 16px; }
.team-access__heading { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
.team-access__heading h2 { margin: 0 0 6px; }
.team-access__current { padding: 14px 16px; border-radius: var(--border-radius); background: var(--color-background-hover); }
.team-access__explanation, .team-access__boundary { color: var(--muted); font-size: 14px; }
.team-access__boundary { border-top: 1px solid var(--line); padding-top: 16px; }
.team-access__add { padding: 18px; border: 1px solid var(--line); border-radius: var(--border-radius-large); }
.team-access__search-controls { display: flex; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
.team-access__search-controls .field { margin: 0; flex: 1 1 180px; }
.team-access__search-controls .team-access__query { flex-grow: 2; }
.team-access__add .page-footnote, .team-access__add .message { margin-top: 12px; }
.team-access__results, .team-access__list, .team-access__sources { margin: 0; padding: 0; list-style: none; }
.team-access__results { margin-top: 14px; max-height: 300px; overflow-y: auto; border: 1px solid var(--line); border-radius: var(--border-radius); }
.team-access__results li + li { border-top: 1px solid var(--line); }
.team-access__results button { display: flex; align-items: center; justify-content: space-between; gap: 15px; width: 100%; margin: 0; padding: 12px; border: 0; border-radius: 0; background: transparent; color: var(--ink); text-align: left; cursor: pointer; }
.team-access__results button:hover, .team-access__results button:focus-visible { background: var(--color-background-hover); }
.team-access__results button:focus-visible, .team-access__selected:focus-visible { outline: 2px solid var(--teal); outline-offset: -2px; }
.team-access__results button span:first-child { display: grid; gap: 4px; min-width: 0; overflow-wrap: anywhere; }
.team-access__results small, .team-access__identity > span, .team-access__selected > span, .team-access__sources { color: var(--muted); font-size: 13px; }
.team-access__select { font-size: 13px; color: var(--teal); }
.team-access__selection { display: grid; gap: 14px; margin-top: 18px; padding-top: 18px; border-top: 1px solid var(--line); }
.team-access__selection .field { margin: 0; }
.team-access__selected { display: grid; gap: 4px; overflow-wrap: anywhere; }
.team-access__actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.team-access__grant, .team-access__person { display: flex; align-items: flex-start; flex-wrap: wrap; gap: 12px; padding: 14px 0; }
.team-access__list > li + li { border-top: 1px solid var(--line); }
.team-access__identity { display: grid; gap: 5px; flex: 1 1 200px; min-width: 0; overflow-wrap: anywhere; }
.team-access__sources { display: grid; gap: 4px; margin-top: 5px; line-height: 1.5; }
.team-access summary { cursor: pointer; font-weight: 600; padding: 10px 0; }
.team-access__people > .inline-warning, .team-access__people > .field { margin: 10px 0; }
.team-access__help dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 10px 18px; margin: 12px 0; font-size: 14px; }
.team-access__help dt { font-weight: 600; }
.team-access__help dd { margin: 0; line-height: 1.5; }
.team-access__help p { color: var(--muted); font-size: 13px; }
@media (max-width: 600px) {
  .team-access__add { padding: 14px; }
  .team-access__search-controls { align-items: stretch; }
  .team-access__search-controls .field { flex-basis: 100%; }
  .team-access__grant, .team-access__person { gap: 10px; }
  .team-access__identity { flex-basis: calc(100% - 100px); }
  .team-access__actions { width: 100%; }
  .team-access__help dl { grid-template-columns: minmax(0, 1fr); gap: 4px; }
  .team-access__help dd { margin-bottom: 8px; }
}
</style>
