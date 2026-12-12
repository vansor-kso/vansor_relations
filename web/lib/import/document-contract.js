import { KINDS } from '../../../shared/constants.js'
import { DOCUMENT_CHECKLIST_LIMIT, DOCUMENT_FILE_LIMIT, DOCUMENT_CATEGORIES, DOCUMENT_WORKFLOW_STATES } from '../../../shared/document-workspaces.js'

/** Portable requirements contain no Files root, folder binding or permission grant. */
export const documentChecklistContract = {
  type: 'array', maxItems: DOCUMENT_CHECKLIST_LIMIT, kinds: KINDS,
  item: {
    additionalProperties: false,
    required: ['id', 'label'],
    properties: {
      id: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,80}$', uniqueWithin: 'documentChecklist', help: 'Keep stable when editing or reordering a requirement.' },
      label: { type: 'string', minLength: 1, maxLength: 180 },
      category: { type: 'string', enum: Object.keys(DOCUMENT_CATEGORIES), default: 'proposal' },
      required: { type: 'boolean', default: true },
      workflowState: { type: 'string', enum: Object.keys(DOCUMENT_WORKFLOW_STATES), default: 'untouched', help: 'Explicit preparation progress: untouched (white), underway (yellow), done (green), blocked (red). Preserved on import. Does not establish Files presence, review, approval or submission.' },
      expectedFileName: { type: 'string', maxLength: 240, default: '', help: 'An exact, case-insensitive basename in the selected category. No paths or wildcards. Blank without linked IDs remains unlinked.' },
      notes: { type: 'string', maxLength: 4000, default: '' },
      fileIds: { type: 'array', maxItems: DOCUMENT_FILE_LIMIT, uniqueItems: true, items: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER }, default: [], transfer: 'Always cleared on import. File IDs identify nodes on one Nextcloud server only.' },
      reviewedFiles: { type: 'array', maxItems: DOCUMENT_FILE_LIMIT, default: [], transfer: 'Always cleared on import. A new review requires current file access and current etags.',
        items: { type: 'object', additionalProperties: false, required: ['id', 'etag'], properties: { id: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER }, etag: { type: 'string', minLength: 1, maxLength: 200 } } } },
    },
  },
  rules: [
    'Requirements are supported on every canonical record kind. They do not create a folder, a file, or a Calendar/Deck task when imported.',
    'workflowState tracks declared preparation progress independently from file evidence. Missing legacy values become untouched; done never creates a review and missing files never set blocked. Changing only workflowState preserves existing review proofs.',
    'Presence is computed from a current permission-checked Files listing in the selected category, never from a completed flag supplied in the spreadsheet.',
    'Explicit fileIds take precedence over expectedFileName. Every linked file must exist in the category. Import clears explicit IDs and review evidence.',
    'A file is reviewed only while its current etag matches the saved review. Replacing, editing, moving out of the category or deleting it changes readiness.',
    'Changing requirement instructions, category, required flag, expected filename or selected file IDs clears prior reviews, including direct API edits. New records and requirements start unreviewed.',
    'No required checklist means readiness is unassessed. An inaccessible or incomplete listing means unknown, not complete.',
    'A checklist is a preparation aid. It does not submit a proposal or certify compliance with a funding call.',
    'Root and record-folder bindings are instance/workspace app configuration, not part of a business JSON export. Preserve them with a Nextcloud/server backup; reconnect after a transfer.',
    'Agent API writes use the existing authenticated Nextcloud session and CSRF protection. Templates and manifests grant no access, and no autonomous submission or review is performed.',
  ],
}
