<script setup>
defineProps({ id: String, name: String, order: Number })
</script>
<template>
  <section class="full-record-section" :data-record-section="id" tabindex="-1" :aria-labelledby="`full-record-heading-${id}`">
    <header :id="`full-record-heading-${id}`"><slot name="icon" /><h3>{{ name }}</h3></header>
    <slot />
  </section>
</template>
<style scoped>
.full-record-section { min-width: 0; border: 1px solid var(--color-border); border-radius: var(--border-radius-large, 12px); padding: 18px 22px; background: var(--color-main-background); }
.full-record-section > header { display: flex; align-items: center; gap: 10px; padding-bottom: 10px; border-bottom: 1px solid var(--color-border); }
.full-record-section h3 { margin: 0; font-size: 18px; }
.full-record-section:focus-visible { outline: 2px solid var(--color-primary-element); outline-offset: 3px; }
@media (max-width: 600px) { .full-record-section { padding: 12px; } }
</style>
