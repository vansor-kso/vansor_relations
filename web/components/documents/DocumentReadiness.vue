<script setup>
import { computed } from 'vue'
import Icon from '../Icon.vue'
import { documentReadiness } from '../../lib/documents/model.js'
import '../../styles/document-workspaces.css'

const props = defineProps({ progress: Object, status: { type: String, default: '' }, compact: Boolean })
const state = computed(() => documentReadiness(props.progress, props.status))
const countsKnown = computed(() => props.status !== 'checking' && props.progress?.known && props.progress.requiredTotal > 0)
</script>

<template>
  <div class="document-readiness" :class="[state.state, { compact }]" aria-label="Document preparation">
    <div class="document-readiness-title"><Icon :name="state.state === 'ready' ? 'check' : state.state === 'unknown' ? 'clock' : 'document'" :size="16" /><strong>{{ state.title }}</strong></div>
    <div v-if="countsKnown" class="document-readiness-counts"><span>{{ progress.presentRequired }}/{{ progress.requiredTotal }} present</span><span>{{ progress.reviewedRequired }}/{{ progress.requiredTotal }} reviewed</span></div>
    <div v-if="countsKnown && !compact" class="document-progress" :aria-label="`${progress.percentReviewed}% of required documents reviewed; ${progress.percentPresent}% present`" role="img"><span class="document-progress-present" :style="{ width: `${progress.percentPresent}%` }" /><span class="document-progress-reviewed" :style="{ width: `${progress.percentReviewed}%` }" /></div>
    <p v-if="!compact" class="document-hint">{{ state.detail }}</p>
  </div>
</template>
