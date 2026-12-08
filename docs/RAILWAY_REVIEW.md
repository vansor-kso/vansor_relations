# Railway deployment for the real Nextcloud review

This configuration runs the native VANSOR Relations app **inside an actual
Nextcloud 35.0.3 Docker container** on an isolated Railway review project. It uses
Nextcloud's real login, header, navigation, sessions and PostgreSQL database.
It is isolated from your production Nextcloud server.

**Prepared, not deployed:** the Docker source, startup guards and deployment
settings are ready for a connected Railway account. Local syntax and guard checks
have passed. No Railway project, volume, domain, subscription or deployment has
been created by these files. Docker build and hosted runtime verification remain
to be executed through the connected account.

## The deployment to create

Use a new project named **Relations Nextcloud Review**, with an isolated **review**
environment and two services:

| Service | Source | Persistent volume | Networking |
| --- | --- | --- | --- |
| `Postgres` | Official `postgres:17.12-bookworm` image | `/var/lib/postgresql/data`, with `PGDATA` in its `pgdata` subdirectory | Private only; no TCP proxy/public endpoint |
| `Nextcloud` | Repository root using `docker/railway.Dockerfile` | `/var/www/html` | One generated Railway HTTPS domain targeting port 80 |

Use one replica per service. The Nextcloud volume includes its configuration,
files and installed app; the separate database volume includes the relationship
records. Mounts are required before the services start. Railway mounts volumes
at runtime, not during Docker build or pre-deploy commands, so installation is
performed by the startup entrypoint after the volume is attached. See
[Railway volumes](https://docs.railway.com/volumes).

`infra/railway/services.json` is an **inactive operator settings manifest**;
`infra/railway/variables.json` contains exact nonsecret values and Railway variable
references. These files are not API requests and do not apply themselves.
Current Railway documentation says new services cannot opt into the deprecated
`railway.json`/`railway.toml` Config as Code system, so this setup does not rely on
it. Apply the settings through the connected Railway interface/API, or explicitly
author and review an Infrastructure as Code plan using the supported system.
See [current configuration guidance](https://docs.railway.com/config-as-code).

## Create and configure in this order

1. Create the isolated project and review environment.
2. Create `Postgres` from the exact image above, attach its volume, and add its
   variables from the manifest. Generate its password privately before deploying.
3. Start the database and verify it is ready on Railway's private network.
4. Create `Nextcloud` from the reviewed source checkout, attach `/var/www/html`,
   and select `docker/railway.Dockerfile`. The repository root must remain `/`.
5. Add the Nextcloud variables and its separately generated administrator
   password. Generate its public domain with target port **80** before starting
   the application; the startup guard requires `RAILWAY_PUBLIC_DOMAIN`.
6. Configure readiness path **`/__vansor_health`**, timeout **600 seconds**, one
   replica, and keep the service awake so Nextcloud's scheduled jobs can run.
7. Leave Railway **Start Command** and **Pre-deploy Command** unset. Deploy only
   after the variables, volume, generated domain and database are configured.
8. Wait for readiness, open the real Nextcloud login, sign in with the generated
   administrator credential, and review the empty Relations workspace. Import
   the fictional sample explicitly from the app when wanted.

Creating the services, attaching storage and running containers are hosting
actions performed only through the connected Railway account. The prepared files
perform none of those actions on their own.

## Variables

The exact nonsecret mappings are in `infra/railway/variables.json`. The service
names are significant because Railway reference syntax uses those names. If a
service is renamed, update its references accordingly.
[Railway variable references](https://docs.railway.com/variables/reference)
use the `${{Service.VARIABLE}}` form; the platform provides the public/private
domain and attached-volume metadata.

### Postgres

| Variable | Value |
| --- | --- |
| `POSTGRES_DB` | `nextcloud` |
| `POSTGRES_USER` | `nextcloud` |
| `POSTGRES_PASSWORD` | Independently generated private secret, at least 32 characters |
| `PGDATA` | `/var/lib/postgresql/data/pgdata` |
| `PGHOST` | `${{RAILWAY_PRIVATE_DOMAIN}}` |
| `PGPORT` | `5432` |
| `PGDATABASE` | `${{POSTGRES_DB}}` |
| `PGUSER` | `${{POSTGRES_USER}}` |
| `PGPASSWORD` | `${{POSTGRES_PASSWORD}}` |
| `RAILWAY_RUN_UID` | `0` |
| `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` | `30` |

This review uses an explicit official PostgreSQL image to retain the tested
17.12 database version. It is a service managed for this review, rather than a
claim of Railway-managed high availability or automatic database maintenance.
Railway also offers a database template; its deployment and private connection
model are described in [Railway PostgreSQL](https://docs.railway.com/databases/postgresql).

### Nextcloud

| Variable | Value |
| --- | --- |
| `RAILWAY_DOCKERFILE_PATH` | `docker/railway.Dockerfile` |
| `PORT` | `80` |
| `NEXTCLOUD_ADMIN_USER` | `vansor-review-admin` |
| `NEXTCLOUD_ADMIN_PASSWORD` | A different privately generated secret, at least 32 characters |
| `POSTGRES_HOST` | `${{Postgres.PGHOST}}:${{Postgres.PGPORT}}` |
| `POSTGRES_DB` | `${{Postgres.PGDATABASE}}` |
| `POSTGRES_USER` | `${{Postgres.PGUSER}}` |
| `POSTGRES_PASSWORD` | `${{Postgres.PGPASSWORD}}` |
| `NEXTCLOUD_INIT_HTACCESS` | `true` |
| `RAILWAY_RUN_UID` | `0` |
| `RAILWAY_HEALTHCHECK_TIMEOUT_SEC` | `600` |
| `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` | `35` |

Do not manually invent `RAILWAY_PUBLIC_DOMAIN` or
`RAILWAY_VOLUME_MOUNT_PATH`; Railway supplies them from the configured domain and
volume. Store the generated passwords directly in Railway's private variables,
outside committed files and build arguments. Preserve them across redeployments:
changing an initialization variable does not rotate an already-created database
or Nextcloud user's password.

## Installation completes before HTTP opens

`docker/railway-guard.sh` validates that the administrator/password,
database/password/private hostname, public hostname, port and attached-volume
metadata are present. It is installed in the official pre-installation,
pre-upgrade and before-starting hook folders. The base image's **official
`/entrypoint.sh` remains the inherited, unchanged ENTRYPOINT**, and the image uses
the supervisor command. This retains Nextcloud's installation and upgrade logic.

The official entrypoint installs Nextcloud, and the existing before-starting
hook copies/enables Relations and configures cron. A second hook persists the
current Railway HTTPS origin. Apache starts only after those steps succeed.
Missing settings or failed initialization stop startup; they do not expose an
uninitialized installation wizard.

Railway's Start Command setting overrides a Docker image's entrypoint, so it
must remain unset for this deployment. See
[Railway Start Command behavior](https://docs.railway.com/deployments/start-command).
The custom Dockerfile path is a documented setting:
[Railway Dockerfiles](https://docs.railway.com/builds/dockerfiles).

## Cron shares the same actual volume

The Railway image follows the
[official Nextcloud supervisor example](https://github.com/nextcloud/docker/tree/master/.examples/dockerfiles/cron/apache):
supervisord starts `apache2-foreground` and the official `/cron.sh` in the same
container. `NEXTCLOUD_UPDATE=1` ensures Nextcloud's entrypoint still initializes
and updates the server when the command is supervisord. Both processes therefore
see the same mounted Nextcloud files. This avoids a separate cron service that
would need access to another Railway service's volume.

The source app package is not altered by the Railway configuration. Runtime
proxy configuration and the readiness handler live outside the app directory;
the native app build and its generated dependency notices use the same source
and build pipeline as the local Docker review.

The hosted review image also includes official signed **Calendar 6.7.1** and
**Deck 1.19.0**, using the same checksum-pinned archives as the native integration
fixture. The hashes and URLs live in `docker/review-addons.json`. The separate
image build stage downloads/verifies/extracts them; the official before-starting
hook enables them and runs `occ integrity:check-app` before Apache opens. This
lets the review exercise real Calendar and Deck integrations without adding
mandatory companion-app dependencies to the distributable Relations package.
See [Docker review companion details](DOCKER_REVIEW.md#startup-and-rebuild-behavior).

Preparation against the cached official archives passed outside Docker. Their
container startup and integrity checks still require the hosted deployment;
no Docker execution is implied by those static/helper results.

## HTTPS and proxy behavior

Railway supplies an HTTPS domain and TLS termination. The startup configuration
hook derives Nextcloud's `trusted_domains`, `overwritehost`,
`overwriteprotocol=https` and `overwrite.cli.url` from the actual generated
domain. It also trusts
`healthcheck.railway.app`, the hostname used by Railway's readiness requests.
These are supported Nextcloud
[reverse-proxy overwrite settings](https://docs.nextcloud.com/server/stable/admin_manual/configuration_server/reverse_proxy_configuration.html).

The configuration deliberately does not invent Railway proxy CIDR ranges. Apache's
broad private-address rewriting is disabled, and unverified forwarded client IPs
are not trusted. HTTPS links and cookies work through the fixed origin settings;
initial logs and client-IP rate limits use the socket peer address. After verifying
the actual edge proxy address/range for this deployment, an operator may set
`VANSOR_RAILWAY_TRUSTED_PROXIES` to that exact space-separated list. Railway
documents `X-Real-IP`, so the corresponding Nextcloud forwarded header is
`HTTP_X_REAL_IP`. A wildcard or `0.0.0.0/0` is rejected. See
[Railway edge headers](https://docs.railway.com/networking/public-networking/specs-and-limits)
and [Nextcloud trusted proxies](https://docs.nextcloud.com/server/stable/admin_manual/configuration_server/config_sample_php_parameters.html#trusted-proxies).

The database connection uses the isolated environment's private DNS/network,
without a public TCP endpoint. Railway describes this communication as an
encrypted private network in its
[private networking documentation](https://docs.railway.com/networking/private-networking).

## Readiness and acceptance checks

`/__vansor_health` is an Apache alias to a handler outside the Nextcloud/app source
trees. It returns HTTP 200 only when Nextcloud reports installed 35.0.3, no
maintenance mode, no pending database upgrade, and the native app asset and origin
configuration exist. Otherwise it returns HTTP 503. It exposes no credentials.
Railway uses readiness during deployment; it does not continuously poll it after
activation. A volume-backed redeployment can involve brief downtime. See
[Railway health checks](https://docs.railway.com/deployments/healthchecks).

The connected deployment still needs these executed checks:

1. Successful Docker build, installation logs and readiness; record the image and
   actual PHP/Nextcloud/database versions. The current official Nextcloud image
   uses PHP 8.5; earlier local native tests used PHP 8.4.28.
2. Actual browser login, native Nextcloud shell and empty Relations workspace.
3. Explicit fictional sample import, record creation/editing, map interaction,
   file authorization and a second user's workspace permissions.
4. A normal redeployment with the same volumes, proving that the saved edit and
   Nextcloud configuration survive.
5. Nextcloud background-job execution through the supervised cron process.

The local developer helper `scripts/docker-review.py` intentionally permits only
localhost, so do not point it at this hosted service. Use the actual browser and
the connected deployment's supported runtime access for these hosted checks.

Static checks performed for this preparation: PHP and shell syntax; JSON manifest
parsing; supervisor command checks; one valid environment accepted; seven
incomplete/unsafe environments rejected without printing credentials. Reproduce
with:

```bash
python3 infra/railway/check.py --php /path/to/php
```

These checks do not substitute for the pending Railway Docker build and browser
review. The prepared deployment is isolated review infrastructure; publication
of the signed app to Nextcloud's official App Store remains a separate release
step for installation through Nextcloud's Apps screen.
