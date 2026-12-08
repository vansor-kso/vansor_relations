# App signing certificate

The public CSR in [vansor_relations.csr](vansor_relations.csr) requested a certificate
for the app ID `vansor_relations`. The private key is not part of this repository.

Nextcloud merged [certificate request #1568](https://github.com/nextcloud/app-certificate-requests/pull/1568)
on **8 December 2026** and issued the
[official certificate](https://github.com/nextcloud/app-certificate-requests/blob/14cf35f4375f920b615772a091671dd8563f4ce7/vansor_relations/vansor_relations.crt).
It was used for the published [0.1.1 release](https://github.com/vansor-kso/vansor_relations/releases/tag/v0.1.1),
the [0.1.2 release](https://github.com/vansor-kso/vansor_relations/releases/tag/v0.1.2)
and the current [0.1.3 release](https://github.com/vansor-kso/vansor_relations/releases/tag/v0.1.3).

The CSR SHA-256 is
`870b3140c2a59c5b674abec53a3d9aebc7b727d33f001c49bb267e700ccd1efc`.
Its common name is `vansor_relations`; the RSA key is 4096 bits and the CSR
self-signature has been verified.

The issued certificate's common name is `vansor_relations`; its validity runs from
8 December 2026 to 15 March 2037. Its PEM SHA-256 is
`b22e2708e8e269823381bd7c25458a878225f5f9ec65e59324581983b5756ee9`.
The certificate's validity, app ID, Nextcloud trust chain and match to the
protected existing key were verified before release signing.

Before every release, verify the certificate's validity, app ID, trust chain
and match to the protected existing key. Follow [the release procedure](../RELEASE.md)
to sign the staged files, verify the final archive, and publish it. Initial App
Store registration uses a signature over the app ID; each release uses a separate
signature over the archive. Register the intended owner and verify ownership is
locked before publishing the reusable app-ID proof. Keep the private key protected
for future signed updates; changing the app version does not require a new key.

References: [Nextcloud code signing](https://docs.nextcloud.com/server/stable/developer_manual/app_publishing_maintenance/code_signing.html)
and [App Store developer guide](https://nextcloudappstore.readthedocs.io/en/latest/developer.html).
