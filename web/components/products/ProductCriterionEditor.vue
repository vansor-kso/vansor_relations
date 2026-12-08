<script setup>
import NcButton from '@nextcloud/vue/components/NcButton'
import { PRODUCT_BUILTIN_KEYS } from '../../../shared/product-priority-rubric.js'
defineProps({ criterion: { type: Object, required: true }, disabled: Boolean })
const emit = defineEmits(['remove'])
</script>

<template>
  <fieldset class="criterion-editor" :disabled="disabled">
    <legend>{{ criterion.label || 'New criterion' }}</legend>
    <div class="criterion-main">
      <label class="criterion-enabled"><input v-model="criterion.enabled" type="checkbox" /><span>Use in score</span></label>
      <label class="criterion-weight"><span>Weight (%)</span><input v-model.number="criterion.weight" type="number" min="0" max="100" step="1" :aria-label="`${criterion.label || 'Criterion'} weight percent`" /></label>
      <NcButton v-if="!PRODUCT_BUILTIN_KEYS.includes(criterion.key) && !disabled" variant="tertiary" :aria-label="`Remove ${criterion.label || 'custom criterion'}`" @click="emit('remove')">Remove</NcButton>
    </div>
    <div class="criterion-text"><label><span>Short label</span><input v-model="criterion.label" maxlength="80" /></label><label><span>Question asked during assessment</span><input v-model="criterion.question" maxlength="240" /></label></div>
    <details class="criterion-anchors"><summary>Rating labels · 0 to 5</summary><p>Higher always means better. Keep the direction consistent for every question.</p><div class="criterion-options"><label v-for="(_, index) in criterion.options" :key="index"><span>{{ index }}</span><input v-model="criterion.options[index]" :aria-label="`${criterion.label || 'Criterion'} rating ${index}`" maxlength="80" /></label></div></details>
    <small v-if="['easeScore', 'fitScore'].includes(criterion.key)" class="criterion-note">When active, 0 also flags {{ criterion.key === 'easeScore' ? '“Not currently feasible”' : '“Outside our pathway”' }}. Use a custom criterion for a different meaning.</small>
    <small class="criterion-key">Stable identifier: <code>{{ criterion.key }}</code></small>
  </fieldset>
</template>

<style scoped>
.criterion-editor{min-width:0;margin:0;padding:16px;border:1px solid var(--color-border,#ddd);border-radius:var(--border-radius-large,12px);background:var(--color-main-background,#fff)}
.criterion-editor legend{padding:0 6px;font-weight:600;max-width:95%;overflow-wrap:anywhere}.criterion-main{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-bottom:12px}.criterion-enabled{display:flex;align-items:center;gap:8px;flex:1}.criterion-enabled input{width:20px;height:20px;margin:0}.criterion-weight{display:flex;align-items:center;gap:8px}.criterion-weight input{width:86px}.criterion-text{display:grid;grid-template-columns:minmax(140px,1fr) minmax(180px,2fr);gap:12px}.criterion-text label,.criterion-options label{display:flex;flex-direction:column;gap:5px;min-width:0}.criterion-text input,.criterion-options input{width:100%;min-width:0;box-sizing:border-box}.criterion-anchors{margin-top:12px}.criterion-anchors summary{cursor:pointer;padding:7px 0}.criterion-anchors p,.criterion-note,.criterion-key{color:var(--color-text-maxcontrast,#666);font-size:13px;overflow-wrap:anywhere}.criterion-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.criterion-options label{flex-direction:row;align-items:center}.criterion-options label>span{min-width:16px;font-weight:600}.criterion-note,.criterion-key{display:block;margin-top:8px}.criterion-key code{font-size:11px}@media(max-width:650px){.criterion-text,.criterion-options{grid-template-columns:1fr}.criterion-editor{padding:12px}.criterion-weight{flex-wrap:wrap}}
</style>
