<?php
declare(strict_types=1);

/** Require an installed, ready server of the exact review version over HTTP. */
$context = stream_context_create(['http' => ['timeout' => 3, 'ignore_errors' => true]]);
$body = @file_get_contents('http://127.0.0.1/status.php', false, $context);
$status = $body === false ? null : json_decode($body, true);
$ready = is_array($status)
    && ($status['installed'] ?? false) === true
    && ($status['maintenance'] ?? true) === false
    && ($status['needsDbUpgrade'] ?? true) === false
    && ($status['versionstring'] ?? '') === '35.0.3';
exit($ready ? 0 : 1);
