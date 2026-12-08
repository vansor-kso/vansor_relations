# Security policy

## Report a vulnerability privately

Use [Report a vulnerability](https://github.com/vansor-kso/vansor_relations/security/advisories/new)
in this repository's Security tab when private reporting is available. If GitHub
does not show that action, open an issue titled **Request a private security
reporting channel** without exploit details, private data or a proof of concept.
A maintainer can then arrange a private channel. GitHub explains this workflow in
its [private reporting guide](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately).

Please do not publish an active exploit, app password, session token, mailbox
content, customer document or database dump in a public issue or pull request.
Do not test another organisation's server without permission.

A useful private report includes:

- Affected Relations, Nextcloud, PHP and relevant companion-app versions.
- The required account role, workspace/record visibility and destination permissions.
- Minimal reproducible steps with fictional records and redacted identifiers.
- Expected behavior, observed behavior and impact.
- A small proof of concept or relevant redacted log excerpt, when appropriate.
- Whether the issue is already public and whether AI assisted the report.

Maintainers will reproduce and assess the issue, coordinate a fix and publish
release guidance when available. This is a community project; no response-time
or remediation SLA is promised.

## Supported versions

Before the first stable release, release candidates receive best-effort review
and fixes and are intended for test environments. After stable publication,
security fixes target the latest supported stable release unless a release note
explicitly promises another maintenance branch. Update within the declared
Nextcloud/PHP compatibility range and keep optional companion apps supported.

A published source repository, successful CI run or signed archive does not
establish that a version is an official App Store release. See
[release status](docs/release-status.json) and [the release process](docs/RELEASE.md).

## Security boundaries

The [technical security model](docs/SECURITY.md) explains workspace/record access,
independent Files/Calendar/Deck/Mail permissions, revision conflicts, uploads,
SVG validation and synchronization limits. [Privacy](docs/PRIVACY.md) describes
storage, sharing, exports and retention.

Relations has no email-send endpoint. Agent operating instructions prohibit
sending email and reserve partner commitments, signatures, application submission
and award decisions to humans. A document checklist is not human approval.

## Maintainer release protection

Keep app signing keys outside source, build artifacts, logs and user documents.
Use protected release secrets and a reviewed immutable tag. Never disable a
failed certificate, file-integrity or archive-signature check to force a release.
A missing or invalid Nextcloud certificate must stop signing.

If a signing key or account credential is exposed, restrict access and follow
the issuer's revocation/rotation process. Do not repair a leak by merely deleting
the visible file: history, artifacts and previous downloads may retain it.
