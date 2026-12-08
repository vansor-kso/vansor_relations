#!/bin/sh
# Called by the official entrypoint before installation, upgrade and HTTP start.
set -eu
php /opt/vansor-railway/validate.php
