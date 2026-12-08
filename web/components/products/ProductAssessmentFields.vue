<script setup>
import { TRL_LEVELS } from '../../lib/products/roadmap.js'

const props = defineProps({ data: { type: Object, required: true }, section: { type: String, required: true } })
/** Empty optional numeric fields remain unknown; zero is a meaningful estimate. */
function number(event, key) { props.data[key] = event.target.value === '' ? null : Number(event.target.value) }
</script>

<template>
  <div v-if="section === 'profile'">
    <div class="field-grid"><label class="field-control field" data-product-field="productLine"><span>Product line</span><input v-model="data.productLine" maxlength="2048" placeholder="Your product family or business area" /></label><label class="field-control field" data-product-field="trl"><span>Current technology readiness</span><select :value="data.trl ?? ''" @change="number($event, 'trl')"><option value="">TRL not assessed yet</option><option v-for="level in TRL_LEVELS" :key="level.value" :value="level.value">TRL {{ level.value }} · {{ level.label }}</option></select></label></div>
    <details class="priority-optional product-profile-options"><summary>Technology & target readiness <span>Optional</span></summary>
      <div class="field-grid"><label class="field-control field" data-product-field="offeringType"><span>Offering type</span><select v-model="data.offeringType"><option value="">Not specified</option><option value="hardware">Hardware</option><option value="software">Software</option><option value="hybrid">Hardware & software</option><option value="service">Service</option><option value="other">Other</option></select></label><label class="field-control field" data-product-field="targetTrl"><span>Target TRL</span><select :value="data.targetTrl ?? ''" @change="number($event, 'targetTrl')"><option value="">Not set</option><option v-for="level in TRL_LEVELS" :key="level.value" :value="level.value">TRL {{ level.value }} · {{ level.label }}</option></select></label></div>
      <label class="field-control field" data-product-field="topic"><span>Topic / customer problem</span><input v-model="data.topic" maxlength="2048" placeholder="e.g. monitoring, resilient positioning, signal analysis" /></label>
      <label class="field-control field" data-product-field="technologies"><span>Technologies</span><input v-model="data.technologies" maxlength="2048" placeholder="Separate technologies with semicolons" /></label>
      <label class="field-control field" data-product-field="trlEvidence"><span>What demonstrates this TRL?</span><textarea v-model="data.trlEvidence" rows="2" maxlength="30000" placeholder="Prototype, test result, demonstration or operational evidence" /></label>
      <p class="field-hint">TRL describes technical maturity. It does not measure customer demand or revenue. <a href="https://ec.europa.eu/regional_policy/policy/evaluations/experimentation/how-to-design/survey-question-repository/technology-readiness-level_en" target="_blank" rel="noopener noreferrer">About the nine TRL levels</a></p>
    </details>
  </div>
  <details v-else-if="section === 'commercial'" class="priority-optional product-commercial-options"><summary>Commercial assumptions & market size <span>Optional</span></summary>
    <div class="field-grid"><label class="field-control field" data-product-field="revenueProbability"><span>Likelihood of this commercial outcome (%)</span><input type="number" min="0" max="100" step="any" :value="data.revenueProbability" placeholder="Unknown" @input="number($event, 'revenueProbability')" /></label><label class="field-control field" data-product-field="revenueHorizon"><span>Estimate period</span><input v-model="data.revenueHorizon" maxlength="2048" placeholder="e.g. first year after launch" /></label></div>
    <p class="field-hint">Use a documented team estimate. It is separate from the priority score and is not a guaranteed outcome.</p>
    <label class="field-control field" data-product-field="developmentCost"><span>Development budget estimate ({{ data.currency || 'set the currency above' }})</span><input type="number" min="0" max="1000000000000" step="any" :value="data.developmentCost" placeholder="Unknown" @input="number($event, 'developmentCost')" /></label>
    <details class="priority-optional product-tam-options"><summary>Total addressable market (TAM) <span>Optional</span></summary>
      <div class="field-grid"><label class="field-control field" data-product-field="tamAmount"><span>Market size</span><input type="number" min="0" max="1000000000000" step="any" :value="data.tamAmount" placeholder="Unknown" @input="number($event, 'tamAmount')" /></label><label class="field-control field" data-product-field="tamCurrency"><span>TAM currency</span><input v-model="data.tamCurrency" maxlength="3" placeholder="EUR, DKK, SEK…" @input="data.tamCurrency = data.tamCurrency.toUpperCase()" /></label></div>
      <label class="field-control field" data-product-field="tamBasis"><span>Market scope, period & assumptions</span><textarea v-model="data.tamBasis" rows="2" maxlength="30000" placeholder="Which customer segment, geography and year does this cover?" /></label>
      <label class="field-control field" data-product-field="marketEvidenceUrl"><span>Market evidence link</span><input v-model="data.marketEvidenceUrl" type="url" maxlength="2048" placeholder="https://…" /></label><p class="field-hint">TAM is the addressable market estimate, not the revenue you expect your company to earn.</p>
    </details>
  </details>
  <details v-else-if="section === 'evidence'" class="priority-optional product-evidence-options"><summary>Customer commitment & strategic fit <span>Optional</span></summary>
    <label class="field-control field" data-product-field="customerEvidence"><span>What customer evidence do we have?</span><textarea v-model="data.customerEvidence" rows="3" maxlength="30000" placeholder="Name the customer, what they need, and whether interest, a pilot, a commitment or a contract is evidenced." /></label>
    <label class="field-control field" data-product-field="strategicFitNotes"><span>How does this fit our direction?</span><textarea v-model="data.strategicFitNotes" rows="2" maxlength="30000" placeholder="Existing capability, product pathway, reusable technology or partner contribution" /></label>
  </details>
</template>
