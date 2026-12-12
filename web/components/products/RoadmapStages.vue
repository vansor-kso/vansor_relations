<script setup>
import { computed, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import { PRODUCT_STAGES } from '../../lib/products/model.js'
import { productStageGroups, productsAtStage } from '../../lib/products/visuals.js'
import { dateLabel, titleCase } from '../../lib/model.js'

const props = defineProps({ records: { type: Array, default: () => [] }, stage: { type: String, default: '' }, canEdit: Boolean, busy: Boolean })
const emit = defineEmits(['select', 'edit', 'move-stage', 'update:stage'])
const limit = ref(3)
const metric = ref('trl')
const editing = ref('')
const stages = computed(() => productStageGroups(props.records))
const visible = computed(() => productsAtStage(props.records, props.stage))
const focus = computed(() => visible.value.find(item => item.id === editing.value))
const groups = computed(() => stages.value.filter(item => (!props.stage || props.stage === item.id) && item.records.length))
const hidden = computed(() => groups.value.reduce((count, group) => count + Math.max(0, group.records.length - limit.value), 0))
watch(() => props.stage, () => { limit.value = props.stage ? 12 : 3; editing.value = '' })
watch(() => props.records, () => { if (!focus.value) editing.value = '' })

/** Report only a saved assessment or calendar date on a roadmap node. */
function detail(item) {
  if (metric.value === 'trl') return item.data.trl ? 'TRL ' + item.data.trl : 'TRL unknown'
  if (metric.value === 'type') return titleCase(item.data.initiativeType)
  return item.data.dueAt ? dateLabel(item.data.dueAt) : 'No decision date'
}

/** Preserve the displayed stage until the parent confirms the saved move. */
function move(event) {
  const item = focus.value
  if (!item || !props.canEdit || props.busy) return
  const requested = event.target.value
  event.target.value = item.data.stage || 'evaluating'
  if (PRODUCT_STAGES.includes(requested) && requested !== event.target.value) emit('move-stage', item, requested)
}
</script>
<template>
  <section class="roadmap-stages" aria-label="Portfolio stage overview">
    <header>
      <h3>Development stages</h3>
      <label>Show on chart
        <select v-model="metric" aria-label="Roadmap labels">
          <option value="trl">Technology readiness</option>
          <option value="due">Decision date</option>
          <option value="type">Product type</option>
        </select>
      </label>
      <NcButton v-if="stage" variant="tertiary" size="small" @click="emit('update:stage', '')">Show all stages</NcButton>
    </header>
    <div class="stage-bars">
      <button v-for="item in stages" :key="item.id" :data-stage="item.id" :aria-pressed="stage === item.id"
        @click="emit('update:stage', stage === item.id ? '' : item.id)">
        <span>{{ titleCase(item.id) }}</span><strong>{{ item.records.length }}</strong>
      </button>
    </div>
    <div v-if="groups.length" class="stage-branches">
      <section v-for="group in groups" :key="group.id" :data-stage="group.id" :aria-label="titleCase(group.id)">
        <h4>{{ titleCase(group.id) }}</h4>
        <div class="stage-items">
          <article v-for="item in group.records.slice(0, limit)" :key="item.id" :class="{ 'is-editing': editing === item.id }">
            <button class="stage-node" :aria-label="'Open ' + item.name" :title="item.name" @click="emit('select', item.id)">
              <strong>{{ item.name }}</strong><small>{{ detail(item) }}</small>
            </button>
            <button v-if="canEdit" class="stage-manage" :aria-label="'Plan ' + item.name + ' stage and dates'"
              :aria-expanded="editing === item.id" @click="editing = editing === item.id ? '' : item.id">•••</button>
            <div v-if="canEdit && focus?.id === item.id" class="stage-edit">
              <select :value="item.data.stage || 'evaluating'" :disabled="busy" :aria-label="'Stage for ' + item.name" @change="move">
                <option v-for="value in PRODUCT_STAGES" :key="value" :value="value">{{ titleCase(value) }}</option>
              </select>
              <NcButton :disabled="busy" variant="tertiary" size="small" @click="emit('edit', item)">Plan dates</NcButton>
            </div>
          </article>
        </div>
      </section>
    </div>
    <p v-else>No products or ideas in this stage.</p>
    <NcButton v-if="hidden" variant="secondary" size="small" @click="limit += 12">Show more ({{ hidden }} remaining)</NcButton>
  </section>
</template>
<style scoped>
.roadmap-stages { min-width:0; display:grid; gap:16px; }
.roadmap-stages header,.roadmap-stages label { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
.roadmap-stages header h3 { margin:0 auto 0 0; font-size:17px; }
.roadmap-stages select { max-width:100%; min-width:0; }
[data-stage] { --stage:var(--teal); }
[data-stage=idea] { --stage:#9877c9; } [data-stage=evaluating] { --stage:#547bc4; }
[data-stage=planned] { --stage:#2092aa; } [data-stage=in-progress] { --stage:#d99223; }
[data-stage=completed] { --stage:#269575; } [data-stage=parked] { --stage:#81909e; }
.stage-bars { display:grid; grid-template-columns:repeat(6,minmax(0,1fr)); gap:6px; }
.stage-bars button { display:flex; flex-direction:column-reverse; align-items:center; gap:4px; position:relative; padding:6px 2px; font-size:13px; font-weight:500; border-radius:10px; color:var(--ink); background:transparent; border:1px solid transparent; white-space:normal; height:auto; }
.stage-bars button:hover,.stage-bars button[aria-pressed=true] { background:var(--teal-wash); border-color:var(--stage); }
.stage-bars strong { display:grid; place-items:center; z-index:1; width:38px; height:38px; font-size:17px; border:3px solid var(--stage); background:var(--paper); border-radius:50%; }
.stage-bars button:not(:nth-child(5)):not(:last-child)::after { content:''; position:absolute; inset-inline-start:50%; top:24px; width:calc(100% + 8px); border-top:2px solid var(--line-strong); pointer-events:none; }
.stage-branches { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr)); gap:14px; min-width:0; }
.stage-branches section { min-width:0; }
.stage-branches h4 { font-size:13px; margin:0; padding-inline-start:9px; border-inline-start:4px solid var(--stage); }
.stage-items { margin-inline-start:2px; display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,185px),1fr)); gap:9px 18px; padding:10px 0 0; padding-inline-start:13px; border-inline-start:1px solid var(--stage); }
.stage-items article { min-width:0; position:relative; display:grid; grid-template-columns:1fr auto; align-self:start; align-items:center; border:1px solid var(--line); border-radius:10px; background:var(--paper); }
.stage-items article::before { content:''; position:absolute; inset-inline-start:-14px; width:13px; top:28px; border-top:1px solid var(--stage); }
.stage-items article:is(:hover,:focus-within,.is-editing) { border-color:var(--stage); background:var(--canvas); }
.stage-node,.stage-manage { min-width:0; height:auto; background:transparent; color:var(--ink); border:0; margin:0; padding:8px 10px; }
.stage-node { display:grid; text-align:start; gap:3px; line-height:1.4; }
.stage-node strong,.stage-node small { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.stage-node small { font-size:12px; color:var(--muted); }
.stage-manage { min-height:36px; }
.stage-edit { grid-column:1/-1; display:flex; gap:4px; align-items:center; flex-wrap:wrap; padding:6px; border-top:1px solid var(--line); }
@container (max-width:740px) {
  .stage-bars { grid-template-columns:repeat(3,minmax(0,1fr)); }
  .stage-bars button:nth-child(3)::after { display:none; }
}
</style>
