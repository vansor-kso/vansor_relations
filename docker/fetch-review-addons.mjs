import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'

const manifestPath = fileURLToPath(new URL('./review-addons.json', import.meta.url))

/** Verify the fixed official archive before any extraction or runtime installation. */
export function verifyArchive(bytes, addon) {
  const actual = createHash('sha256').update(bytes).digest('hex')
  if (actual !== addon.sha256) throw new Error(`${addon.id} ${addon.version}: archive SHA-256 did not match the pinned official release.`)
  return actual
}

/** Download signed review-only companions; a supplied cache supports offline checks. */
export async function prepareAddons(output, archiveDirectory = '', selectedManifest = manifestPath) {
  const manifest = JSON.parse(await readFile(selectedManifest, 'utf8'))
  await mkdir(output, { recursive: true })
  if ((await readdir(output)).length) throw new Error('Choose an empty addon staging directory.')
  const temporary = await mkdtemp(path.join(tmpdir(), 'vansor-review-addons-'))
  try {
    for (const addon of manifest) {
      let bytes
      if (archiveDirectory) bytes = await readFile(path.join(archiveDirectory, addon.filename))
      else {
        const response = await fetch(addon.url, { signal: AbortSignal.timeout(180000) })
        if (!response.ok) throw new Error(`${addon.id}: official archive download failed (${response.status}).`)
        bytes = Buffer.from(await response.arrayBuffer())
      }
      verifyArchive(bytes, addon)
      const archive = path.join(temporary, addon.filename)
      await writeFile(archive, bytes)
      const entries = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }).trim().split('\n')
      if (entries.some(entry => !entry.startsWith(`${addon.id}/`) || entry.split('/').includes('..'))) throw new Error(`${addon.id}: archive contains an unexpected path.`)
      execFileSync('tar', ['-xzf', archive, '--no-same-owner', '-C', output])
      const info = await readFile(path.join(output, addon.id, 'appinfo/info.xml'), 'utf8')
      if (info.match(/<id>([^<]+)<\/id>/)?.[1].trim() !== addon.id || info.match(/<version>([^<]+)<\/version>/)?.[1].trim() !== addon.version) throw new Error(`${addon.id}: extracted application metadata did not match the pin.`)
      const signature = JSON.parse(await readFile(path.join(output, addon.id, 'appinfo/signature.json'), 'utf8'))
      if (!signature.certificate || !signature.signature || !Object.keys(signature.hashes || {}).length) throw new Error(`${addon.id}: the official file-integrity signature is missing.`)
      console.log(`Verified ${addon.id} ${addon.version} archive SHA-256 and retained its signed application files.`)
    }
    await writeFile(path.join(output, 'review-addons-provenance.json'), JSON.stringify(manifest, null, 2) + '\n')
  } finally { await rm(temporary, { recursive: true, force: true }) }
}

/** Command-line build entry point; no account or Nextcloud service is accessed. */
async function main() {
  const arguments_ = process.argv.slice(2)
  const option = name => { const index = arguments_.indexOf(name); return index < 0 ? '' : arguments_[index + 1] || '' }
  const output = option('--output')
  if (!output) throw new Error('Pass --output with an empty addon staging directory.')
  await prepareAddons(path.resolve(output), option('--archive-directory'), option('--manifest') || manifestPath)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1 })
}
