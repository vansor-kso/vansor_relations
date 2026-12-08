<script setup>
import NcButton from '@nextcloud/vue/components/NcButton'
import { runtime } from '../lib/api.js'
const config = runtime()
</script>
<template>
  <details class="settings-disclosure"><summary><span>Agent access & guide</span><small>Keep records, work and funding preparation up to date</small></summary>
    <section class="settings-card"><h3>Give an agent the complete workflow</h3><p>The skill contains a short starting guide and detailed playbooks for stakeholders, technologies, funding research, proposal writing, budgets, risk, project work and document checks. Agents load the instructions needed for each task. Humans send all email and make the final funding submission.</p>
      <div v-if="config.mode === 'nextcloud'" class="button-row wrap"><NcButton :href="`${config.apiBase}/agents/skill`" variant="primary">Download agent skill ZIP</NcButton><NcButton :href="`${config.apiBase}/agents/guide`" variant="secondary">Download AGENTS.md</NcButton><NcButton :href="`${config.apiBase}/agents/resources`" target="_blank" rel="noopener noreferrer" variant="tertiary">Skill file index</NcButton><NcButton :href="`${config.apiBase}/agents/capabilities`" target="_blank" rel="noopener noreferrer" variant="tertiary">API capabilities</NcButton></div>
      <p v-else class="muted">Open Relations inside Nextcloud to download this installation's complete skill, starting guide and API capabilities.</p>
      <p class="page-footnote">Agents need authorised Nextcloud access and the appropriate workspace and Files permissions. Downloading a skill does not connect an agent or start scheduled work. Keep credentials in the agent's secure configuration; use the skill's deployment instructions to configure a separate runner.</p>
    </section>
  </details>
</template>
