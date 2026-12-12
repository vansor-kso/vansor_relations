<script setup>
import { computed, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import { KIND_LABELS, titleCase } from '../../lib/model.js'

const props = defineProps({ record: { type: Object, required: true }, groups: { type: Array, required: true }, canEdit: Boolean, busy: Boolean })
const emit = defineEmits(['select', 'edit'])
const hidden = ref([])
const metric = ref('kind')
const limit = ref(4)
const branches = computed(() => props.groups.filter(group => group.records.length && !hidden.value.includes(group.id)))
const count = computed(() => props.groups.reduce((sum, group) => sum + group.records.length, 0))
const more = computed(() => branches.value.reduce((sum, group) => sum + Math.max(0, group.records.length - limit.value), 0))

/** Toggle a whole branch independently. This cannot change any saved relationship. */
function toggle(id) {
  hidden.value = hidden.value.includes(id) ? hidden.value.filter(value => value !== id) : [...hidden.value, id]
}

/** Do not carry a hidden category or an expanded branch into another product. */
watch(() => props.record.id, () => { hidden.value = []; limit.value = 4 })
</script>
<template>
  <article class="product-links" aria-label="Linked records diagram">
    <header>
      <h3>Connected funding, partners and work</h3>
      <NcButton v-if="canEdit" :disabled="busy" variant="tertiary" size="small" @click="emit('edit', record)">Edit connections</NcButton>
    </header>
    <template v-if="count">
      <div class="link-controls" role="group" aria-label="Visible branches">
        <button v-for="group in groups" :key="group.id" :disabled="!group.records.length"
          :aria-pressed="!hidden.includes(group.id) && !!group.records.length" @click="toggle(group.id)">
          {{ group.label }} · {{ group.records.length }}
        </button>
        <label>Labels
          <select v-model="metric" aria-label="Connection labels">
            <option value="kind">Record type</option>
            <option value="status">Status</option>
            <option value="name">Names only</option>
          </select>
        </label>
      </div>
      <div v-if="branches.length" class="link-map">
        <strong class="link-source">{{ record.name }}</strong>
        <div class="link-branches">
          <section v-for="branch in branches" :key="branch.id" :aria-label="branch.label">
            <h4>{{ branch.label }}</h4>
            <div class="link-leaves">
              <div v-for="item in branch.records.slice(0, limit)" :key="item.id" class="link-leaf">
                <button @click="emit('select', item.id)">
                  <strong>{{ item.name }}</strong>
                  <small v-if="metric !== 'name'">{{ metric === 'kind' ? KIND_LABELS[item.kind] : titleCase(item.status || 'unknown') }}</small>
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
      <NcButton v-else variant="secondary" @click="hidden = []">Show all connections</NcButton>
      <NcButton v-if="more" variant="tertiary" size="small" @click="limit += 8">Show more ({{ more }} remaining)</NcButton>
      <small>Links show saved relationships. Confirm awards and partnerships separately.</small>
    </template>
    <p v-else>No linked records are visible.</p>
  </article>
</template>
<style scoped>
.product-links { min-width:0; container-type:inline-size; display:grid; gap:14px; border:1px solid var(--line); padding:16px; border-radius:12px; }
.product-links header,.link-controls,.link-controls label { display:flex; align-items:center; flex-wrap:wrap; gap:8px; }
.product-links header { justify-content:space-between; }
.product-links h3,.product-links h4 { margin:0; }
.product-links small { font-size:12px; color:var(--muted); }
.link-controls label { margin-inline-start:auto; font-size:13px; }
.link-controls button,.link-leaf button { background:var(--paper); color:var(--ink); border:1px solid var(--line); margin:0; padding:6px 10px; min-height:34px; height:auto; white-space:normal; line-height:1.4; overflow-wrap:anywhere; }
.link-controls button[aria-pressed=true],.link-leaf button:hover { background:var(--teal-wash); border-color:var(--teal); }
.link-map { display:grid; grid-template-columns:minmax(130px,23%) 1fr; align-items:center; gap:32px; }
.link-source { border:2px solid var(--teal); border-radius:10px; padding:14px; text-align:center; overflow-wrap:anywhere; position:relative; }
.link-source::after,.link-branches section::before { position:absolute; content:''; border-top:2px solid var(--teal); top:50%; }
.link-source::after { inset-inline-start:100%; width:34px; }
.link-branches { min-width:0; border-inline-start:2px solid var(--teal); display:grid; gap:14px; }
.link-branches section { display:grid; grid-template-columns:minmax(100px,24%) 1fr; align-items:center; position:relative; padding-inline-start:22px; }
.link-branches section::before { inset-inline-start:0; width:22px; }
.link-branches h4 { text-align:center; font-size:14px; padding:8px; background:var(--teal-wash); border-radius:8px; overflow-wrap:anywhere; }
.link-leaves { min-width:0; position:relative; }
.link-leaves::before { position:absolute; content:''; inset-inline-start:0; width:10px; top:50%; border-top:1px solid var(--line-strong); }
.link-leaf { padding:3px 0 3px 22px; position:relative; min-width:0; }
.link-leaf::before { position:absolute; content:''; inset-inline-start:10px; top:50%; width:12px; border-top:1px solid var(--line-strong); }
.link-leaf::after { position:absolute; content:''; inset-inline-start:10px; top:0; bottom:0; border-inline-start:1px solid var(--line-strong); }
.link-leaf:first-of-type::after { top:50%; }
.link-leaf:last-of-type::after { bottom:50%; }
.link-leaf button { display:flex; flex-wrap:wrap; align-items:center; gap:4px 8px; justify-content:space-between; text-align:start; width:100%; border-radius:8px; }
@container (max-width:660px) {
  .link-map { display:block; }
  .link-source { display:block; text-align:start; }
  .link-source::after { display:none; }
  .link-branches { margin-inline-start:8px; padding-top:12px; }
  .link-branches section { grid-template-columns:minmax(0,1fr); padding-inline-start:12px; }
  .link-branches section::before { width:12px; top:18px; }
  .link-branches h4 { text-align:start; }
  .link-leaves::before { display:none; }
  .link-leaf:first-of-type::after { top:0; }
  .link-controls label { margin-inline-start:0; }
}
</style>
