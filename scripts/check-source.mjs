/** Check release inputs for missing metadata, inconsistent versions and secret files. */
import { access, readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const failures = []
const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
const nativeRoot = path.join(root, 'nextcloud/vansor_relations')
const info = await readFile(path.join(nativeRoot, 'appinfo/info.xml'), 'utf8')
const required = [
  'appinfo/info.xml', 'appinfo/routes.php', 'lib/AppInfo/Application.php',
  'templates/main.php', 'COPYING', 'resources/sample-records.json', 'resources/detail-schema.json',
]
for (const relative of required) {
  try {
    if (!(await stat(path.join(nativeRoot, relative))).size) failures.push(`Empty native input: ${relative}`)
  } catch {
    failures.push(`Missing native input: ${relative}`)
  }
}
if (!info.includes('<id>vansor_relations</id>')) failures.push('Native app ID is inconsistent')
if (!info.includes(`<version>${packageJson.version}</version>`)) failures.push('Native/frontend version mismatch')
const application = await readFile(path.join(nativeRoot, 'lib/AppInfo/Application.php'), 'utf8')
const constants = await readFile(path.join(root, 'shared/constants.js'), 'utf8')
if (!application.includes(`public const VERSION = '${packageJson.version}';`)) failures.push('Native runtime version mismatch')
if (!constants.includes(`export const VERSION = '${packageJson.version}';`)) failures.push('Shared interface version mismatch')
if (!info.includes('<licence>AGPL-3.0-or-later</licence>')) failures.push('Native license is not explicit SPDX')
const hostingPath = path.join(root, '.openai/hosting.json')
const hasHosting = await access(hostingPath).then(() => true, error => {
  if (error.code === 'ENOENT') return false
  throw error
})
if (hasHosting) {
  const hosting = JSON.parse(await readFile(hostingPath, 'utf8'))
  if (!hosting.project_id) failures.push('Sites project identity is missing')
  if (hosting.d1 !== 'DB') failures.push('Durable review DB binding must be declared as DB')
}

/** Inspect only release-owned source, avoiding dependencies and local runtime fixtures. */
async function inspect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name)
    if (entry.isSymbolicLink()) {
      failures.push(`Unexpected source symlink: ${path.relative(root, full)}`)
    } else if (entry.isDirectory()) {
      await inspect(full)
    } else if (entry.isFile()) {
      if (/\.(?:key|pem)$/i.test(entry.name) || entry.name === '.env' || entry.name === 'config.php') {
        failures.push(`Sensitive or unexpected release filename: ${path.relative(root, full)}`)
      }
      const contents = await readFile(full)
      if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(contents.toString('utf8'))) {
        failures.push(`Private key material detected in ${path.relative(root, full)}`)
      }
    }
  }
}
await inspect(nativeRoot)
await inspect(path.join(root, 'web'))
if (failures.length) {
  console.error(failures.join('\n'))
  process.exitCode = 1
} else {
  console.log('Release inputs, matching versions and secret-file checks passed.')
  if (hasHosting) console.log('Optional Sites review identity and durable binding passed.')
  console.log('PHP schema, functional tests and signed archive verification are separate gates.')
}
