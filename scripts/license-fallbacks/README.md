# Reviewed upstream license snapshots

These files fill omissions in the **exact npm releases** listed in `manifest.json`.
They were retrieved from the corresponding official GitHub release tags on
2026-12-07. The manifest records each package version, declared license,
upstream file URL and SHA-256 digest.

`scripts/native-notices.mjs` uses a snapshot only when the bundled package has no
full license file, its name and version match exactly, its declared license
matches the reviewed license, and the snapshot digest is unchanged. Upgrades to
an affected package fail the build until the new release is reviewed.

The Nextcloud Event Bus snapshot is **GPL-3.0**, while Nextcloud Vue is
**AGPL-3.0**. They are separate license texts and are never substituted for each
other. The packages declare the respective `-or-later` SPDX variants; those
declarations and upstream authorship are retained in the generated notices.

To update a snapshot, fetch the license from the package's official release tag,
verify it against that release's package metadata, preserve the complete file,
and update the manifest. Do not fetch mutable license content during a release
build. A successful native build writes all dependency notices under the app's
`resources/licenses/` directory and binds them to the compiled JS/CSS hashes.
