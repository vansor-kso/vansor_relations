<script setup>
import { computed, ref, useId } from 'vue'
import { normalizeMailAddresses, normalizeMailDomains } from '../../../shared/mail-rules.js'

const props = defineProps({ modelValue: { type: Object, required: true }, disabled: Boolean })
const emit = defineEmits(['update:modelValue'])
const fieldId = useId()
const addresses = ref((props.modelValue.mailAddresses || []).join('\n'))
const domains = ref((props.modelValue.mailDomains || []).join('\n'))
const errors = ref({})
const contactEmails = computed(() => [props.modelValue.email, props.modelValue.secondaryEmail].filter(Boolean))
const split = value => String(value).split(/[,;\n]+/).map(item => item.trim()).filter(Boolean)
function update(key, value) { emit('update:modelValue', { ...props.modelValue, [key]: value }) }
function edit(key, text) { update(key, split(text)); errors.value = { ...errors.value, [key]: '' } }
/** Keep invalid input visible, and block saving until both lists can be normalized. */
function validate() {
  const next = { ...props.modelValue }; const problems = {}
  for (const [key, text, normalize] of [['mailAddresses', addresses.value, normalizeMailAddresses], ['mailDomains', domains.value, normalizeMailDomains]]) {
    try { next[key] = normalize(split(text)) } catch (error) { problems[key] = error.message }
  }
  errors.value = problems
  if (Object.keys(problems).length) return false
  emit('update:modelValue', next)
  return true
}
defineExpose({ validate })
</script>

<template>
  <div class="mail-rules-form">
    <label class="mail-toggle"><input type="checkbox" :disabled="disabled" :checked="modelValue.mailTrackingEnabled !== false" @change="update('mailTrackingEnabled', $event.target.checked)" /><span>Show matching emails for this record</span></label>
    <p class="mail-help">Each person sees messages from their own connected Nextcloud Mail accounts. Shared tracking rules do not share anyone’s mailbox.</p>
    <label class="mail-toggle"><input type="checkbox" :disabled="disabled" :checked="modelValue.mailIncludeContactAddresses !== false" @change="update('mailIncludeContactAddresses', $event.target.checked)" /><span>Include this record’s contact email addresses</span></label>
    <p v-if="contactEmails.length" class="mail-help">{{ contactEmails.join(' · ') }}</p>
    <div class="mail-rule-field">
      <label :for="`${fieldId}-addresses`">Additional email addresses</label>
      <textarea :id="`${fieldId}-addresses`" v-model="addresses" :disabled="disabled" rows="3" placeholder="person@example.org&#10;grants@example.org" :aria-invalid="Boolean(errors.mailAddresses)" :aria-describedby="`${fieldId}-addresses-help`" @input="edit('mailAddresses', addresses)" @blur="validate" />
      <small :id="`${fieldId}-addresses-help`">Up to 30 exact addresses. Use one per line, or separate with commas.</small>
      <p v-if="errors.mailAddresses" class="danger-text" role="alert">{{ errors.mailAddresses }}</p>
    </div>
    <div class="mail-rule-field">
      <label :for="`${fieldId}-domains`">Email domains</label>
      <textarea :id="`${fieldId}-domains`" v-model="domains" :disabled="disabled" rows="2" placeholder="partner.example.invalid" :aria-invalid="Boolean(errors.mailDomains)" :aria-describedby="`${fieldId}-domains-help`" @input="edit('mailDomains', domains)" @blur="validate" />
      <small :id="`${fieldId}-domains-help`">A domain includes every address at that exact domain. You can also enter *@partner.example.invalid. Add subdomains separately. Up to 30 domains.</small>
      <p v-if="errors.mailDomains" class="danger-text" role="alert">{{ errors.mailDomains }}</p>
    </div>
    <p class="mail-help">Matching covers senders and recipients. Opening a message takes you to Nextcloud Mail. Funding decisions stay under your control.</p>
  </div>
</template>

<style scoped>
.mail-rules-form { display: grid; gap: 12px; min-width: 0; }
.mail-toggle { display: flex; align-items: flex-start; gap: 8px; line-height: 1.5; cursor: pointer; }
.mail-toggle input { flex: 0 0 auto; margin: 5px 0 0; }
.mail-rule-field { display: grid; gap: 6px; min-width: 0; }
.mail-rule-field > label { font-weight: 600; }
.mail-rule-field textarea { box-sizing: border-box; width: 100%; max-width: 100%; resize: vertical; font: inherit; margin: 0; }
.mail-help, .mail-rule-field small { margin: 0; color: var(--color-text-maxcontrast); line-height: 1.5; font-size: .875rem; overflow-wrap: anywhere; }
.mail-rules-form .danger-text { margin: 0; }
</style>
