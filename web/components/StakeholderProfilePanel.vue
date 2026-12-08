<script setup>
import { computed, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcDialog from '@nextcloud/vue/components/NcDialog'
import StakeholderProfileFields from './forms/StakeholderProfileFields.vue'
import { fieldsFor } from '../lib/fields.js'
import { dateLabel } from '../lib/model.js'
import { validateRecordDraft } from '../lib/recordValidation.js'
const props = defineProps({ record: Object, canEdit: Boolean, busy: Boolean, save: Function })
const emit = defineEmits(['notify'])
const source = ref(null); const draft = ref(null); const initial = ref(''); const error = ref(''); const saving = ref(false); const discard = ref(false)
const fields = computed(() => fieldsFor(props.record.kind).filter(field => field.section === 'partner-profile' && field.key !== 'doNotContact' && field.key !== 'expertiseTags' && field.key !== 'services' && hasValue(props.record.data[field.key])))
const canWrite = computed(() => props.canEdit && typeof props.save === 'function')
const busyNow = computed(() => props.busy || saving.value)
function hasValue(value) { return Array.isArray(value) ? value.length > 0 : value !== undefined && value !== null && value !== '' }
function value(field) { const result = props.record.data[field.key]; return Array.isArray(result) ? result.join(', ') : field.type === 'date' ? dateLabel(result) : result }
/** Editing starts from the current revision, preserving every unrelated record field. */
function open() { source.value = JSON.parse(JSON.stringify(props.record)); draft.value = JSON.parse(JSON.stringify(source.value.data)); initial.value = JSON.stringify(draft.value); error.value = '' }
function close() { if (busyNow.value) return; if (JSON.stringify(draft.value) !== initial.value) discard.value = true; else draft.value = null }
async function submit() {
  error.value = ''
  const updated = { ...source.value, data: draft.value }
  const problems = validateRecordDraft(updated)
  if (problems.length) { error.value = problems[0].message; return }
  saving.value = true
  try { await props.save(updated); draft.value = null; emit('notify', 'Stakeholder capability profile saved.') }
  catch (failure) { error.value = failure.message + (failure.status === 409 ? ' Your draft is preserved. Close it and refresh to load the latest version.' : '') }
  finally { saving.value = false }
}
watch(() => props.record.id, () => { draft.value = null; discard.value = false })
</script>
<template>
  <section class="drawer-section stakeholder-profile-panel" aria-label="Stakeholder capabilities">
    <header class="section-line"><h3>Capabilities & partnering</h3><NcButton v-if="canWrite" variant="tertiary" size="small" :disabled="busy" @click="open">{{ fields.length || record.data.expertiseTags?.length || record.data.services ? 'Edit profile' : 'Add profile' }}</NcButton></header>
    <div v-if="record.data.expertiseTags?.length" class="tag-list"><span v-for="tag in record.data.expertiseTags" :key="tag">{{ tag }}</span></div>
    <p v-if="record.data.services" class="preserve-lines">{{ record.data.services }}</p>
    <p v-if="!fields.length && !record.data.expertiseTags?.length && !record.data.services" class="muted">Add skills, resources, project experience and availability so the team can find suitable funding partners.</p>
    <details v-if="fields.length" class="drawer-disclosure"><summary>Experience, capacity & evidence</summary><dl class="detail-list"><template v-for="field in fields" :key="field.key"><dt>{{ field.label }}</dt><dd class="preserve-lines">{{ value(field) }}</dd></template></dl></details>
    <NcDialog v-if="draft" :open="true" name="Stakeholder capability profile" :no-close="busyNow" :close-on-click-outside="false" size="normal" class="vansor-dialog" @update:open="!$event && close()">
      <form class="vansor-ui record-form" novalidate @submit.prevent="submit"><div class="modal-body"><h3>{{ source.name }}</h3><p v-if="error" class="message error" role="alert">{{ error }}</p><fieldset :disabled="busyNow"><StakeholderProfileFields v-model="draft" :kind="source.kind" :disabled="busyNow" /></fieldset></div><footer class="modal-footer"><span class="muted">Keep facts, sources and unknowns clear.</span><div><NcButton variant="secondary" type="button" :disabled="busyNow" @click="close">Cancel</NcButton><NcButton variant="primary" type="submit" :disabled="busyNow">{{ saving ? 'Saving…' : 'Save capability profile' }}</NcButton></div></footer></form>
    </NcDialog>
    <NcDialog v-if="discard" :open="true" name="Discard profile changes?" class="vansor-dialog" @update:open="discard = false"><p>Your changes have not been saved.</p><template #actions><NcButton variant="secondary" @click="discard = false">Keep editing</NcButton><NcButton variant="error" @click="draft = null; discard = false">Discard changes</NcButton></template></NcDialog>
  </section>
</template>
<style scoped>.stakeholder-profile-panel>header{gap:10px;flex-wrap:wrap}.stakeholder-profile-panel .tag-list{margin-bottom:10px}.stakeholder-profile-panel .drawer-disclosure{margin-top:12px}.stakeholder-profile-panel .detail-list{margin-top:14px}</style>
