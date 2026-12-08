#!/bin/sh
# Official before-starting hooks run as www-data with the real volume mounted.
set -eu
php /opt/vansor-railway/configure.php
