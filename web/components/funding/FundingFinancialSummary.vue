<script setup>
import { computed } from 'vue'
import { applicationMoney } from '../../lib/funding/application-ui.js'
import '../../styles/funding-applications.css'
const props = defineProps({ summary: { type: Object, required: true }, compact: Boolean, currency: { type: String, default: '' } })
const groups = computed(() => props.summary.currencies.filter(group => !props.currency || (group.currency || 'unknown') === props.currency))
const fields = [
  { key: 'requested', label: 'Applied for' }, { key: 'awarded', label: 'Awarded' },
  { key: 'received', label: 'Actually received' }, { key: 'pending', label: 'Awaiting an answer' },
  { key: 'rejected', label: 'Rejected applications' }, { key: 'outstanding', label: 'Award still to receive' },
]
</script>
<template>
  <div class="funding-money-summary" :class="{ compact }" aria-label="Funding application amounts">
    <p v-if="!groups.length" class="funding-money-empty">Record an application and its amounts to build your funding overview.</p>
    <section v-for="group in groups" :key="group.currency || 'unknown'" class="funding-money-currency" :aria-label="`Funding amounts in ${group.currency || 'unknown currency'}`">
      <h4>{{ group.currency || 'Currency not set' }}</h4>
      <dl class="funding-money-grid">
        <div v-for="field in fields" :key="field.key" :class="{ 'money-received': field.key === 'received' }"><dt>{{ field.label }}</dt><dd>{{ applicationMoney(group[field.key], group.currency) }}</dd><small v-if="group.unknown?.[field.key]">{{ group.unknown[field.key] }} amount{{ group.unknown[field.key] === 1 ? '' : 's' }} not recorded</small></div>
      </dl>
    </section>
    <p v-if="groups.length" class="funding-money-note">Known application amounts only, grouped by currency. Awarded is a decision; received is money recorded in the payment ledger.</p>
  </div>
</template>
