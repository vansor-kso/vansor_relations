<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import { dateLabel } from '../../lib/model.js'
import { getDeckBoards, getDeckBoard, getDeckStacks } from '../../lib/integrations/deck.js'
import { boardUsers, changedDeckFields } from '../../lib/integrations/deck-model.js'
import { getDeckExchange, inspectDeckRecord, connectDeckTask, applyDeckDirection } from '../../lib/integrations/deck-sync.js'
import { subscribeIntegrationUpdates } from '../../lib/integrations.js'

const props = defineProps({ record: Object, canEdit: Boolean, members: { type: Array, default: () => [] } })
const emit = defineEmits(['changed', 'notify', 'create', 'import'])
const state = ref(null); const error = ref(''); const busy = ref(false); const adding = ref(false)
const boards = ref([]); const board = ref(null); const stacks = ref([])
const boardId = ref(''); const stackId = ref(''); const selectedCard = ref(''); const direction = ref('pull')
const selectedUsers = ref([]); const selectedTags = ref([]); const extraTags = ref('')
let controller = new AbortController(); let generation = 0
const cards = computed(() => (stacks.value.find(item => Number(item.id) === Number(stackId.value))?.cards || []).filter(card => !card.deletedAt))
const users = computed(() => board.value ? boardUsers(board.value) : [])
const differences = computed(() => state.value?.local && state.value?.remote ? changedDeckFields(state.value.local, state.value.remote) : [])
const labels = { title: 'Title', description: 'Description', startdate: 'Start', duedate: 'Deadline', done: 'Completed', tags: 'Tags', assignees: 'Assigned users' }
const cardUrl = computed(() => {
  const c = state.value?.connection
  if (!c?.boardId || !c?.cardId) return ''
  return new URL(`${window.OC?.webroot || ''}/index.php/apps/deck/#/board/${Number(c.boardId)}/card/${Number(c.cardId)}`, window.location.origin).href
})

function value(value, key) {
  if (Array.isArray(value)) return value.join(', ') || 'None'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (key === 'duedate' || key === 'startdate') return value ? `${dateLabel(value)} · ${new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(new Date(value))}` : 'Not set'
  return value || 'Not set'
}

async function load() {
  const request = ++generation; const signal = controller.signal; const id = props.record.id
  error.value = ''
  try {
    const result = await inspectDeckRecord(id, signal)
    if (!signal.aborted && request === generation) state.value = result
  } catch (e) { if (!signal.aborted && request === generation) { state.value = null; error.value = e.message } }
}

/** Abort each request chain when its record or workspace leaves the panel. */
async function run(operation) {
  const signal = controller.signal
  busy.value = true; error.value = ''
  try {
    const result = await operation(signal)
    signal.throwIfAborted()
    if (result?.changed && result.record) emit('changed', result.record)
    await load()
    return result
  } catch (e) { if (!signal.aborted) error.value = e.message }
  finally { if (!signal.aborted) busy.value = false }
}

async function openForm() {
  adding.value = !adding.value
  if (!adding.value) return
  await run(async signal => {
    boards.value = await getDeckBoards(signal); signal.throwIfAborted()
    if (boards.value.length === 1) { boardId.value = String(boards.value[0].id); await chooseBoard() }
  })
}

async function chooseBoard() {
  board.value = null; stacks.value = []; stackId.value = ''; selectedCard.value = ''
  selectedUsers.value = []; selectedTags.value = []; extraTags.value = ''
  const requested = boardId.value; const signal = controller.signal
  if (!requested) return
  try {
    const [details, lists] = await Promise.all([getDeckBoard(requested, signal), getDeckStacks(requested, signal)])
    signal.throwIfAborted()
    if (boardId.value !== requested) return
    board.value = details; stacks.value = lists.filter(item => !item.deletedAt)
    if (stacks.value.length === 1) stackId.value = String(stacks.value[0].id)
    selectedUsers.value = [props.record.data?.assigneeId, ...(props.record.data?.assigneeIds || [])].filter(id => users.value.some(user => user.id === id))
    selectedTags.value = (props.record.tags || []).filter(tag => (details.labels || []).some(label => label.title === tag))
    extraTags.value = (props.record.tags || []).filter(tag => !selectedTags.value.includes(tag)).join(', ')
  } catch (e) { if (!signal.aborted) error.value = e.message }
}

