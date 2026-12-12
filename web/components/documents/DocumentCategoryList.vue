<script setup>
import { documentSize, documentUrl } from '../../lib/documents/model.js'
import Icon from '../Icon.vue'
defineProps({ categories: { type: Array, default: () => [] } })
</script>

<template>
  <div class="document-category-list">
    <details v-for="category in categories" :key="category.key" class="document-category">
      <summary><Icon name="folder" :size="18" /><span>{{ category.label }}</span><small>{{ category.available === false ? 'Unavailable' : `${category.files?.length || 0}${category.truncated ? '+' : ''} files` }}</small></summary>
      <div class="document-category-body">
        <a v-if="category.available !== false && documentUrl(category.folder?.url)" :href="documentUrl(category.folder.url)" target="_blank" rel="noopener noreferrer" class="document-open-folder">Open folder in Files <Icon name="arrow" :size="14" /></a>
        <p v-if="category.available === false" class="document-hint">You cannot currently access this folder. Ask its owner to check the Files permissions.</p>
        <p v-else-if="!category.files?.length" class="document-hint">No files in this folder yet.</p>
        <ul v-if="category.available !== false && category.files?.length" class="document-file-list">
          <li v-for="file in category.files" :key="file.id"><Icon name="document" :size="17" /><div><a v-if="documentUrl(file.url)" :href="documentUrl(file.url)" target="_blank" rel="noopener noreferrer">{{ file.name }}</a><span v-else>{{ file.name }}</span><small>{{ documentSize(file.size) }}</small></div></li>
        </ul>
        <p v-if="category.truncated" class="document-hint">This folder is too large to check completely here. Open Files to see everything. Progress is shown as not checked.</p>
      </div>
    </details>
  </div>
</template>
