<script setup>
import { computed, ref, watch } from 'vue'
import { PRODUCT_STAGES } from '../../lib/products/model.js'
import { productStageGroups, productsAtStage } from '../../lib/products/visuals.js'
import { titleCase } from '../../lib/model.js'
import NcButton from '@nextcloud/vue/components/NcButton'
const props = defineProps({ records: { type: Array, default: () => [] }, stage: { type: String, default: '' }, canEdit: Boolean, busy: Boolean })
const emit = defineEmits(['select', 'edit', 'move-stage', 'update:stage'])
const limit = ref(12)
const active = computed(() => productsAtStage(props.records))
const stages = computed(() => productStageGroups(props.records))
const visible = computed(() => productsAtStage(props.records, props.stage))
watch([() => props.stage, () => props.records], () => { limit.value = 12 })
</script>
<template>
  <section class="roadmap-stages" aria-label="Portfolio stage overview">
    <h3>Portfolio at a glance</h3>
    <div class="stage-bars"><button v-for="item in stages" :key="item.id" :aria-pressed="stage === item.id" @click="emit('update:stage', stage === item.id ? '' : item.id)"><span>{{ titleCase(item.id) }}</span><strong>{{ item.records.length }}</strong><i :style="{ width: `${item.records.length / Math.max(active.length, 1) * 100}%` }" /></button></div>
    <p>Choose a stage to filter the cards and timeline together. Open a product or edit its stage and planned dates.</p>
    <NcButton v-if="stage" variant="tertiary" size="small" @click="emit('update:stage', '')">Show all stages</NcButton>
    <div class="stage-items"><article v-for="item in visible.slice(0, limit)" :key="item.id"><button class="text-button" @click="emit('select', item.id)">{{ item.name }}</button><small>{{ item.data.startAt || 'Start not set' }} → {{ item.data.endAt || 'Finish not set' }}</small><label v-if="canEdit">Stage<select :value="item.data.stage || 'evaluating'" :disabled="busy" :aria-label="`Stage for ${item.name}`" @change="emit('move-stage', item, $event.target.value)"><option v-for="value in PRODUCT_STAGES" :key="value" :value="value">{{ titleCase(value) }}</option></select></label><small v-else>{{ titleCase(item.data.stage || 'evaluating') }}</small><NcButton v-if="canEdit" :disabled="busy" variant="tertiary" size="small" @click="emit('edit', item)">Plan dates</NcButton></article></div>
    <p v-if="!visible.length">No products or ideas in this stage.</p><NcButton v-if="visible.length > limit" variant="secondary" size="small" @click="limit += 12">Show more ({{ visible.length - limit }} remaining)</NcButton>
  </section>
</template>
<style scoped>
.roadmap-stages { padding: 16px; border: 1px solid var(--color-border); border-radius: 12px; margin-bottom: 18px; }
.stage-bars { display: grid; grid-template-columns: repeat(auto-fit, minmax(125px, 1fr)); gap: 8px; margin: 12px 0; }
.stage-bars button { display: grid; gap: 8px; text-align: left; min-height: 92px; border: 1px solid var(--color-border); padding: 12px; background: var(--color-main-background); }
.stage-bars button[aria-pressed=true] { border-color: var(--color-primary-element); }
.stage-bars strong { font-size: 24px; }.stage-bars i { height: 6px; background: var(--color-primary-element); border-radius: 4px; }
.stage-items { display: grid; grid-template-columns: repeat(auto-fit,minmax(240px,1fr)); gap: 8px; margin-top: 12px; }.stage-items article { display: grid; gap: 5px; padding: 12px; border: 1px solid var(--color-border); border-radius: 8px; }.stage-items small { color: var(--color-text-maxcontrast); }
</style>
