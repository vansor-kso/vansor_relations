<?php
declare(strict_types=1);

/** Fail closed before the Nextcloud installation wizard could become public. */
function validateRailwayEnvironment(): void {
    foreach (['NEXTCLOUD_ADMIN_USER', 'NEXTCLOUD_ADMIN_PASSWORD', 'POSTGRES_HOST',
              'POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD',
              'RAILWAY_PUBLIC_DOMAIN', 'RAILWAY_VOLUME_MOUNT_PATH', 'PORT'] as $name) {
        if (getenv($name) === false || trim((string)getenv($name)) === '') {
            throw new RuntimeException("Required Railway runtime variable is missing: $name");
        }
    }
    if (getenv('RAILWAY_VOLUME_MOUNT_PATH') !== '/var/www/html') {
        throw new RuntimeException('Attach the Nextcloud persistent volume at /var/www/html.');
    }
    if (getenv('PORT') !== '80') {
        throw new RuntimeException('Set Railway PORT and the generated-domain target port to 80.');
    }
    $domain = (string)getenv('RAILWAY_PUBLIC_DOMAIN');
    if (!preg_match('/\A[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+\z/iD', $domain)
        || strlen($domain) > 253) {
        throw new RuntimeException('RAILWAY_PUBLIC_DOMAIN must be one hostname without a scheme, port or path.');
    }
    if (!preg_match('/\A[a-zA-Z0-9._-]{3,64}\z/D', (string)getenv('NEXTCLOUD_ADMIN_USER'))) {
        throw new RuntimeException('The review administrator name has an unsupported format.');
    }
    if (strlen((string)getenv('NEXTCLOUD_ADMIN_PASSWORD')) < 32
        || strlen((string)getenv('POSTGRES_PASSWORD')) < 32) {
        throw new RuntimeException('Provide independently generated review and database passwords of at least 32 characters.');
    }
    if (!preg_match('/\A[a-z0-9-]+(?:\.[a-z0-9-]+)*\.railway\.internal(?::[0-9]{1,5})?\z/iD', (string)getenv('POSTGRES_HOST'))) {
        throw new RuntimeException('POSTGRES_HOST must address this review database over Railway private networking.');
    }
    foreach (['POSTGRES_DB', 'POSTGRES_USER'] as $name) {
        if (!preg_match('/\A[a-zA-Z0-9_]{1,63}\z/D', (string)getenv($name))) {
            throw new RuntimeException("Unsupported database identifier in $name.");
        }
    }
    $proxies = preg_split('/\s+/', trim((string)getenv('VANSOR_RAILWAY_TRUSTED_PROXIES')), -1, PREG_SPLIT_NO_EMPTY);
    foreach ($proxies as $proxy) {
        $parts = explode('/', $proxy);
        if (count($parts) > 2 || filter_var($parts[0], FILTER_VALIDATE_IP) === false) {
            throw new RuntimeException('Trusted proxies must be verified IP addresses or CIDR ranges.');
        }
        if (isset($parts[1])) {
            $maximum = str_contains($parts[0], ':') ? 128 : 32;
            if (!ctype_digit($parts[1]) || (int)$parts[1] < 1 || (int)$parts[1] > $maximum) {
                throw new RuntimeException('A trusted proxy range must have a valid, nonzero prefix.');
            }
        }
    }
}

try {
    validateRailwayEnvironment();
} catch (Throwable $error) {
    // Error messages name variables but never include their values or secrets.
    fwrite(STDERR, 'Railway review configuration: ' . $error->getMessage() . PHP_EOL);
    exit(1);
}
