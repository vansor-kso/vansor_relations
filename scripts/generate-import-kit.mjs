/** Rebuild downloadable examples and the field contract from the app's live declarations. */
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { IMPORT_KINDS } from '../web/lib/import/records.js'
import { importTemplate, connectedExample } from '../web/lib/import/templates.js'
import { importContract, fieldDictionaryCsv, agentInstructions } from '../web/lib/import/contract.js'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const targets = ['docs/import-templates', 'nextcloud/vansor_relations/docs/import-templates'].map(relative => path.join(root, relative))
const files = new Map()
for (const kind of IMPORT_KINDS) for (const mode of ['starter', 'full']) {
  files.set(`${kind}-${mode}.csv`, importTemplate(kind, mode))
}
files.set('linked-example.csv', connectedExample())
files.set('field-dictionary.csv', fieldDictionaryCsv())
files.set('agent-instructions.md', agentInstructions())
files.set('import-contract.json', JSON.stringify(importContract(), null, 2) + '\n')
for (const target of targets) {
  await mkdir(target, { recursive: true })
  for (const [name, content] of files) await writeFile(path.join(target, name), content)
}
await copyFile(path.join(root, 'docs/AGENT_IMPORT.md'), path.join(root, 'nextcloud/vansor_relations/docs/AGENT_IMPORT.md'))
execFileSync('python3', [path.join(root, 'scripts/package-import-kit.py')], { cwd: root, stdio: 'inherit' })
console.log(`Generated ${IMPORT_KINDS.length * 2} kind templates and 4 guides/examples in both source and native documentation.`)
