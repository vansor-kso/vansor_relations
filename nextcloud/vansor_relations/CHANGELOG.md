# Changelog

## 0.1.4

- Redesign Settings around Connections, Appearance, Workspace & data, and Updates & help.
- Add previewed, recoverable section-folder setup that keeps existing document connections.
- Add separate Calendar/Deck drafts, access checks and personal destination creation; link securely to native Mail setup and reconnection.
- Prepare common safe SVG editor exports and supported raster images for company logos, with preview and saved-state verification.
- Add an administrator app-update check and link to Relations in the native Apps screen.
- Support workspace access for existing Nextcloud groups and Teams, with dynamic membership, clear roles and preserved record/companion-app permissions.

- Keep integration, Deck and Calendar lock keys within Nextcloud’s 64-character database limit for MariaDB and PostgreSQL.

## 0.1.3

- Prefer Nextcloud's canonical `OC-ETag` response header for Calendar event updates to avoid false conflicts when a reverse proxy changes `ETag`.
- Preserve conditional update checks and protection against overwriting events changed outside Relations.

## 0.1.2

- Correct the release-information panel to identify installed Nextcloud apps and standalone reviews accurately.
- Derive the release channel from the installed version and leave unverified signing/publication metadata unknown.
- Clarify the runtime contract and bundled operator guidance without changing records or workspace data.

## 0.1.1 — Release preparation

- Native Nextcloud workspace for organisations, people, funding, products and linked work.
- Map, stakeholder mindmaps, product priorities, roadmap and overview views.
- CSV/JSON import, permission-aware workspaces and configurable fields.
- Document links and version-aware checks through Nextcloud Files.
- Optional Deck and Calendar exchange and read-only public Mail API integration.
- Portable agent guidance, public field contracts and generic fictional import examples.
- Empty native workspaces by default; optional demonstration data is entirely fictional.
- Deterministic native packaging, dependency notices and trusted signing verification.
- Native CI for supported PHP/database combinations, companion APIs, upgrade/restore and Docker persistence.

Compatibility: Nextcloud 35; PHP 8.3–8.5; optional Mail 5.13.5–5.x.
The app does not send email or submit funding applications. A changelog entry does
not establish that a signed release or App Store listing has been published.
