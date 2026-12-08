<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use OCA\VansorRelations\Exception\ApiException;

/** Loads packaged fictional examples only after an explicit authenticated action. */
final class SampleDataService {
    public function __construct(private RecordService $records) {
    }

    public function load(): array {
        $path = dirname(__DIR__, 2) . '/resources/sample-records.json';
        if (!is_file($path)) {
            throw new ApiException(503, 'sample_unavailable', 'This package does not contain sample data. You can create records normally.');
        }
        $rows = json_decode(file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);
        return $this->records->seed(isset($rows['records']) ? $rows['records'] : $rows);
    }
}
