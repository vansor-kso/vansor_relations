import { documentPathPreview } from './model.js'

/** Use the resolved section folder when it exists; preserve legacy relative destinations in previews. */
export function documentFolderDestination(section) {
  if (!section?.root) return ''
  return section.destination?.path || documentPathPreview(section.root, section.subpath || '', '').replace(/\/$/, '') || '/'
}

/** Connection, write access and an already-created folder are separate facts. */
export function documentFolderStatus(section) {
  if (!section?.configured) return { state: 'empty', label: 'Not connected', detail: 'Choose a destination for new record folders.' }
  if (section.status === 'unavailable' || !section.root) return { state: 'error', label: 'Unavailable to you', detail: 'Check the folder in Files or choose another destination. Existing record folders are kept.' }
  if (!section.canWrite) return { state: 'warning', label: 'Read only for you', detail: 'You can view this connection, but cannot add documents with your current workspace or Files permissions.' }
  if (!section.destinationExists) return { state: 'pending', label: 'Connected · folder pending', detail: 'The configured subfolders will be created with the first upload or saved record information.' }
  return { state: 'ready', label: 'Ready to add documents', detail: 'Nextcloud confirms that you can read this folder and create files in it.' }
}

/** Never report a setup as finished from its write response alone. */
export function verifyDocumentFolderSetup(confirmation, current) {
  const prepared = confirmation?.setup?.prepared
  if (!Array.isArray(prepared) || !prepared.length || !Number.isInteger(confirmation.revision)
    || !Number.isInteger(current?.revision) || current.revision < confirmation.revision) {
    throw new Error('The saved folder connections could not be verified. Check access before continuing.')
  }
  for (const item of prepared) {
    const section = current.sections?.find(candidate => candidate.key === item.key)
    if (!['created', 'reused'].includes(item.action) || !Number.isSafeInteger(item.folder?.id) || item.folder.id < 1
      || !section?.configured || section.status !== 'ready' || !section.canWrite || !section.destinationExists
      || section.folderId !== item.folder.id || section.subpath !== '' || section.destination?.id !== item.folder.id) {
      throw new Error('Folder setup was saved, but a destination changed or could not be accessed during the final check. Review the current connections before retrying.')
    }
  }
  return { created: prepared.filter(item => item.action === 'created').length,
    reused: prepared.filter(item => item.action === 'reused').length, kept: confirmation.setup.kept?.length || 0 }
}

/** A single explicit POST is followed by a fresh GET; switching workspace abandons only the local result. */
export async function connectDocumentFolders(plan, { prepare, readSettings, isCurrent = () => true }) {
  if (!plan?.canPrepare || !Number.isInteger(plan.revision) || plan.revision < 0
    || !Number.isSafeInteger(plan.parent?.id) || plan.parent.id < 1) {
    throw new Error('Choose a parent folder and check the destination preview first.')
  }
  const confirmation = await prepare({ revision: plan.revision, folderId: plan.parent.id })
  if (!isCurrent()) return null
  let settings
  try { settings = await readSettings() }
  catch { throw new Error('The setup request finished, but its saved folders could not be checked. Refresh the connections before retrying.') }
  if (!isCurrent()) return null
  try { return { settings, ...verifyDocumentFolderSetup(confirmation, settings) } }
  catch (error) { error.settings = settings; throw error }
}
