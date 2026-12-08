import { createApp } from 'vue'
import App from './App.vue'
import './styles.css'

const root = document.querySelector('#vansor-app, #app')
if (root?.dataset.vansorConfig && !window.VANSOR_CONFIG) {
  try { window.VANSOR_CONFIG = JSON.parse(root.dataset.vansorConfig) } catch { /* The API reports setup errors. */ }
}
if (window.VANSOR_CONFIG?.mode !== 'nextcloud') document.body.classList.add('vansor-review-runtime')
createApp(App).mount(root || '#app')
