<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import { generateUrl } from '@nextcloud/router'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import ConnectionCard from './ConnectionCard.vue'
import { getDeckBoards, getDeckStacks } from '../../lib/integrations/deck.js'
import { connectionBadge } from '../../lib/integrations/settings-state.js'
import { useConnectionSettings } from '../../lib/integrations/use-connection-settings.js'
import { createDeckList, createPersonalDeckBoard, manageableDeckBoard, writableDeckBoard } from '../../lib/integrations/connection-setup.js'

const props = defineProps({ canEdit: Boolean })
const emit = defineEmits(['notify', 'connections'])
const boards = ref([]); const stacks = ref([]); const stacksBoard = ref(null); const stacksLoading = ref(false); const stacksError = ref('')
const createKind = ref(''); const newName = ref('Relations'); const creating = ref(false); const createError = ref('')
const uncertainCreation = ref(false); const checkedMissing = ref(false); const refreshedAfterFailure = ref(false)
let stackController; let createController; let active = true
const { draft, saved, status, loading, saving, error, message, checkedAt, dirty, refresh, save, reset } = useConnectionSettings('deck', async (current, signal) => {
  const rows = current.deck?.available ? await getDeckBoards(signal) : []
  signal.throwIfAborted()
  boards.value = rows
  await loadStacks(false, signal)
}, text => emit('notify', text))
const available = computed(() => status.value?.deck?.available === true)
const selectedBoard = computed(() => boards.value.find(board => Number(board.id) === draft.deckBoardId))
const selectedStack = computed(() => stacksBoard.value === draft.deckBoardId ? stacks.value.find(stack => Number(stack.id) === draft.deckStackId) : null)
const canManage = computed(() => manageableDeckBoard(selectedBoard.value))
const busy = computed(() => loading.value || saving.value || creating.value || stacksLoading.value)
const savedChecked = computed(() => Boolean(checkedAt.value) && (!writableDeckBoard(boards.value.find(board => Number(board.id) === saved.value.deckBoardId)) || stacksBoard.value === saved.value.deckBoardId))
const savedValid = computed(() => writableDeckBoard(boards.value.find(board => Number(board.id) === saved.value.deckBoardId)) && stacks.value.some(stack => Number(stack.id) === saved.value.deckStackId))
const badge = computed(() => connectionBadge({ loading: loading.value, error: error.value || stacksError.value, available: status.value?.deck?.available,
  configured: Boolean(saved.value.deckBoardId && saved.value.deckStackId), enabled: saved.value.deckEnabled, checked: savedChecked.value, valid: savedValid.value }))

/** A late response from a previous board must never replace the current list choices. */
async function loadStacks(clearSelection = false, parentSignal) {
  stackController?.abort(); stackController = new AbortController()
  const request = stackController; const boardId = draft.deckBoardId
  const signal = parentSignal ? AbortSignal.any([parentSignal, request.signal]) : request.signal
  stacks.value = []; stacksBoard.value = null; stacksError.value = ''; stacksLoading.value = false
  if (clearSelection) draft.deckStackId = null
  if (!boardId || !writableDeckBoard(boards.value.find(board => Number(board.id) === boardId))) return
  stacksLoading.value = true
  try {
    const result = await getDeckStacks(boardId, signal)
    signal.throwIfAborted()
    if (draft.deckBoardId !== boardId) return
    stacks.value = result.filter(stack => !stack.deletedAt)
    stacksBoard.value = boardId
  } catch (failure) {
    if (active && stackController === request && failure.name !== 'AbortError') stacksError.value = failure.message
  } finally { if (active && stackController === request) stacksLoading.value = false }
}

/** Read-only boards and stale list IDs cannot become an enabled default destination. */
function saveDeck() {
  return save(() => {
    if (draft.deckEnabled && (!available.value || !checkedAt.value || stacksError.value || !writableDeckBoard(selectedBoard.value) || !selectedStack.value)) throw new Error('Choose a board you can edit and one of its current lists. Check Deck access if the selection is unavailable.')
    if (draft.deckEnabled && draft.deckAutoLink && !props.canEdit) throw new Error('Automatic task creation requires an editable role in this workspace.')
  })
}

