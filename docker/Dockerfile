# syntax=docker/dockerfile:1
ARG NEXTCLOUD_IMAGE=nextcloud:35.0.3-apache

FROM node:24-bookworm-slim AS review-addons
WORKDIR /build
COPY docker/fetch-review-addons.mjs docker/review-addons.json ./
RUN node fetch-review-addons.mjs --output /addons

FROM node:24-bookworm-slim AS assets
WORKDIR /source
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY scripts/build.mjs scripts/native-notices.mjs scripts/
COPY scripts/license-fallbacks scripts/license-fallbacks
COPY web web
COPY shared shared
COPY nextcloud/vansor_relations nextcloud/vansor_relations
RUN npm run build:native

FROM ${NEXTCLOUD_IMAGE}

# Keep the app outside the persistent Nextcloud volume. The official entrypoint
# hook copies this exact build into custom_apps before the server starts.
COPY --from=assets /source/nextcloud/vansor_relations/appinfo /opt/vansor-relations/app/appinfo
COPY --from=assets /source/nextcloud/vansor_relations/lib /opt/vansor-relations/app/lib
COPY --from=assets /source/nextcloud/vansor_relations/templates /opt/vansor-relations/app/templates
COPY --from=assets /source/nextcloud/vansor_relations/img /opt/vansor-relations/app/img
COPY --from=assets /source/nextcloud/vansor_relations/resources /opt/vansor-relations/app/resources
COPY --from=assets /source/nextcloud/vansor_relations/js /opt/vansor-relations/app/js
COPY --from=assets /source/nextcloud/vansor_relations/css /opt/vansor-relations/app/css
COPY --from=assets /source/nextcloud/vansor_relations/docs /opt/vansor-relations/app/docs
COPY --from=assets /source/nextcloud/vansor_relations/COPYING /opt/vansor-relations/app/COPYING
COPY --from=assets /source/nextcloud/vansor_relations/README.md /opt/vansor-relations/app/README.md
COPY --from=assets /source/nextcloud/vansor_relations/CHANGELOG.md /opt/vansor-relations/app/CHANGELOG.md
COPY --from=assets /source/nextcloud/vansor_relations/THIRD_PARTY_NOTICES.md /opt/vansor-relations/app/THIRD_PARTY_NOTICES.md
COPY --from=review-addons /addons /opt/vansor-review-addons
COPY --chmod=755 docker/hooks/10-review-addons.sh /docker-entrypoint-hooks.d/before-starting/10-review-addons.sh
COPY --chmod=755 docker/hooks/20-vansor-relations.sh /docker-entrypoint-hooks.d/before-starting/20-vansor-relations.sh
COPY docker/healthcheck.php /usr/local/bin/vansor-healthcheck.php

# Any signature copied from a prior release cannot describe this local build.
RUN rm -f /opt/vansor-relations/app/appinfo/signature.json \
    && php -l /usr/local/bin/vansor-healthcheck.php \
    && test -s /opt/vansor-relations/app/js/vansor_relations-main.js \
    && test -s /opt/vansor-relations/app/css/vansor_relations-main.css
