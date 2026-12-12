#!/usr/bin/env bash
# Configure the official PHP CLI image for the SQLite compatibility matrix.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y --no-install-recommends \
  ca-certificates curl git python3 unzip \
  libcurl4-openssl-dev libfreetype6-dev libicu-dev libjpeg62-turbo-dev \
  libonig-dev libpng-dev libsqlite3-dev libxml2-dev libzip-dev
docker-php-ext-configure gd --with-freetype --with-jpeg
extensions=''
for extension in gd intl pdo_sqlite sqlite3 zip mbstring xml dom xmlreader xmlwriter curl; do
  if ! php -r 'exit(extension_loaded($argv[1]) ? 0 : 1);' "$extension"; then
    extensions="$extensions $extension"
  fi
done
if [[ -n "$extensions" ]]; then
  # Names above are fixed controlled words, not user input.
  docker-php-ext-install -j2 $extensions
fi
php -r 'if (PHP_MAJOR_VERSION . "." . PHP_MINOR_VERSION !== getenv("VANSOR_PHP_VERSION")) {fwrite(STDERR, "Wrong PHP matrix runtime\n"); exit(1);}'
php --version
python3 --version
