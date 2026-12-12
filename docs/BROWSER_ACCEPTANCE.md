# Native browser acceptance

The primary SQLite CI job runs a small real Chromium gate against its disposable
Nextcloud 35.0.3 installation. This adds browser JavaScript execution and a
responsive workflow check to the existing HTTP/native suites. It does not
replace a complete human visual review or test other browser engines.

## Run the gate

```bash
npm ci --no-fund
npx playwright install --with-deps chromium
python3 scripts/ci-browser.py \
  --server-root /tmp/vansor-native/nextcloud \
  --credentials /tmp/vansor-native/credentials.json \
  --report artifacts/browser/report.json
```

Use the fresh target produced by `tests/native-integration/setup.py` or
`scripts/ci-native.py`. The runner requires the matching setup receipt and
colocated fixture credentials, verifies the installed app version and compiled
JavaScript/CSS against the source build, and starts its own PHP process on
`127.0.0.1:8765`. An occupied port is a blocked gate; the runner never stops an
existing server. The framework is pinned to `@playwright/test` **1.65.2** in both
package manifests. Browser binaries must match that installed framework.

## What executes

The runner creates a uniquely named fictional user and workspace using the same
native repository/record validator as the integration fixtures. Its four records
are a partner, site, funding opportunity and product. Each browser context signs
in through the actual Nextcloud login form. Browser requests stay on the local
fixture; no production account, user browser session or external map service is
used.

- **Desktop native workflow:** primary navigation renders; a funding opportunity
  opens as a full page; the checklist saves white/yellow/red/green preparation
  states through real revision-checked HTTP writes; Map keeps its side panel,
  expands a record explicitly and returns to the map; the product roadmap saves
  a stage change that survives reload.
- **Mobile native navigation:** the native navigation toggle opens the funding
  area and products; the full funding page fits a 390-pixel viewport; the roadmap
  controls remain visible and the app content has no horizontal page overflow.

The desktop test also fails on unhandled page JavaScript errors. A native PHP
read after successful tests verifies the checklist and roadmap changes in the
database. The two tests use one worker, no retries, 90-second per-test limits and
a four-minute overall Playwright limit. A failed or skipped test cannot pass the
gate.

## Evidence and cleanup

`artifacts/browser/report.json` records `sourceCommit`, `version`, asset hashes,
the actual browser version, test counts and names, `browserExecuted`,
`nativePersistenceVerified` and `cleanupVerified`. `status: passed` requires clean
committed source, both real tests, persistence verification and cleanup. Environment failures use
`status: blocked`; test or cleanup failures use `status: failed`. Both exit
nonzero, so missing browser installation or a timeout cannot become a green
release. `sourceDirty` makes a local uncommitted rehearsal explicit and prevents
it from passing the release gate even when its UI assertions succeed.

Failure screenshots contain only the dedicated fictional account and are stored
under `artifacts/browser/screenshots/`. Raw Playwright JSON, logs, credentials,
cookies and traces are not exported. The runner deletes only its recorded
workspace and newly created user, using exact scoped identifiers and an ownership
check. It stops only its own PHP process group. Other native fixture accounts,
records and companion applications remain available to their own suites.

The launch probe uses ordinary Playwright Chromium settings once. A download or
launch blocked by the environment is recorded honestly; there is no alternate
browser path or sandbox-disabling retry.

## References

- [Official Playwright installation and runtime requirements](https://playwright.dev/docs/intro)
- [Matching browser installation and headless behavior](https://playwright.dev/docs/browsers)
- [Test isolation through browser fixtures](https://playwright.dev/docs/test-fixtures)
- [Failure-only screenshot configuration](https://playwright.dev/docs/test-use-options)
- [Pinned package version on npm](https://www.npmjs.com/package/@playwright/test/v/1.65.2)
