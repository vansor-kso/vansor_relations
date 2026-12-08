<?php
declare(strict_types=1);

/** Persist the current public origin without editing the native app package. */
$domain = (string)getenv('RAILWAY_PUBLIC_DOMAIN');
$proxies = preg_split('/\s+/', trim((string)getenv('VANSOR_RAILWAY_TRUSTED_PROXIES')), -1, PREG_SPLIT_NO_EMPTY);
$configuration = [
    'trusted_domains' => [$domain, 'healthcheck.railway.app', 'localhost', '127.0.0.1'],
    'overwritehost' => $domain,
    'overwriteprotocol' => 'https',
    'overwrite.cli.url' => 'https://' . $domain,
    'trusted_proxies' => $proxies,
    'forwarded_for_headers' => ['HTTP_X_REAL_IP'],
];
$path = '/var/www/html/config/vansor-railway.config.php';
$temporary = $path . '.tmp';
$contents = "<?php\n// Generated at container startup; contains no passwords.\n\$CONFIG = "
    . var_export($configuration, true) . ";\n";
if (file_put_contents($temporary, $contents, LOCK_EX) === false
    || !chmod($temporary, 0600) || !rename($temporary, $path)) {
    throw new RuntimeException('Could not persist the Railway origin configuration.');
}
