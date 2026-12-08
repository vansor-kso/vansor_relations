# Data export and import

## JSON business-data transfer

JSON export contains the records the current user can read, including typed data, roles, tags and custom values. Restricted or indirectly inaccessible records are excluded before the export is assembled.

Use the import preview before committing. Import accepts **1–1,000 records** and at most **2 MiB** per request. It creates new records; it never overwrites existing records. Every supplied source ID must be unique within the batch. The app generates fresh UUIDs and remaps all known relationship fields and `relatedIds` that point to another imported record. Links to records outside the batch must already exist and be accessible in the selected workspace.

All rows and references are validated before the transaction writes anything. Invalid batches create no records. The commit revalidates the submitted batch; preview approval does not bypass validation or current permissions.

The importing user owns the new records. A restricted source record remains restricted to that user, with normal manager/administrator access. Other source grants and owner identities are not copied. Task assignees are cleared so they can be assigned to members of the destination workspace.

## Files and identity

Numeric Nextcloud file IDs belong to one instance. Import clears `data.fileId` and records its former value in `data.customFields.sourceNextcloudFileId`. Relink the intended file in the destination Nextcloud instance. Files are not physically copied by record import. Validated document URLs remain references.

Imports do not restore workspace memberships, audit history, record revision numbers, original timestamps or physical files. Those need a full Nextcloud backup and restore. Business-data transfer is distinct from restoring the exact application database.

## CSV

CSV export is a flat, human-readable directory with stable column headers. Formula-like cells are prefixed with an apostrophe to prevent spreadsheet formula execution. JSON is the richer interchange format for the complete business graph. External CSV columns must be mapped into the typed record import format by the interface.

## Deleted and archived data

Exports exclude soft-deleted records. Archived records remain exportable if the current user can read them. Restore records before exporting them if their history must be included in a transfer. Database backups preserve deleted rows and audit history according to your Nextcloud backup retention process.
