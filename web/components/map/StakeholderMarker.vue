<script setup>
import { computed } from 'vue'
import { initial, roleColor } from '../../lib/model.js'
import { markerAppearance, markerIconSvg } from '../../lib/map/icons.js'

const props = defineProps({ record: { type: Object, default: () => ({}) }, site: Object, size: { type: Number, default: 34 } })
const appearance = computed(() => markerAppearance(props.record, props.site, roleColor(props.record.roles?.[0])))
const symbol = computed(() => markerIconSvg(appearance.value.iconId))
const label = computed(() => appearance.value.custom ? `${appearance.value.iconLabel}, ${appearance.value.colorLabel}` : '')
const style = computed(() => {
  const marker = appearance.value
  const size = Number.isFinite(props.size) ? Math.min(96, Math.max(24, props.size)) : 34
  return {
    '--stakeholder-marker-size': `${size}px`,
    '--stakeholder-marker-background': marker.custom ? marker.background : `color-mix(in srgb, ${marker.background} 18%, var(--paper))`,
    '--stakeholder-marker-ink': marker.custom ? marker.foreground : 'var(--ink)',
    '--stakeholder-marker-border': marker.custom ? marker.border : 'var(--line)',
  }
})
</script>

<template>
  <span class="stakeholder-marker" :style="style" :title="label || undefined" :role="label ? 'img' : undefined" :aria-label="label || undefined" :aria-hidden="!label ? 'true' : undefined">
    <span v-if="symbol" class="stakeholder-marker-symbol" v-html="symbol" />
    <span v-else class="stakeholder-marker-initials">{{ initial(record.name || '') }}</span>
  </span>
</template>

<style scoped>
.stakeholder-marker { box-sizing: border-box; display: inline-flex; flex: 0 0 var(--stakeholder-marker-size); width: var(--stakeholder-marker-size); min-width: var(--stakeholder-marker-size); max-width: var(--stakeholder-marker-size); height: var(--stakeholder-marker-size); min-height: var(--stakeholder-marker-size); max-height: var(--stakeholder-marker-size); align-items: center; justify-content: center; border: 1px solid var(--stakeholder-marker-border); border-radius: 50%; background: var(--stakeholder-marker-background); color: var(--stakeholder-marker-ink); line-height: 1; overflow: hidden; }
.stakeholder-marker-symbol { display: flex; align-items: center; justify-content: center; width: 68%; height: 68%; }
.stakeholder-marker-symbol :deep(svg) { display: block; width: 100%; min-width: 0; max-width: 100%; height: 100%; min-height: 0; max-height: 100%; color: inherit; }
.stakeholder-marker-initials { font-size: calc(var(--stakeholder-marker-size) * .35); font-weight: 600; }
</style>
