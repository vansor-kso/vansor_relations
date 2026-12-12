#!/usr/bin/env bash
# Install the native test runtime in the disposable Node 24 Debian Trixie CI image.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y --no-install-recommends \
  ca-certificates curl git jq openssl python3 python3-yaml rsync unzip \
  php8.4-cli php8.4-curl php8.4-gd php8.4-intl php8.4-mbstring \
  php8.4-mysql php8.4-pgsql php8.4-sqlite3 php8.4-xml php8.4-zip
node --version
php --version
python3 --version
