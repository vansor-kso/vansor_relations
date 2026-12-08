#!/bin/sh
# The official Nextcloud entrypoint invokes hooks as its web-server user.
set -eu

cd /var/www/html
mkdir -p custom_apps/vansor_relations
rsync -rlt --delete /opt/vansor-relations/app/ custom_apps/vansor_relations/
php occ upgrade --no-interaction
php occ app:enable vansor_relations
php occ config:system:set defaultapp --value=vansor_relations
php occ background:cron

# Sample data is deliberately not inserted at startup. Use the app's sample
# action or `python3 scripts/docker-review.py seed` after reviewing the empty app.
