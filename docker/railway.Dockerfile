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

# Railway attaches a volume to one service. Follow Nextcloud's official
# supervisord example so Apache and cron use that same mounted volume.
RUN apt-get update \
    && apt-get install -y --no-install-recommends supervisor \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /var/log/supervisord /var/run/supervisord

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
COPY --chmod=755 docker/railway-guard.sh /docker-entrypoint-hooks.d/pre-installation/00-railway-guard.sh
COPY --chmod=755 docker/railway-guard.sh /docker-entrypoint-hooks.d/pre-upgrade/00-railway-guard.sh
COPY --chmod=755 docker/railway-guard.sh /docker-entrypoint-hooks.d/before-starting/00-railway-guard.sh
COPY --chmod=755 docker/hooks/10-review-addons.sh /docker-entrypoint-hooks.d/before-starting/10-review-addons.sh
COPY --chmod=755 docker/hooks/20-vansor-relations.sh /docker-entrypoint-hooks.d/before-starting/20-vansor-relations.sh
COPY --chmod=755 docker/railway-configure.sh /docker-entrypoint-hooks.d/before-starting/30-railway-review.sh
COPY docker/railway-validate.php /opt/vansor-railway/validate.php
COPY docker/railway-configure.php /opt/vansor-railway/configure.php
COPY docker/railway-health.php /opt/vansor-railway/health.php
COPY docker/railway-supervisord.conf /etc/supervisor/vansor-railway.conf
COPY docker/railway-apache.conf /etc/apache2/conf-available/vansor-railway.conf

# The upstream entrypoint only honors APACHE_DISABLE_REWRITE_IP for an Apache
# CMD. This image uses supervisor, so disable the broad rewrite at build time.
RUN a2disconf remoteip \
    && a2enconf vansor-railway \
    && rm -f /opt/vansor-relations/app/appinfo/signature.json \
    && test -s /opt/vansor-relations/app/js/vansor_relations-main.js \
    && test -s /opt/vansor-relations/app/css/vansor_relations-main.css

# A custom supervisor CMD requires NEXTCLOUD_UPDATE=1 for the official
# Nextcloud entrypoint to perform installation and update before Apache starts.
ENV NEXTCLOUD_UPDATE=1
EXPOSE 80
# Keep the official image's ENTRYPOINT unchanged; all preparation uses its hooks.
CMD ["/usr/bin/supervisord", "-c", "/etc/supervisor/vansor-railway.conf"]
