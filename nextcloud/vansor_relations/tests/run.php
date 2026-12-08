<?php
declare(strict_types=1);

require __DIR__ . '/bootstrap.php';

$results = [];
$failed = 0;
foreach (glob(__DIR__ . '/Domain/*Test.php') as $file) {
    foreach (require $file as $name => $test) {
        try {
            $test();
            $results[] = ['name' => $name, 'passed' => true];
            echo "PASS $name\n";
        } catch (Throwable $error) {
            $failed++;
            $results[] = ['name' => $name, 'passed' => false, 'error' => $error->getMessage()];
            echo "FAIL $name: {$error->getMessage()}\n";
        }
    }
}
echo json_encode(['passed' => count($results) - $failed, 'failed' => $failed, 'checks' => $results], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
exit($failed === 0 ? 0 : 1);
