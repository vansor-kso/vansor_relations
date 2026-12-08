<?php
declare(strict_types=1);

/** Railway readiness translates Nextcloud's status JSON to a real HTTP status. */
header('Content-Type: application/json');
header('Cache-Control: no-store');
$context = stream_context_create(['http' => ['timeout' => 3, 'ignore_errors' => true]]);
$body = @file_get_contents('http://127.0.0.1/status.php', false, $context);
$status = $body === false ? null : json_decode($body, true);
$ready = is_array($status)
    && ($status['installed'] ?? false) === true
    && ($status['maintenance'] ?? true) === false
    && ($status['needsDbUpgrade'] ?? true) === false
    && ($status['versionstring'] ?? '') === '35.0.3'
    && is_file('/var/www/html/custom_apps/vansor_relations/js/vansor_relations-main.js')
    && is_file('/var/www/html/config/vansor-railway.config.php');
http_response_code($ready ? 200 : 503);
echo json_encode(['status' => $ready ? 'ready' : 'starting']);
