<?php
declare(strict_types=1);

/** Report only fixed messages. Server responses can contain sensitive details. */
function notReady(string $reason): never {
    fwrite(STDERR, "Nextcloud review not ready: " . $reason . "\n");
    exit(1);
}

$context = stream_context_create(['http' => [
    'timeout' => 3,
    'ignore_errors' => true,
    'follow_location' => 0,
]]);
$body = @file_get_contents('http://127.0.0.1/status.php', false, $context, 0, 8192);
if ($body === false) {
    notReady('local HTTP endpoint unavailable');
}
// PHP 8.5 deprecates $http_response_header. Use the 8.4+ API where available.
$headers = function_exists('http_get_last_response_headers')
    ? http_get_last_response_headers()
    : ($http_response_header ?? []);
if (!preg_match('/^HTTP\/\S+ 200(?: |$)/', $headers[0] ?? '')) {
    notReady('local HTTP endpoint did not return 200');
}
$status = json_decode($body, true);
if (!is_array($status)) {
    notReady('invalid JSON status');
}
if (($status['installed'] ?? false) !== true) {
    notReady('installation incomplete');
}
if (($status['maintenance'] ?? true) !== false) {
    notReady('maintenance mode active');
}
if (($status['needsDbUpgrade'] ?? true) !== false) {
    notReady('database upgrade pending');
}
if (($status['versionstring'] ?? '') !== '35.0.3') {
    notReady('unexpected Nextcloud version');
}
exit(0);
