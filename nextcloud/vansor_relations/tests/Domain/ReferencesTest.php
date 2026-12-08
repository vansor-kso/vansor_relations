<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\References;

return [
    'reference remapping never rewrites incidental description text' => static function (): void {
        $r = record(['kind' => 'person', 'data' => ['organizationId' => 'old', 'relatedIds' => ['old', 'other'], 'description' => 'old']]);
        $result = References::remap($r, ['old' => 'new']);
        check($result['data']['organizationId'] === 'new', 'Direct reference was not remapped.');
        check($result['data']['relatedIds'] === ['new', 'other'], 'Related references were not remapped.');
        check($result['data']['description'] === 'old', 'Incidental text was modified.');
        check(References::extract($r)[0]['kind'] === 'organization', 'Reference kind validation was lost.');
    },
];
