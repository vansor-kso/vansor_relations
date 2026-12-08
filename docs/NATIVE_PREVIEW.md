# Review inside real Nextcloud

The main development entry point serves **the actual Nextcloud application**.
Nextcloud owns the login screen, top navigation, session, permissions, theme and
page response. This is not a recreated Nextcloud frame around the Sites API.

## Docker review

Use the isolated stack in [DOCKER_REVIEW.md](DOCKER_REVIEW.md) when a Docker engine
is available. It builds the native app into the official Nextcloud image and
keeps its PostgreSQL database and Nextcloud files in separate persistent volumes.

To route that local Docker instance through the managed review browser, create
the ignored file `.sites-runtime/nextcloud-preview.json`:

```json
{"upstreamUrl":"http://127.0.0.1:8080"}
```

Set the review instance's trusted domains to include the exact managed preview
host returned by `sites-preview start`. The proxy preserves that Host header;
it does not inject a user identity or bypass Nextcloud login.

## PHP development fixture

Where Docker cannot run, the same native app can be checked against a disposable
Nextcloud installation using PHP's development server. **This is not Docker and
is not a production hosting configuration.** Keep it separate from a real
Nextcloud data directory. The fixture creation and native integration commands
are documented in [RELEASE.md](RELEASE.md).

The ignored local preview configuration then contains:

```json
{
  "phpBinary":"/absolute/path/to/php",
  "serverRoot":"/absolute/path/to/disposable/nextcloud",
  "upstreamPort":8765
}
```

Run `npm run build:native` after changing the frontend. The fixture must point its
`custom_apps/vansor_relations` directory at the built native app, or receive a
fresh copy. Enable the app using the fixture's normal `occ app:enable` command.
This command is only for the development fixture: users will install a signed
release through Nextcloud's Apps page after App Store publication.

The managed preview daemon runs `npm run dev`, which starts this owned PHP
process and a streaming reverse proxy. It forwards Nextcloud's responses,
cookies and security headers unchanged. Stopping the preview stops its PHP
processes. No production credentials or configuration are read by this helper.

The old standalone Sites review remains available only through the explicit
`npm run dev:review` entry point. It is not evidence that the app runs in
Nextcloud or Docker.

## References

- [Nextcloud Vue components](https://github.com/nextcloud-libraries/nextcloud-vue)
- [Nextcloud reverse-proxy configuration](https://docs.nextcloud.com/server/stable/admin_manual/configuration_server/reverse_proxy_configuration.html)
- [Official Nextcloud Docker image source](https://github.com/nextcloud/docker)
- [Docker rootless prerequisites](https://docs.docker.com/engine/security/rootless/)
