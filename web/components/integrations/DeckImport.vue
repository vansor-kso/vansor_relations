<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import { getDeckBoards, getDeckBoard, getDeckStacks } from '../../lib/integrations/deck.js'
import { cardSnapshot } from '../../lib/integrations/deck-model.js'
import { importDeckCard } from '../../lib/integrations/deck-sync.js'
import { dateLabel } from '../../lib/model.js'

const props = defineProps({ relatedRecord: Object, canEdit: Boolean })
const emit = defineEmits(['imported', 'changed', 'notify'])
const boards = ref([]); const stacks = ref([]); const board = ref(null)
const boardId = ref(''); const stackId = ref(''); const query = ref(''); const selectedIds = ref([])
const visibility = ref('restricted'); const busy = ref(false); const error = ref(''); const result = ref('')
const loadingBoards = ref(true); const loadingCards = ref(false)
const controller = new AbortController()
const cards = computed(() => stacks.value.filter(stack => !stackId.value || Number(stack.id) === Number(stackId.value)).flatMap(stack => (stack.cards || []).filter(card => !card.deletedAt && !card.archived).map(card => ({ ...card, stackTitle: stack.title }))).filter(card => card.title.toLowerCase().includes(query.value.toLowerCase())))

async function chooseBoard() {
  const selected = boardId.value; const signal = controller.signal
  stacks.value = []; selectedIds.value = []; stackId.value = ''; query.value = ''; board.value = null; error.value = ''; result.value = ''
  if (!selected) { loadingCards.value = false; return }
  loadingCards.value = true
  try {
    const [details, lists] = await Promise.all([getDeckBoard(selected, signal), getDeckStacks(selected, signal)])
    signal.throwIfAborted(); if (selected !== boardId.value) return
    board.value = details; stacks.value = lists.filter(item => !item.deletedAt)
  } catch (e) { if (!signal.aborted && selected === boardId.value) error.value = e.message }
  finally { if (!signal.aborted && selected === boardId.value) loadingCards.value = false }
}

async function importSelected() {
  busy.value = true; error.value = ''; result.value = ''
  const signal = controller.signal
  let created = 0; let existing = 0
  try {
    const selected = cards.value.filter(card => selectedIds.value.includes(card.id))
    for (const card of selected) {
      signal.throwIfAborted()
      const imported = await importDeckCard(Number(boardId.value), Number(card.stackId), Number(card.id), { relatedId: props.relatedRecord?.id, visibility: visibility.value }, signal)
      signal.throwIfAborted()
      if (imported.status === 'existing') existing++; else created++
      selectedIds.value = selectedIds.value.filter(id => id !== card.id)
      emit('imported', imported.record)
    }
    result.value = `${created} imported; ${existing} already connected. Linked tasks will synchronize while Relations is open.`
    emit('notify', result.value)
  } catch (e) { if (!signal.aborted) error.value = `${created} imported before this issue: ${e.message}` }
  finally { if (!signal.aborted) busy.value = false }
}

onMounted(async () => {
  try { boards.value = await getDeckBoards(controller.signal) }
  catch (e) { if (!controller.signal.aborted) error.value = e.message }
  finally { if (!controller.signal.aborted) loadingBoards.value = false }
})
onBeforeUnmount(() => controller.abort())
</script>

<template>
  <section class="deck-import">
    <h3>Import board tasks</h3>
    <p class="muted">Choose a board, then select the cards to track in Relations.<span v-if="relatedRecord"> They will be linked to {{ relatedRecord.name }}.</span></p>
    <p v-if="loadingBoards" class="integration-empty-state" role="status">Loading your Deck boards…</p>
    <p v-else-if="!boards.length && !error" class="integration-empty-state">No Deck boards are available. Check Connection settings, or open Deck to create a board or check your access.</p>
    <div class="deck-import-filters"><label class="field-control field"><span>Deck board</span><select v-model="boardId" :disabled="busy || loadingBoards" @change="chooseBoard"><option value="">Choose board</option><option v-for="item in boards" :key="item.id" :value="String(item.id)">{{ item.title }}</option></select></label><label v-if="board" class="field-control field"><span>List</span><select v-model="stackId" :disabled="busy" @change="selectedIds = []"><option value="">All lists</option><option v-for="item in stacks" :key="item.id" :value="String(item.id)">{{ item.title }}</option></select></label></div>
    <p v-if="loadingCards" class="integration-empty-state" role="status">Loading board tasks…</p>
    <label v-if="board" class="field-control field"><span>Search cards</span><input v-model="query" type="search" :disabled="busy" placeholder="Find a card by title" @input="selectedIds = []" /></label>
    <div v-if="board" class="deck-import-cards"><label v-for="card in cards" :key="card.id" class="deck-import-card"><input v-model="selectedIds" type="checkbox" :value="card.id" :disabled="busy || !canEdit" /><span><strong>{{ card.title }}</strong><small>{{ card.stackTitle }} · {{ card.done ? 'Completed' : 'Open' }} · {{ dateLabel(card.duedate) }}</small><small v-if="card.labels?.length">{{ card.labels.map(label => label.title).join(', ') }}</small><small v-if="cardSnapshot(card).assignees.length">Assigned: {{ cardSnapshot(card).assignees.join(', ') }}</small></span></label><p v-if="!cards.length" class="muted">No matching active cards in this board.</p></div>
    <label v-if="board" class="field-control field"><span>Imported task access</span><select v-model="visibility" :disabled="busy"><option value="restricted">Only me, until I share it</option><option value="workspace">This Relations workspace</option></select></label>
    <details v-if="board" class="connection-help"><summary>What is connected?</summary><p>Descriptions, tags, dates, completion and assigned users are included. Importing keeps the card in Deck and reuses an existing linked task. Board membership and document access stay managed in Nextcloud.</p></details>
    <NcButton v-if="canEdit && board" variant="primary" :disabled="busy || !selectedIds.length" @click="importSelected">{{ busy ? 'Importing…' : `Import ${selectedIds.length} selected` }}</NcButton>
    <p v-if="result" role="status">{{ result }}</p><p v-if="error" class="danger-text" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.deck-import { display: grid; gap: 12px; }
.deck-import-filters { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr)); gap: 12px; }
.deck-import-cards { max-height: 420px; overflow: auto; border: 1px solid var(--color-border); border-radius: 8px; }
.deck-import-card { display: flex; gap: 12px; padding: 12px; align-items: flex-start; border-bottom: 1px solid var(--color-border); cursor: pointer; }
.deck-import-card > span { display: grid; gap: 4px; min-width: 0; overflow-wrap: anywhere; }
.deck-import-card input { flex: 0 0 auto; }
.deck-import-card small { color: var(--color-text-maxcontrast); }
</style>
