# Previous-version upgrade fixture

`upgrade-alpha16.tar.gz` contains the unsigned native application for
`0.1.0-alpha.16`, with neutral examples and public documentation links.

SHA-256: `3535c0ea3ede9504693afd438c308ed9d49f97f3f6051617470a048dcd8d6034`

The fixture preserves the previous version's PHP application code, database
migrations, routes and schema. Demonstration records, frontend example strings,
documentation examples and a former preview URL were generalized. The skill
bundle and dependency asset manifests were regenerated to describe these exact
bytes. It is a maintained test fixture, not an original published release.

It contains no Nextcloud server, user database, credentials, actual contact
records or uploaded business documents. The fictional sample graph uses the
same 102 stable IDs and record shapes as the previous fixture, with neutral
example organisations and reserved `example.invalid` contact addresses.
Application and third-party licenses remain inside the archive.

CI installs this real previous-version runtime, creates five linked fictional
records and a file, upgrades to the candidate, and checks data preservation.
It then verifies a coordinated database, Files, configuration and app restore.
The baseline checksum must be updated deliberately whenever its bytes change.
