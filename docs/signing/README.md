# App signing certificate

The public CSR in [vansor_relations.csr](vansor_relations.csr) requests a certificate
for the app ID `vansor_relations`. The private key is not part of this repository.

The active [Nextcloud certificate request](https://github.com/nextcloud/app-certificate-requests/pull/1568)
has its contributor's personal sign-off and policy confirmations. Nextcloud's
review and certificate issuance remain external release gates. Consult the live
request for its current state.

The CSR SHA-256 is
`870b3140c2a59c5b674abec53a3d9aebc7b727d33f001c49bb267e700ccd1efc`.
Its common name is `vansor_relations`; the RSA key is 4096 bits and the CSR
self-signature has been verified. A valid CSR is not an issued certificate.

After issuance, verify the official certificate's validity, app ID, trust chain
and match to the protected existing key. Follow [the release procedure](../RELEASE.md)
to sign the staged files, verify the final archive, and publish it. Initial App
Store registration uses a signature over the app ID; each release uses a separate
signature over the archive.

References: [Nextcloud code signing](https://docs.nextcloud.com/server/stable/developer_manual/app_publishing_maintenance/code_signing.html)
and [App Store developer guide](https://nextcloudappstore.readthedocs.io/en/latest/developer.html).
