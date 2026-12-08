<script setup>
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import StakeholderMarker from '../map/StakeholderMarker.vue'
import { dateLabel, safeUrl, titleCase } from '../../lib/model.js'

defineProps({ node: Object, edge: Object, canEdit: Boolean, side: { type: String, default: 'right' } })
const emit = defineEmits(['select', 'focus', 'connect', 'close', 'keep', 'leave'])
</script>

<template>
  <aside class="mindmap-preview" :class="{ 'on-left': side === 'left' }" aria-label="Mindmap preview" @mouseenter="emit('keep')" @pointerdown="emit('keep')" @mouseleave="emit('leave')" @focusin="emit('keep')" @focusout="emit('leave')">
    <header><span>{{ node ? node.type : 'Connection' }}</span><NcButton size="small" variant="tertiary" aria-label="Close mindmap preview" @click="emit('close')"><template #icon><Icon name="close" :size="16" /></template></NcButton></header>
    <template v-if="node">
      <div class="mindmap-preview-identity"><StakeholderMarker :record="node.record" :size="38" /><h3>{{ node.name }}</h3></div>
      <p v-if="node.jobTitle || node.organization" class="muted">{{ [node.jobTitle, node.organization].filter(Boolean).join(' · ') }}</p>
      <p v-if="node.doNotContact" class="mindmap-contact-preference"><Icon name="shield" :size="16" />Do not contact</p>
      <div v-if="node.roles.length" class="tag-list"><span v-for="role in node.roles" :key="role">{{ role }}</span></div>
      <dl class="mindmap-preview-facts">
        <div><dt>Status</dt><dd>{{ titleCase(node.status) }}</dd></div>
        <div><dt>Importance</dt><dd>{{ titleCase(node.priority) }}</dd></div>
        <div><dt>Connections</dt><dd>{{ node.connectionCount }}</dd></div>
        <div v-if="node.owner"><dt>Owner</dt><dd>{{ node.owner }}</dd></div>
        <div v-if="node.industry"><dt>Focus</dt><dd>{{ node.industry }}</dd></div>
      </dl>
      <p v-if="node.email" class="mindmap-contact"><Icon name="mail" :size="16" /><span v-if="node.doNotContact">{{ node.email }}</span><a v-else :href="`mailto:${encodeURIComponent(node.email)}`">{{ node.email }}</a></p>
      <p v-if="node.phone" class="mindmap-contact"><Icon name="phone" :size="16" /><span v-if="node.doNotContact">{{ node.phone }}</span><a v-else :href="`tel:${encodeURIComponent(node.phone)}`">{{ node.phone }}</a></p>
      <a v-if="safeUrl(node.website)" :href="safeUrl(node.website)" target="_blank" rel="noopener noreferrer" class="mindmap-site-link">Website / professional profile</a>
      <div v-if="node.nextDeadline" class="mindmap-next-date"><strong>Next date · {{ dateLabel(node.nextDeadline.date) }}</strong><span>{{ node.nextDeadline.label }}</span><small v-if="node.nextDeadline.certainty && node.nextDeadline.certainty !== 'confirmed'">{{ titleCase(node.nextDeadline.certainty) }} date</small></div>
      <p v-if="node.overdueCount" class="mindmap-overdue">{{ node.overdueCount }} overdue {{ node.overdueCount === 1 ? 'date' : 'dates' }}</p>
      <p v-if="node.description" class="mindmap-preview-notes">{{ node.description }}</p>
      <div class="button-row wrap"><NcButton size="small" variant="primary" @click="emit('select', node.id)">Open details</NcButton><NcButton size="small" variant="secondary" @click="emit('focus', node.id)">Focus network</NcButton><NcButton v-if="canEdit" size="small" variant="tertiary" @click="emit('connect', node.id)">Add connection</NcButton></div>
    </template>
    <template v-else-if="edge">
      <h3>{{ edge.label }}</h3>
      <p class="mindmap-edge-direction"><strong>{{ edge.sourceName }}</strong><span>{{ edge.label }}</span><strong>{{ edge.targetName }}</strong></p>
      <dl class="mindmap-preview-facts"><div v-if="edge.strength"><dt>Strength</dt><dd>{{ titleCase(edge.strength) }}</dd></div><div v-if="edge.influence"><dt>Influence</dt><dd>{{ titleCase(edge.influence) }}</dd></div><div v-if="edge.since"><dt>Since</dt><dd>{{ dateLabel(edge.since) }}</dd></div><div v-if="edge.until"><dt>Until</dt><dd>{{ dateLabel(edge.until) }}</dd></div></dl>
      <p v-if="edge.notes" class="mindmap-preview-notes">{{ edge.notes }}</p>
      <a v-if="safeUrl(edge.evidenceUrl)" :href="safeUrl(edge.evidenceUrl)" target="_blank" rel="noopener noreferrer">Open evidence / source</a>
      <NcButton size="small" variant="primary" @click="emit('select', edge.recordId)">{{ edge.derived ? 'Open person' : 'Open connection' }}</NcButton>
    </template>
  </aside>
</template>
