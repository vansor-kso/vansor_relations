<script setup>
import NcButton from '@nextcloud/vue/components/NcButton'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import Icon from '../Icon.vue'
const props = defineProps({ modelValue: { type: Array, default: () => [] }, disabled: Boolean })
const emit = defineEmits(['update:modelValue'])
/** Stable IDs preserve calendar event identity when milestones are renamed or reordered. */
function add() { emit('update:modelValue', [...props.modelValue, { id: crypto.randomUUID(), name: '', dueAt: '', done: false }]) }
function change(index, key, value) { emit('update:modelValue', props.modelValue.map((item, i) => i === index ? { ...item, [key]: value } : item)) }
function remove(index) { emit('update:modelValue', props.modelValue.filter((_, i) => i !== index)) }
function move(index, offset) {
  const items = [...props.modelValue]; const target = index + offset
  if (target < 0 || target >= items.length) return
  ;[items[index], items[target]] = [items[target], items[index]]
  emit('update:modelValue', items)
}
</script>
<template>
  <section class="editor-section">
    <div class="section-line"><h3>Milestones</h3><NcButton variant="tertiary" size="small" :disabled="disabled || modelValue.length >= 200" @click="add"><template #icon><Icon name="plus" /></template>Add milestone</NcButton></div>
    <p class="muted">Add a delivery or checkpoint. Dated milestones appear in Deadlines and can connect to Calendar.</p>
    <div v-for="(item, index) in modelValue" :key="item.id || index" class="milestone-editor-row">
      <label class="checkbox-label"><input type="checkbox" :checked="item.done" :disabled="disabled" :aria-label="`Complete milestone ${index + 1}`" @change="change(index, 'done', $event.target.checked)" /></label>
      <label class="field-control"><span>Milestone {{ index + 1 }}</span><input :value="item.name" maxlength="255" :disabled="disabled" @input="change(index, 'name', $event.target.value)" /></label>
      <label class="field-control"><span>Due date</span><input type="date" :value="item.dueAt?.slice(0, 10) || ''" :disabled="disabled" @input="change(index, 'dueAt', $event.target.value)" /></label>
      <div class="button-row"><NcActions force-menu force-name size="small" variant="tertiary" menu-name="Options" :aria-label="`Options for milestone ${index + 1}`" :disabled="disabled"><NcActionButton close-after-click :disabled="index === 0" @click="move(index, -1)">Move earlier in list</NcActionButton><NcActionButton close-after-click :disabled="index === modelValue.length - 1" @click="move(index, 1)">Move later in list</NcActionButton><NcActionButton close-after-click @click="remove(index)"><template #icon><Icon name="trash" :size="16" /></template>Remove milestone</NcActionButton></NcActions></div>
    </div>
  </section>
</template>
