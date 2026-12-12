<script setup>
import { computed } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
const props = defineProps({ page: { type: Number, required: true }, total: { type: Number, required: true }, size: { type: Number, required: true }, label: String })
const emit = defineEmits(['update:page'])
const pages = computed(() => Math.max(1, Math.ceil(props.total / props.size)))
</script>
<template>
  <nav v-if="total > size" class="overview-pager" :aria-label="`${label || 'Records'} pagination`">
    <span aria-live="polite">{{ (page - 1) * size + 1 }}–{{ Math.min(page * size, total) }} of {{ total }}</span>
    <div><NcButton variant="tertiary" size="small" :disabled="page <= 1" @click="emit('update:page', page - 1)">Previous</NcButton><NcButton variant="tertiary" size="small" :disabled="page >= pages" @click="emit('update:page', page + 1)">Next</NcButton></div>
  </nav>
</template>
<style scoped>
.overview-pager { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; padding: 8px 0; color: var(--color-text-maxcontrast); font-size: 13px; }
.overview-pager > div { display: flex; gap: 4px; }
</style>
