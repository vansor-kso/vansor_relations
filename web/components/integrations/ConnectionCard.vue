<script setup>
import Icon from '../Icon.vue'
defineProps({ title: String, icon: String, description: String, badge: Object })
</script>
<template>
  <section class="connection-card">
    <header class="connection-card__header">
      <div><h3><Icon :name="icon" />{{ title }}</h3><p class="muted">{{ description }}</p></div>
      <span v-if="badge" class="connection-badge" :class="`connection-badge--${badge.tone}`" role="status">{{ badge.label }}</span>
    </header>
    <div class="connection-card__body"><slot /></div>
  </section>
</template>
<style scoped>
.connection-card { min-width: 0; border: 1px solid var(--color-border); border-radius: 12px; background: var(--color-main-background); }
.connection-card__header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 18px 20px; border-bottom: 1px solid var(--color-border); }
.connection-card__header h3 { display: flex; gap: 9px; align-items: center; margin: 0 0 5px; font-size: 17px; }
.connection-card__header p { margin: 0; max-width: 680px; line-height: 1.5; }
.connection-card__body { display: grid; gap: 13px; padding: 18px 20px; }
.connection-badge { flex: 0 0 auto; display: inline-flex; border-radius: 20px; padding: 5px 10px; font-size: 12px; font-weight: 600; background: var(--color-background-dark); }
.connection-badge--success { color: var(--color-success-text, var(--color-main-text)); background: var(--color-success-light, var(--color-background-dark)); }
.connection-badge--warning { color: var(--color-warning-text, var(--color-main-text)); background: var(--color-warning-light, var(--color-background-dark)); }
.connection-card__body :deep(p) { margin: 0; line-height: 1.5; }
.connection-card__body :deep(.connection-fields) { display: grid; gap: 12px; max-width: 620px; }
.connection-card__body :deep(.connection-actions) { display: flex; flex-wrap: wrap; align-items: center; gap: 9px; }
.connection-card__body :deep(.native-app-link) { display: inline-flex; align-items: center; gap: 5px; padding: 8px 0; font-weight: 600; }
.connection-card__body :deep(.connection-create) { border: 1px solid var(--color-border); border-radius: 8px; padding: 14px; display: grid; gap: 12px; background: var(--color-background-hover); }
.connection-card__body :deep(.connection-create h4) { margin: 0; font-size: 15px; }
.connection-card__body :deep(.connection-dirty) { color: var(--color-text-maxcontrast); font-size: 13px; }
.connection-card__body :deep(.connection-help) { margin: 0; }
.connection-card__body :deep(.connection-help summary) { cursor: pointer; font-weight: 600; }
.connection-card__body :deep(.connection-help p) { margin-top: 8px; }
@media (max-width: 600px) { .connection-card__header, .connection-card__body { padding: 14px; } }
</style>
