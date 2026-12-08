#!/bin/sh
# Disposable review companions; the distributable Relations app does not require them.
set -eu
cd /var/www/html
for addon in calendar deck; do
    mkdir -p "custom_apps/$addon"
    rsync -rlt --delete "/opt/vansor-review-addons/$addon/" "custom_apps/$addon/"
done
php occ upgrade --no-interaction
for addon in calendar deck; do
    php occ app:enable "$addon"
    php occ integrity:check-app "$addon"
done
