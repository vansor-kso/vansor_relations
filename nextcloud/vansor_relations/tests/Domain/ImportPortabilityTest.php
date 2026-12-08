<?php
declare(strict_types=1);

use OCA\VansorRelations\Service\RecordService;

return [
    'native transfers strip server-local integration identities and retain user custom values' => static function (): void {
        // Exercise the real import boundary without constructing database or user services.
        $type = new ReflectionClass(RecordService::class);
        $service = $type->newInstanceWithoutConstructor();
        $prepare = $type->getMethod('importInput');
        $custom = ['deckSource' => 'deck:12:34', 'calendarSource' => 'calendar:events/old.ics', 'deckSourceNotes' => 'User note', 'budget' => 0, 'verified' => false];
        $source = ['kind' => 'task', 'ownerId' => 'foreign-user', 'data' => ['customFields' => $custom, 'assigneeId' => 'foreign-user', 'assigneeIds' => ['foreign-user']]];
        $imported = $prepare->invoke($service, $source, ['userId' => 'alice']);
        check($imported['data']['customFields'] === ['deckSourceNotes' => 'User note', 'budget' => 0, 'verified' => false], 'Transfer reused integration identities or lost user custom data.');
        check(!isset($imported['data']['assigneeId']) && !isset($imported['data']['assigneeIds']), 'Transfer reused source user assignments.');
        check($imported['ownerId'] === 'alice', 'Transfer preserved the source owner.');
        check($source['data']['customFields'] === $custom, 'Preparing an import modified the original record.');
        $document = $prepare->invoke($service, ['kind' => 'document', 'data' => ['fileId' => 42, 'customFields' => $custom]], ['userId' => 'alice']);
        check($document['data']['fileId'] === null && $document['data']['customFields']['sourceNextcloudFileId'] === 42, 'File portability metadata was lost.');
        check(!isset($document['data']['customFields']['deckSource']) && !isset($document['data']['customFields']['calendarSource']), 'A document transfer retained integration identities.');
    },
];
