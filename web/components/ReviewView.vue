<script setup>
import NcButton from '@nextcloud/vue/components/NcButton'
import { computed, ref } from 'vue'
import Icon from './Icon.vue'
import { dateLabel, titleCase } from '../lib/model.js'
import { runtime } from '../lib/api.js'
import { VERSION } from '../../shared/constants.js'

const props = defineProps({ records: Array, boot: Object, canEdit: Boolean, busy: Boolean })
const emit = defineEmits(['create', 'select', 'resolve'])
const showResolved = ref(false)
const feedback = computed(() => props.records.filter(record => record.kind === 'feedback' && (showResolved.value || !record.data.resolved)))
const readiness = computed(() => props.boot.readiness || {})
const nativeRuntime = computed(() => (props.boot.mode || runtime().mode) === 'nextcloud')
const packageUrl = computed(() => runtime().packageUrl || readiness.value.packageUrl || '')
</script>

<template>
  <section class="page-section review-page">
    <header class="page-heading">
      <div><h1>Feedback</h1><p>Capture a problem or idea, then track the changes together.</p></div>
      <NcButton v-if="canEdit" variant="primary" @click="emit('create', 'feedback')"><template #icon><Icon name="plus" :size="18" /></template>Add feedback</NcButton>
    </header>
    <section class="report-card wide">
      <div class="section-line"><h2>{{ showResolved ? 'All feedback' : 'Open feedback' }}</h2><label class="checkbox-label"><input v-model="showResolved" type="checkbox" />Show resolved</label></div>
      <div v-for="note in feedback" :key="note.id" class="feedback-row" :class="{ resolved: note.data.resolved }">
        <span class="feedback-type" :class="note.data.severity"><Icon :name="note.data.severity === 'idea' ? 'message' : 'alert'" :size="18" /></span>
        <button class="unstyled text-left feedback-content" @click="emit('select', note.id)"><strong>{{ note.name }}</strong><p>{{ note.data.description }}</p><small>{{ note.data.screen || 'General' }} · {{ titleCase(note.data.severity || 'idea') }} · {{ dateLabel(note.createdAt) }}</small></button>
        <NcButton v-if="canEdit" variant="secondary" size="small" :disabled="busy" @click="emit('resolve', note)">{{ note.data.resolved ? 'Reopen' : 'Resolve' }}</NcButton>
      </div>
      <div v-if="!feedback.length" class="small-empty"><Icon name="message" :size="30" /><p>{{ showResolved ? 'No feedback yet. Add the screen, what happened and the change you would like.' : 'No open feedback. Add a note whenever something could be easier.' }}</p></div>
    </section>
    <details class="optional-section">
      <summary>Release information · {{ boot.version || VERSION }}</summary>
      <div class="release-note"><Icon name="shield" :size="22" /><div><strong>{{ nativeRuntime ? 'Installed Nextcloud app' : 'Standalone review' }}</strong><p>{{ nativeRuntime ? 'Running inside Nextcloud with its sessions, permissions and database.' : 'Standalone review using fictional records and a separate backend.' }}</p><p>Calendar and Deck synchronize while Relations is open. Unattended synchronization remains future work.</p></div></div>
      <div class="button-row wrap"><a v-if="packageUrl" class="button subtle" :href="packageUrl" download>{{ nativeRuntime ? 'Download app package' : 'Download unsigned review package' }}</a><a v-if="readiness.sourceUrl" class="button subtle" :href="readiness.sourceUrl" download>Download full source</a></div>
      <div class="reference-links"><a href="https://apps.nextcloud.com/apps/vansor_relations" target="_blank" rel="noopener noreferrer">App Store listing</a><a v-if="readiness.verificationUrl" :href="readiness.verificationUrl" target="_blank" rel="noopener noreferrer">Verification report</a><a href="https://docs.nextcloud.com/server/stable/developer_manual/app_publishing_maintenance/code_signing.html" target="_blank" rel="noopener noreferrer">Nextcloud publishing guide</a><a href="https://nextcloudappstore.readthedocs.io/en/latest/developer.html" target="_blank" rel="noopener noreferrer">App Store developer guide</a></div>
    </details>
  </section>
</template>
