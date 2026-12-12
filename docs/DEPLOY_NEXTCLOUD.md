# Publish VANSOR Workspace from GitHub

Choose **[Actions → Deploy stable release to Nextcloud](https://github.com/vansor-kso/vansor_relations/actions/workflows/deploy-nextcloud.yml) → Run workflow** on **main**. This is the only dispatch. The workflow reads the committed version, creates the tag, signs the app and publishes the verified package to the Nextcloud App Store.

## Set up once

Open **Settings → Environments → release**. Allow deployments from reviewed
`main` commits and keep the existing protection rules. Add these environment
secrets through GitHub's secret editor.

| Secret | Value |
| --- | --- |
| `APP_PRIVATE_KEY` | Existing private signing key for `vansor_relations`, including PEM delimiters and line breaks |
| `APP_PUBLIC_CRT` | Matching certificate issued by Nextcloud for this app |
| `APPSTORE_TOKEN` | Token from the registered publisher's [App Store account](https://apps.nextcloud.com/account/token) |

Keep these values out of the repository, terminal logs, issues and chats.
GitHub Actions must be allowed to create a new version tag and a GitHub
release. Only the release job requests `contents: write`. If the environment
requires reviewers, GitHub will ask them to approve each protected job.
The preparation job checks for missing secret names before running the matrix.

## Release a new version

Merge the reviewed stable version into `main` first. Check the package,
lockfile, native app metadata, runtime constants and import resources together.
A new stable version must exceed the published version. Use the workflow above
once, without entering a tag, checksum, download URL or file count.

1. GitHub checks the repository, branch and version, then runs the full native
   verification workflow on the dispatched commit. A failed check stops release.
2. The release job recovers the compiled assets from this run's PHP 8.4 SQLite
   package. It checks all remaining files against the checkout and reproduces
   the exact archive before signing. It also captures and verifies the previous
   stable package for the upgrade test.
3. The workflow confirms that `main` still points to the tested commit, creates
   or verifies its exact version tag, signs and validates the package. Only
   `appinfo/signature.json` may be added to the tested runtime.
4. It compares all six remote assets byte for byte, publishes GitHub's release,
   checks an anonymous download and submits the signed archive URL to the Store.
5. Two disposable Nextcloud instances independently verify fresh installation
   and upgrade from the captured prior version, including a restore rehearsal.
   Allow up to four hours for catalogue propagation.

This action makes an update available to compatible Nextcloud installations.
Administrators install it through the normal Apps page. No production instance
is contacted. The separate [GitLab AIO deployment guide](FULL_UPDATE.md)
covers the optional server backup and update.

## Recovery

- **Missing secrets or failed tests** — Correct configuration, then rerun failed
  jobs. If the code changed, dispatch the reviewed new commit instead.
- **Existing tag** — A tag is reused only at the tested commit. A conflicting
  tag stops the workflow. Never move an existing published tag.
- **Failed publication** — Check the GitHub assets and the public Store listing
  before retrying an uncertain submission. Use **Re-run failed jobs** on the
  same run. A complete matching draft or public release is reverified without
  overwriting assets. A partial draft requires manual reconciliation with the
  preserved signed artifact. A matching Store listing avoids a second POST.
- **Failed installation or upgrade after publication** — Rerun the failed
  acceptance job. Publication can already have succeeded. Check the
  `nextcloud-publication-*`, `appstore-installation` and
  `nextcloud-upgrade-*` artifacts separately.

See [Nextcloud's release guidance](https://docs.nextcloud.com/server/stable/developer_manual/app_publishing_maintenance/release_automation.html)
and the [release checklist](RELEASE.md).
