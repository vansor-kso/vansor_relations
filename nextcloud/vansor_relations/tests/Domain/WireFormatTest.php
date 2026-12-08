<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\WireFormat;

return [
    'empty map fields keep JSON object shape in APIs and exports' => static function (): void {
        $source = record(['kind' => 'view', 'data' => ['customFields' => [], 'filters' => [], 'relatedIds' => []]]);
        foreach ([['record' => $source], ['records' => [$source]], ['items' => [$source]]] as $payload) {
            $json = json_encode(WireFormat::payload($payload), JSON_THROW_ON_ERROR);
            check(str_contains($json, '"customFields":{}'), 'Empty custom fields became a JSON array.');
            check(str_contains($json, '"filters":{}'), 'Empty filters became a JSON array.');
            check(str_contains($json, '"relatedIds":[]'), 'A list was incorrectly converted to an object.');
            check(str_contains($json, '"roles":[]'), 'Role list shape changed.');
        }
        check(is_array($source['data']['customFields']), 'Serialization mutated the internal record.');
        $json = json_encode(WireFormat::payload(['record' => record(['data' => []])]), JSON_THROW_ON_ERROR);
        check(str_contains($json, '"data":{}'), 'An empty record data object became a JSON array.');
    },
];