function openCreate(kind) {
  if (uncertainCreation.value && kind !== createKind.value) return
  createKind.value = kind; newName.value = kind === 'board' ? 'Relations' : 'To do'
  createError.value = ''; checkedMissing.value = false; refreshedAfterFailure.value = false
}

/** An ambiguous create needs a fresh listing before the user can confirm it is missing. */
async function checkCreation() {
  refreshedAfterFailure.value = false; checkedMissing.value = false
  await refresh()
  if (active && !error.value && !stacksError.value) refreshedAfterFailure.value = true
}

/** Creation is never automatically retried after a response is lost. */
async function createDestination() {
  if (busy.value || (uncertainCreation.value && !checkedMissing.value)) return
  creating.value = true; createError.value = ''; createController = new AbortController()
  const kind = createKind.value; const boardId = draft.deckBoardId
  try {
    const created = kind === 'board'
      ? await createPersonalDeckBoard(newName.value, createController.signal)
      : await createDeckList(boardId, newName.value, createController.signal)
    createController.signal.throwIfAborted()
    if (!active) return
    if (kind === 'board') {
      boards.value = [...boards.value.filter(board => Number(board.id) !== Number(created.id)), created]
      draft.deckBoardId = Number(created.id); draft.deckStackId = null
      await loadStacks(false)
      message.value = 'Personal board created and selected. Add a list below, then save Deck.'
    } else {
      await loadStacks(false)
      if (!active) return
      draft.deckStackId = Number(created.id); draft.deckEnabled = true
      message.value = 'List created and selected. Save Deck to use this destination.'
    }
    uncertainCreation.value = false; checkedMissing.value = false; createKind.value = ''
  } catch (failure) {
    if (active && failure.name !== 'AbortError') {
      createError.value = `${failure.message} Refresh ${kind === 'board' ? 'boards' : 'lists'} and check for the new item before trying again.`
      uncertainCreation.value = true; checkedMissing.value = false; refreshedAfterFailure.value = false
    }
  } finally { if (active) creating.value = false }
}
onBeforeUnmount(() => { active = false; stackController?.abort(); createController?.abort() })
defineExpose({ refresh })
</script>
<template>
  <ConnectionCard title="Deck" icon="tasks" description="Choose a board and list for connected tasks." :badge="badge">
    <p v-if="error" class="message error" role="alert">{{ error }}</p>
    <p v-if="status && !available" class="inline-warning">Deck is unavailable for your account. Ask your administrator to enable it, then check again.</p>
    <template v-if="available || saved.deckBoardId">
      <div class="connection-fields">
        <label class="field-control field"><span>Default board</span>
          <select v-model="draft.deckBoardId" :disabled="loading || saving || creating || !available" @change="loadStacks(true)">
            <option :value="null">Choose a board</option>
            <option v-if="draft.deckBoardId && !selectedBoard" :value="draft.deckBoardId" disabled>Previously selected board · unavailable</option>
            <option v-for="board in boards" :key="board.id" :value="Number(board.id)" :disabled="!writableDeckBoard(board)">{{ board.title }}{{ writableDeckBoard(board) ? '' : ' · read only' }}</option>
          </select>
        </label>
        <label class="field-control field"><span>Default list</span>
          <select v-model="draft.deckStackId" :disabled="busy || !writableDeckBoard(selectedBoard)">
            <option :value="null">{{ stacksLoading ? 'Loading lists…' : 'Choose a list' }}</option>
            <option v-if="draft.deckStackId && !selectedStack" :value="draft.deckStackId" disabled>Previously selected list · unavailable</option>
            <option v-for="stack in stacks" :key="stack.id" :value="Number(stack.id)">{{ stack.title }}</option>
          </select>
        </label>
        <p v-if="stacksError" class="message error" role="alert">{{ stacksError }}</p>
        <p v-if="selectedBoard && !writableDeckBoard(selectedBoard)" class="inline-warning">This board is read only for you. Choose another board or pause new connections.</p>
        <p v-if="draft.deckBoardId && !selectedBoard && !loading" class="inline-warning">Your saved board is no longer available. Choose another board or pause new connections.</p>
        <p v-if="selectedBoard && !stacksLoading && !stacks.length && !stacksError" class="muted">This board has no available lists. {{ canManage ? 'Create a list below.' : 'Ask the board owner to add a list, or create your own board.' }}</p>
        <label class="checkbox-label"><input v-model="draft.deckEnabled" type="checkbox" :disabled="busy" />Use this destination for new task connections</label>
        <label class="checkbox-label"><input v-model="draft.deckAutoLink" type="checkbox" :disabled="busy || !canEdit || !draft.deckEnabled" />Automatically add my open workspace tasks</label>
        <p v-if="draft.deckAutoLink && draft.deckEnabled" class="inline-warning">Saving this opt-in adds existing and new eligible open tasks you own while Relations is open. Board members can see exported task details. Restricted tasks and tasks already linked elsewhere stay manual.</p>
      </div>
      <div class="connection-actions">
        <NcButton variant="primary" :disabled="busy || !dirty" @click="saveDeck">{{ saving ? 'Saving Deck…' : 'Save Deck' }}</NcButton>
        <NcButton v-if="dirty" variant="tertiary" :disabled="busy" @click="reset">Reset changes</NcButton>
        <span v-if="dirty" class="connection-dirty">Unsaved Deck changes</span>
      </div>
    </template>
    <p v-if="message" class="success-note" role="status">{{ message }}</p>
    <div class="connection-actions">
      <NcButton variant="secondary" :disabled="busy" @click="refresh"><template #icon><Icon name="refresh" /></template>{{ loading ? 'Checking Deck…' : 'Check Deck access' }}</NcButton>
      <NcButton v-if="available" variant="secondary" :disabled="busy || uncertainCreation" @click="openCreate('board')"><template #icon><Icon name="plus" /></template>Create personal board</NcButton>
      <NcButton v-if="available && canManage" variant="secondary" :disabled="busy || uncertainCreation" @click="openCreate('list')">Create list on selected board</NcButton>
      <a v-if="available" :href="generateUrl('/apps/deck/')" target="_blank" rel="noopener noreferrer" class="native-app-link">Open Deck <Icon name="arrow" :size="16" /></a>
    </div>
    <form v-if="createKind" class="connection-create" @submit.prevent="createDestination">
      <h4>{{ createKind === 'board' ? 'Create a personal board' : `Create a list on ${selectedBoard?.title || 'the selected board'}` }}</h4>
      <p class="muted">{{ createKind === 'board' ? 'Creates an empty board owned by you. You can add lists here and manage any future sharing in Deck.' : 'Adds one list to this board. Existing board members keep their current access.' }}</p>
      <label class="field-control field"><span>{{ createKind === 'board' ? 'Board name' : 'List name' }}</span><input v-model="newName" type="text" maxlength="255" required :disabled="busy || uncertainCreation" /></label>
      <p v-if="createError" class="message error" role="alert">{{ createError }}</p>
      <template v-if="uncertainCreation"><NcButton variant="secondary" :disabled="busy" @click="checkCreation">Refresh boards and lists</NcButton><label class="checkbox-label"><input v-model="checkedMissing" type="checkbox" :disabled="busy || !refreshedAfterFailure" />I checked the refreshed list and this item was not created.</label><p class="muted">If it exists, select it above and close this form.</p></template>
      <div class="connection-actions">
        <NcButton type="submit" variant="primary" :disabled="busy || !newName.trim() || (uncertainCreation && !checkedMissing)">{{ creating ? 'Creating…' : `Create and select ${createKind}` }}</NcButton>
        <NcButton variant="tertiary" :disabled="busy || (uncertainCreation && !refreshedAfterFailure)" @click="createKind = ''; uncertainCreation = false">Close</NcButton>
      </div>
    </form>
    <div class="connection-actions"><NcButton variant="tertiary" :disabled="!available" @click="emit('connections', 'deck')">Browse or import existing Deck cards</NcButton></div>
    <details class="connection-help"><summary>Deck sync and pausing</summary><p>Linked tasks exchange titles, descriptions, tags, users, dates and completion both ways while Relations is open and visible. Turn off new connections or automatic creation and save to stop new automatic exports. Existing cards keep their individual links and sharing. Review conflicts and individual connections from the task’s Deck panel.</p></details>
  </ConnectionCard>
</template>
