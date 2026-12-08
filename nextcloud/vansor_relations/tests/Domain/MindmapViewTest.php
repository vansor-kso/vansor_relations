<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\MindmapView;
use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Domain\References;

return [
    'named mindmaps preserve canonical references and scoped defaults' => static function (): void {
        $input = ['kind' => 'view', 'name' => 'Example group one', 'data' => ['viewType' => 'stakeholder-mindmap', 'relatedIds' => ['group-one', 'alice', 'group-one']]];
        $saved = (new RecordValidator())->normalize($input, 'w1', 'alice', members());
        check($saved['data']['relatedIds'] === ['group-one', 'alice'], 'Selected stakeholders changed.');
        check($saved['data']['filters'] === ['mindmapDepth' => 0], 'Default selection broadened.');
        check(count(References::extract($saved)) === 2, 'Membership escaped normal access checks.');
        $remapped = References::remap($saved, ['group-one' => 'new-org', 'alice' => 'new-person']);
        check($remapped['data']['relatedIds'] === ['new-org', 'new-person'], 'Portable import did not remap membership.');
    },
    'named mindmap membership and depth are bounded on native writes' => static function (): void {
        foreach ([['relatedIds' => []], ['relatedIds' => ['']], ['relatedIds' => [17]], ['relatedIds' => [str_repeat('x', 65)]], ['relatedIds' => array_fill(0, 101, 'a')],
            ['relatedIds' => ['a'], 'filters' => ['mindmapDepth' => 3]], ['relatedIds' => ['a'], 'filters' => ['mindmapDepth' => '1']],
            ['relatedIds' => ['a'], 'filters' => ['mindmapDepth' => 1, 'hiddenIds' => ['private']]]] as $data) {
            rejects(static fn() => MindmapView::normalize($data), 422, 'validation_failed');
        }
    },
    'native named views allow only explicit bounded connection expansion' => static function (): void {
        $validator = new RecordValidator();
        foreach ([0, 1, 2] as $depth) {
            $saved = $validator->normalize(['kind' => 'view', 'name' => 'Example group two', 'data' => ['viewType' => 'stakeholder-mindmap', 'relatedIds' => ['group-two'], 'filters' => ['mindmapDepth' => $depth]]], 'w1', 'alice', members());
            check($saved['data']['filters']['mindmapDepth'] === $depth, 'The saved neighbourhood changed.');
        }
        rejects(static fn() => $validator->normalize(['kind' => 'view', 'name' => 'Invalid', 'data' => ['viewType' => 'stakeholder-mindmap', 'relatedIds' => ['group-two'], 'filters' => ['mindmapDepth' => 99]]], 'w1', 'alice', members()), 422, 'validation_failed');
    },
];
