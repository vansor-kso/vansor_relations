import { FilePickerClosed, getFilePickerBuilder } from '@nextcloud/dialogs'
import { api } from '../api.js'
import { positiveId } from './transport.js'

/** Use Nextcloud's native file picker, then recheck the selected file on the server. */
export async function pickNextcloudFile() {
  const picker = getFilePickerBuilder('Attach a Nextcloud file').setMultiSelect(false).allowDirectories(false)
    .addButton({ label: 'Attach file', variant: 'primary', callback() {} }).build()
  try {
    const nodes = await picker.pickNodes()
    const result = await api(`/integrations/files/${positiveId(nodes[0]?.fileid)}`)
    return result.file
  } catch (error) {
    if (error instanceof FilePickerClosed) return null
    throw error
  }
}

/** Upload into the user's Relations folder by default; existing files are preserved. */
export async function uploadNextcloudFile(file, folderId = null) {
  if (!(file instanceof File)) throw new Error('Choose a file to upload.')
  if (file.size > 25 * 1024 * 1024) throw new Error('Upload files above 25 MiB in Nextcloud Files, then select them here.')
  const body = new FormData()
  body.append('file', file, file.name)
  if (folderId !== null) body.append('folderId', String(positiveId(folderId)))
  const result = await api('/integrations/files/upload', { method: 'POST', body })
  return result.file
}
