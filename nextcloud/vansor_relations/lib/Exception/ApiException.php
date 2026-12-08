<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Exception;

/** Carries a safe, actionable API error without exposing database internals. */
final class ApiException extends \RuntimeException {
    public function __construct(
        public readonly int $status,
        public readonly string $errorCode,
        string $message,
        public readonly array $details = [],
    ) {
        parent::__construct($message);
    }

    public function payload(): array {
        return ['error' => ['code' => $this->errorCode, 'message' => $this->getMessage(), 'details' => $this->details]];
    }
}
