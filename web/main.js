import { createApp } from 'vue'
import { VERSION } from '../shared/constants.js'
import App from './App.vue'
import './styles.css'

const root = document.querySelector('#vansor-app, #app')
if (root?.dataset.vansorConfig && !window.VANSOR_CONFIG) {
  try {
    const config = JSON.parse(root.dataset.vansorConfig)
    // Review follows the same release constant as bootstrap. Native metadata belongs to Nextcloud.
    if (config.mode === 'review') config.version = VERSION
    window.VANSOR_CONFIG = config
  } catch { /* The API reports setup errors. */ }
}
if (window.VANSOR_CONFIG?.mode !== 'nextcloud') document.body.classList.add('vansor-review-runtime')
createApp(App).mount(root || '#app')
