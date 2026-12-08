<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import { appUpdateUrls, checkAppUpdate } from '../../lib/app-updates.js'
import { runtime } from '../../lib/api.js'
import { VERSION } from '../../../shared/constants.js'

const props = defineProps({ boot: { type: Object, required: true } })
const result = ref(null)
const error = ref('')
const checking = ref(false)
const native = computed(() => (props.boot.mode || runtime().mode) === 'nextcloud')
const isAdmin = computed(() => props.boot.user?.isAdmin === true)
const version = computed(() => props.boot.version || VERSION)
const urls = computed(() => { try { return appUpdateUrls() } catch { return null } })
const needsReload = computed(() => result.value && result.value.installedVersion !== version.value)
let controller; let active = true

/** Check availability without installing or changing any application. */
async function check() {
  if (!native.value || !isAdmin.value) return
  controller?.abort()
  const request = new AbortController(); controller = request
  checking.value = true
  error.value = ''
  result.value = null
  try {
    const checked = await checkAppUpdate({ isAdmin: isAdmin.value, signal: request.signal })
    request.signal.throwIfAborted()
    if (active && controller === request) result.value = checked
  } catch (failure) {
    if (active && controller === request && failure.name !== 'AbortError') error.value = failure.message
  } finally { if (active && controller === request) checking.value = false }
}

/** An identity or privilege change invalidates a previous administrator's check. */
function clearCheck() {
  controller?.abort(); controller = null
  result.value = null; error.value = ''; checking.value = false
}
watch(() => [props.boot.user?.id, isAdmin.value, native.value], clearCheck)

/** A deliberate reload picks up a version installed in another browser tab. */
function reload() { window.location.reload() }
onBeforeUnmount(() => { active = false; clearCheck() })
</script>

<template>
  <section class="settings-card app-update-settings" aria-labelledby="relations-updates-heading">
    <div class="section-line">
      <div><h2 id="relations-updates-heading">App updates</h2><p class="muted">Keep Relations up to date from Nextcloud.</p></div>
      <span class="version-label">{{ native ? 'Installed' : 'Review' }} {{ version }}</span>
    </div>
    <template v-if="native">
      <p v-if="!isAdmin" class="info-card">A Nextcloud administrator installs app updates. Your workspace role does not change server administration access.</p>
      <template v-else>
        <p>Check which version your server offers, then open the update screen for Relations. Nextcloud handles installation and any password confirmation.</p>
        <div class="button-row wrap update-actions">
          <NcButton variant="primary" :disabled="checking || !urls" @click="check"><template #icon><Icon name="refresh" :size="18" /></template>{{ checking ? 'Checking Nextcloud…' : 'Check for updates' }}</NcButton>
          <NcButton v-if="urls" :href="urls.manage" target="_blank" rel="noopener noreferrer" :variant="result?.availableVersion ? 'primary' : 'secondary'">
            {{ result?.availableVersion ? `Install ${result.availableVersion} in Nextcloud` : 'Open app update screen' }}
          </NcButton>
        </div>
        <p v-if="error" class="message error" role="alert">{{ error }}</p>
        <div v-if="result" class="update-result" role="status">
          <Icon :name="result.availableVersion ? 'download' : 'check'" :size="20" />
          <div>
            <strong>{{ result.availableVersion ? `Version ${result.availableVersion} is available.` : 'Nextcloud currently offers no newer version.' }}</strong>
            <p class="muted">Installed on the server: {{ result.installedVersion }} · Checked {{ new Date(result.checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }}</p>
          </div>
        </div>
        <p v-if="result && !result.availableVersion" class="field-hint">New releases can take time to appear in your server’s app catalogue. Check again later if a release has just been published.</p>
        <div v-if="needsReload" class="info-card"><p>Your server has a different version from this open page. Save any pending changes, then reload Relations.</p><NcButton variant="secondary" @click="reload">Reload Relations</NcButton></div>
      </template>
    </template>
    <p v-else class="info-card">App updates are available in the installed Nextcloud app. This separate review does not install or update a server.</p>
    <div class="update-links">
      <a href="https://github.com/vansor-kso/vansor_relations/releases" target="_blank" rel="noopener noreferrer">Release notes <Icon name="arrow" :size="15" /></a>
      <a href="https://apps.nextcloud.com/apps/vansor_relations" target="_blank" rel="noopener noreferrer">App Store <Icon name="arrow" :size="15" /></a>
      <a href="https://github.com/vansor-kso/vansor_relations/blob/main/docs/SETTINGS.md" target="_blank" rel="noopener noreferrer">Setup and troubleshooting <Icon name="arrow" :size="15" /></a>
    </div>
  </section>
</template>

<style scoped>
.app-update-settings > p { line-height: 1.6; margin-top: 16px; max-width: 760px; }
.update-actions { margin: 20px 0; }
.update-result { display: flex; align-items: flex-start; gap: 12px; padding: 16px; border: 1px solid var(--line); border-radius: var(--border-radius-large); background: var(--canvas); }
.update-result > svg { flex-shrink: 0; margin-top: 3px; color: var(--teal); }
.update-result p { margin-top: 4px; }
.update-links { display: flex; flex-wrap: wrap; gap: 12px 24px; padding-top: 20px; margin-top: 20px; border-top: 1px solid var(--line); }
.update-links a { display: inline-flex; align-items: center; gap: 5px; }
.app-update-settings .info-card button { margin-top: 12px; }
</style>
