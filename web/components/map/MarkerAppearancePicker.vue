<script setup>
import { computed, ref } from 'vue'
import { MARKER_ICONS, MARKER_COLORS, markerAppearance, markerIconSvg, downloadMarkerSvg } from '../../lib/map/icons.js'
import { roleColor } from '../../lib/model.js'
import '../../styles/marker-appearance.css'

const props = defineProps({
  modelValue: { type: Object, default: () => ({}) }, roles: { type: Array, default: () => [] },
  inheritedData: Object, disabled: Boolean, location: Boolean,
})
const emit = defineEmits(['update:modelValue'])
const disclosure = ref(null)
const preview = computed(() => markerAppearance({ data: props.inheritedData || props.modelValue }, props.inheritedData ? { data: props.modelValue } : null, roleColor(props.roles[0])))
const previewStyle = computed(() => ({ background: preview.value.background, color: preview.value.foreground, borderColor: preview.value.border }))
const previewMarkup = computed(() => markerIconSvg(preview.value.iconId) || '<span class="marker-picker-dot"></span>')

/** Reveal the optional picker when parent form validation identifies its fields. */
function reveal() { if (disclosure.value) disclosure.value.open = true }
defineExpose({ reveal })

/** Change appearance without replacing unrelated business fields in the record. */
function choose(key, value) { emit('update:modelValue', { ...props.modelValue, [key]: value }) }

/** Provide the same safe, standalone SVG that is used for coloured map markers. */
function download() {
  const svg = downloadMarkerSvg(preview.value.iconId, preview.value.colorId, preview.value.background)
  if (!svg) return
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
  const link = document.createElement('a'); link.href = url
  link.download = `map-${preview.value.iconId}-${preview.value.colorId || 'automatic'}.svg`; link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
</script>

<template>
  <details ref="disclosure" class="marker-appearance">
    <summary><span class="marker-preview" :style="previewStyle" v-html="previewMarkup"></span><span>Map marker<small>{{ preview.iconLabel }} · {{ preview.colorLabel }}</small></span></summary>
    <div class="marker-appearance-body">
      <p>{{ location ? 'Use the stakeholder’s marker, or choose a symbol and colour just for this location.' : 'Give this stakeholder a recognisable symbol. Locations use this choice unless they have their own marker.' }}</p>
      <fieldset :disabled="disabled">
        <legend>Symbol</legend>
        <div class="marker-icon-options">
          <button type="button" class="marker-icon-option" :class="{ selected: !modelValue.mapIcon }" :aria-pressed="!modelValue.mapIcon" @click="choose('mapIcon', '')"><span class="marker-icon-sample"><span class="marker-picker-dot"></span></span><span>{{ location ? 'Inherit' : 'Automatic' }}</span></button>
          <button v-for="icon in MARKER_ICONS" :key="icon.id" type="button" class="marker-icon-option" :class="{ selected: modelValue.mapIcon === icon.id }" :aria-pressed="modelValue.mapIcon === icon.id" :aria-label="`${icon.label} map icon`" @click="choose('mapIcon', icon.id)"><span class="marker-icon-sample" v-html="markerIconSvg(icon.id)"></span><span>{{ icon.label }}</span></button>
        </div>
      </fieldset>
      <fieldset :disabled="disabled">
        <legend>Colour</legend>
        <div class="marker-color-options">
          <button type="button" class="marker-color-option marker-auto-color" :class="{ selected: !modelValue.mapColor }" :aria-pressed="!modelValue.mapColor" @click="choose('mapColor', '')">{{ location ? 'Inherit colour' : 'Relationship colour' }}</button>
          <button v-for="color in MARKER_COLORS" :key="color.id" type="button" class="marker-color-option" :class="{ selected: modelValue.mapColor === color.id }" :aria-pressed="modelValue.mapColor === color.id" :aria-label="`${color.label} map colour`" @click="choose('mapColor', color.id)"><span :style="{ background: color.background, color: color.foreground, borderColor: color.border }"><svg v-if="modelValue.mapColor === color.id" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg></span>{{ color.label }}</button>
        </div>
      </fieldset>
      <div class="marker-appearance-footer"><span>Symbols and colours are labels you choose; they do not change relationships or priority.</span><button v-if="preview.iconId" type="button" class="text-button" @click="download">Download SVG</button></div>
    </div>
  </details>
</template>