async function connect() {
  await run(async signal => {
    const result = await connectDeckTask(props.record.id, Number(boardId.value), Number(stackId.value), {
      cardId: selectedCard.value ? Number(selectedCard.value) : null, direction: direction.value,
      tags: [...selectedTags.value, ...extraTags.value.split(',').map(s => s.trim()).filter(Boolean)], assignees: selectedUsers.value,
    }, signal)
    signal.throwIfAborted(); adding.value = false; emit('notify', 'Deck card connected. Task changes can now synchronize in both directions.'); return result
  })
}

async function apply(direction) {
  await run(signal => applyDeckDirection(props.record.id, direction, state.value, signal))
}

watch(() => props.record.id, () => { controller.abort(); controller = new AbortController(); state.value = null; adding.value = false; busy.value = false; load() })
watch(() => props.record.revision, load)
onMounted(load)
const unsubscribe = subscribeIntegrationUpdates(id => { if (id === props.record.id && !busy.value) void load() })
onBeforeUnmount(() => { unsubscribe(); controller.abort(); generation++ })
</script>

<template>
  <section class="editor-section deck-connection">
    <div class="section-line"><h3><Icon name="tasks" :size="18" /> Deck</h3><NcButton size="small" variant="tertiary" :disabled="busy" @click="load">Refresh</NcButton></div>
    <template v-if="record.kind !== 'task'">
      <p class="muted">Connect board tasks to this {{ record.kind === 'organization' ? 'organisation' : 'record' }} through linked follow-ups. Its business details remain separate from task progress.</p>
      <div v-if="canEdit" class="button-row wrap"><NcButton size="small" variant="secondary" @click="emit('create', 'task', record)">Add linked task</NcButton><NcButton size="small" variant="secondary" @click="emit('import', record)">Import from Deck</NcButton></div>
      <NcButton v-if="cardUrl" :href="cardUrl" target="_blank" size="small" variant="tertiary">Open existing card</NcButton>
    </template>
    <template v-else>
      <p v-if="state?.connection?.automatic && !state?.connection?.cardId && state?.connection?.status === 'pending'" class="muted" role="status">Waiting to add this task to your selected Deck board.</p>
      <p v-if="state?.connection?.status === 'error' && state?.connection?.error" class="danger-text" role="alert">{{ state.connection.error }}</p>
      <p v-if="state?.connection?.cardId" class="muted">Connected card · {{ state.connection.cardId }}<span v-if="state.connection.lastSynced"> · Last synchronized {{ new Date(state.connection.lastSynced).toLocaleString() }}</span></p>
      <p v-if="state?.decision?.action === 'conflict'" class="integration-conflict" role="status">Both versions changed. Review the differences and choose which version to use.</p>
      <p v-else-if="state?.decision?.action === 'review' && state?.connection?.cardId" class="muted">Choose a direction once to enable synchronization for this existing connection.</p>
      <p v-else-if="state?.connection?.baseline" class="muted">Title, description, dates, completion, tags and assigned users synchronize while Relations is open.</p>
      <details v-if="differences.length" class="deck-differences" open><summary>{{ differences.length }} differing fields</summary><dl><template v-for="key in differences" :key="key"><dt>{{ labels[key] }}</dt><dd><strong>Relations:</strong> {{ value(state.local[key], key) }}</dd><dd><strong>Deck:</strong> {{ value(state.remote[key], key) }}</dd></template></dl></details>
      <div class="button-row wrap">
        <NcButton v-if="cardUrl" :href="cardUrl" target="_blank" size="small" variant="secondary">Open in Deck</NcButton>
        <NcButton v-if="canEdit && state?.remote" size="small" variant="secondary" :disabled="busy" @click="apply('pull')">Use Deck changes</NcButton>
        <NcButton v-if="canEdit && state?.remote" size="small" variant="secondary" :disabled="busy" @click="apply('push')">Send Relations changes</NcButton>
        <NcButton v-if="canEdit" size="small" variant="secondary" :disabled="busy" @click="openForm">{{ state?.connection?.cardId ? 'Change connection' : 'Add to Deck' }}</NcButton>
      </div>
      <div v-if="adding" class="deck-connect-form">
        <label class="field-control field"><span>Board</span><select v-model="boardId" @change="chooseBoard"><option value="">Choose board</option><option v-for="item in boards" :key="item.id" :value="String(item.id)">{{ item.title }}</option></select></label>
        <label class="field-control field"><span>List</span><select v-model="stackId" @change="selectedCard = ''"><option value="">Choose list</option><option v-for="item in stacks" :key="item.id" :value="String(item.id)">{{ item.title }}</option></select></label>
        <label class="field-control field"><span>Card</span><select v-model="selectedCard"><option value="">Create a new card</option><option v-for="card in cards" :key="card.id" :value="String(card.id)">{{ card.title }}</option></select></label>
        <label v-if="selectedCard" class="field-control field"><span>Initial connection</span><select v-model="direction"><option value="pull">Use this card’s task fields in Relations</option><option value="link">Keep each version until the next change</option></select></label>
        <template v-else-if="board">
          <fieldset><legend>Assigned board users</legend><label v-for="user in users" :key="user.id" class="checkbox-label"><input v-model="selectedUsers" type="checkbox" :value="user.id" />{{ user.name }}</label><p v-if="!users.length" class="muted">No assignable board users were returned.</p></fieldset>
          <fieldset><legend>Board tags</legend><label v-for="label in board.labels || []" :key="label.id" class="checkbox-label"><input v-model="selectedTags" type="checkbox" :value="label.title" />{{ label.title }}</label></fieldset>
          <label class="field-control field"><span>Additional tags, separated by commas</span><input v-model="extraTags" type="text" placeholder="Proposal, 2027, Research" /></label>
          <p class="muted">{{ record.name }} · Deadline {{ dateLabel(record.data?.dueAt) }}. The title, description, dates, completion, tags and selected users will be sent to Deck.</p>
        </template>
        <p class="muted">Board members can see the card. The source record and linked documents keep their own access rules. Users outside this workspace stay assigned in Deck.</p>
        <NcButton variant="primary" size="small" :disabled="busy || !boardId || !stackId || board?.permissions?.PERMISSION_EDIT === false" @click="connect">{{ busy ? 'Connecting…' : selectedCard ? 'Connect selected card' : 'Create Deck card' }}</NcButton>
      </div>
    </template>
    <p v-if="error" class="danger-text" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.section-line h3 { display: flex; align-items: center; gap: 8px; }
fieldset { border: 1px solid var(--color-border); border-radius: 8px; padding: 10px; min-width: 0; }
legend { padding: 0 5px; font-size: .9rem; font-weight: 600; }
.deck-differences { margin: 12px 0; border: 1px solid var(--color-border); border-radius: 8px; padding: 10px; }
.deck-differences dl { margin: 8px 0 0; }
.deck-differences dt, .deck-differences dd { display: block; float: none; width: auto; margin: 0; padding: 0; white-space: normal; overflow-wrap: anywhere; }
.deck-differences dt { font-weight: 700; margin-top: 10px; }
.deck-differences dd { font-size: .88rem; max-height: 120px; overflow: auto; }
.integration-conflict { padding: 10px; border-left: 3px solid var(--color-warning); background: var(--color-background-hover); }
</style>
