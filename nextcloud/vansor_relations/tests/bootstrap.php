<?php
declare(strict_types=1);

// Nextcloud's web exception handler can exit successfully in a CLI fixture.
// A failed native assertion must always fail CI, even after loading lib/base.php.
set_exception_handler(static function (Throwable $error): never {
    fwrite(STDERR, get_class($error) . ': ' . $error->getMessage() . "\n"
        . $error->getFile() . ':' . $error->getLine() . "\n");
    exit(1);
});

spl_autoload_register(static function (string $class): void {
    $prefix = 'OCA\\VansorRelations\\';
    if (str_starts_with($class, $prefix)) {
        $file = dirname(__DIR__) . '/lib/' . str_replace('\\', '/', substr($class, strlen($prefix))) . '.php';
        if (is_file($file)) {
            require_once $file;
        }
    }
});

/** Fail explicitly: PHP's optional assert configuration cannot suppress these checks. */
function check(bool $condition, string $message): void {
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

function rejects(callable $operation, int $status, string $code): void {
    try {
        $operation();
    } catch (\OCA\VansorRelations\Exception\ApiException $error) {
        check($error->status === $status, "Expected HTTP $status, received {$error->status}");
        check($error->errorCode === $code, "Expected $code, received {$error->errorCode}");
        return;
    }
    throw new RuntimeException('Expected an API rejection, but the operation succeeded.');
}

function members(): array {
    return [['userId' => 'alice', 'displayName' => 'Alice', 'role' => 'admin'], ['userId' => 'bob', 'displayName' => 'Bob', 'role' => 'editor']];
}

function record(array $overrides = []): array {
    return array_replace(['id' => 'r1', 'workspaceId' => 'w1', 'kind' => 'organization', 'name' => 'Example', 'roles' => [], 'status' => 'active', 'priority' => 'normal', 'ownerId' => 'alice', 'ownerName' => 'Alice', 'visibility' => 'restricted', 'allowedUserIds' => [], 'tags' => [], 'data' => [], 'revision' => 3, 'createdAt' => '2026-12-07T00:00:00Z', 'updatedAt' => '2026-12-07T00:00:00Z', 'deletedAt' => null], $overrides);
}
