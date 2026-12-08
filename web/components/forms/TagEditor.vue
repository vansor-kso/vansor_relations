<script setup>
import { computed, ref, useId } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import { uniqueTags, SUGGESTED_TAGS } from '../../lib/tags.js'

const props = defineProps({ modelValue: { type: Array, default: () => [] }, records: { type: Array, default: () => [] }, disabled: Boolean })
const emit = defineEmits(['update:modelValue'])
const input = ref(''); const error = ref(''); const fieldId = useId()
const selected = computed(() => uniqueTags(props.modelValue))
const suggestions = computed(() => uniqueTags([...props.records.flatMap(record => record.tags || []), ...SUGGESTED_TAGS])
  .filter(tag => !selected.value.some(value => value.toLocaleLowerCase() === tag.toLocaleLowerCase())))

/** Add several pasted labels without silently truncating the server's limits. */
function add(value = input.value) {
  const added = String(value).split(/[,;\n]+/).map(tag => tag.trim()).filter(Boolean)
  const next = uniqueTags([...selected.value, ...added])
  if (next.length > 80 || added.some(tag => tag.length > 100 || tag.includes('\0'))) {
    error.value = 'Use up to 80 tags, each no longer than 100 characters.'
    return
  }
  error.value = ''; input.value = ''; emit('update:modelValue', next)
}
function remove(tag) { emit('update:modelValue', selected.value.filter(value => value !== tag)) }
/** Include a tag still being typed when the enclosing record is saved. */
function commitPending() { if (input.value.trim()) add(); return !error.value }
defineExpose({ commitPending, pending: computed(() => Boolean(input.value.trim())) })
</script>

<template>
  <section class="record-tag-editor" aria-label="Record tags">
    <label :for="fieldId">Tags</label>
    <div v-if="selected.length" class="record-tag-chips">
      <span v-for="tag in selected" :key="tag" class="record-tag-chip">{{ tag }}<button type="button" :disabled="disabled" :aria-label="`Remove tag ${tag}`" @click="remove(tag)"><Icon name="close" :size="14" /></button></span>
    </div>
    <div class="record-tag-input"><input :id="fieldId" v-model="input" :disabled="disabled" :list="`${fieldId}-options`" placeholder="Add a tag, such as RESEARCH" maxlength="1000" @keydown.enter.prevent="add()" /><NcButton variant="secondary" size="small" :disabled="disabled || !input.trim()" @click="add()">Add tag</NcButton></div>
    <datalist :id="`${fieldId}-options`"><option v-for="tag in suggestions" :key="tag" :value="tag" /></datalist>
    <div v-if="suggestions.length" class="record-tag-suggestions" aria-label="Suggested tags"><button v-for="tag in suggestions.slice(0, 6)" :key="tag" type="button" :disabled="disabled" @click="add(tag)">{{ tag }}</button></div>
    <p v-if="error" class="danger-text" role="alert">{{ error }}</p>
    <small>Use your own labels to find and filter related records. Add several with commas.</small>
  </section>
</template>

<style scoped>
.record-tag-editor { display: grid; gap: 8px; margin-block: 14px; min-width: 0; }
.record-tag-editor > label { font-weight: 600; }
.record-tag-chips, .record-tag-suggestions { display: flex; flex-wrap: wrap; gap: 6px; }
.record-tag-chip { display: inline-flex; gap: 6px; align-items: center; padding: 3px 8px; border-radius: var(--border-radius-pill); background: var(--color-background-hover); border: 1px solid var(--color-border); font-size: .875rem; overflow-wrap: anywhere; }
.record-tag-chip button { min-width: 24px; min-height: 24px; padding: 2px; margin: 0; border: 0; background: transparent; display: inline-flex; align-items: center; justify-content: center; }
.record-tag-input { display: flex; align-items: center; gap: 8px; }
.record-tag-input input { min-width: 0; flex: 1; width: 100%; }
.record-tag-suggestions button { min-height: 28px; padding: 2px 8px; margin: 0; font-size: .8125rem; border: 1px solid var(--color-border); border-radius: var(--border-radius-pill); background: transparent; color: var(--color-text-maxcontrast); }
.record-tag-editor small { color: var(--color-text-maxcontrast); line-height: 1.5; }
</style>
