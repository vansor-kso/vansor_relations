<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\DetailedFields;
use OCA\VansorRelations\Domain\DocumentChecklist;
use OCA\VansorRelations\Domain\RecordValidator;

/** Small fixtures keep domain tests independent of a live Files server. */
function documentRequirement(array $overrides = []): array {
    return array_replace(['id' => 'proposal', 'label' => 'Final proposal', 'category' => 'proposal', 'required' => true, 'workflowState' => 'untouched',
        'expectedFileName' => 'Proposal.pdf', 'notes' => '', 'fileIds' => [], 'reviewedFiles' => []], $overrides);
}
function documentFile(array $overrides = []): array {
    return array_replace(['id' => 17, 'name' => 'Proposal.pdf', 'category' => 'proposal', 'etag' => 'version-one',
        'url' => '/f/17', 'mimeType' => 'application/pdf', 'size' => 1024], $overrides);
}

return [
    'explicit document workflow is independent of files and version review and accepts old records' => static function (): void {
        $legacy = documentRequirement(); unset($legacy['workflowState']);
        check(DocumentChecklist::normalize([$legacy])[0]['workflowState'] === 'untouched', 'Legacy progress must default to untouched.');
        foreach (DocumentChecklist::WORKFLOW_STATES as $state) {
            $item = documentRequirement(['workflowState' => $state]);
            $missing = DocumentChecklist::evaluate([$item], []);
            check($missing['rows'][0]['workflowState'] === $state && $missing['rows'][0]['status'] === 'missing', 'File absence changed the selected workflow.');
            $present = DocumentChecklist::evaluate([$item], [documentFile()]);
            check($present['rows'][0]['workflowState'] === $state && $present['rows'][0]['status'] === 'present' && !$present['readyToSubmit'], 'Workflow progress invented review evidence.');
            $unknown = DocumentChecklist::evaluate([$item], [documentFile()], false, false);
            check($unknown['rows'][0]['workflowState'] === $state && $unknown['rows'][0]['status'] === 'unknown' && $unknown['rows'][0]['files'] === [], 'Unavailable Files changed progress or disclosed files.');
        }
        foreach ([null, true, 1, [], ['done'], '', 'green', 'reviewed', 'Done', '__proto__'] as $invalid) {
            rejects(static fn() => DocumentChecklist::normalize([documentRequirement(['workflowState' => $invalid])]), 422, 'validation_failed');
        }
    },
    'document progress edits preserve reviews but imports clear their local evidence' => static function (): void {
        $proof = [['id' => 17, 'etag' => 'version-one']];
        $previous = documentRequirement(['workflowState' => 'underway', 'fileIds' => [17], 'reviewedFiles' => $proof]);
        foreach (DocumentChecklist::WORKFLOW_STATES as $state) {
            $changed = array_replace($previous, ['workflowState' => $state]);
            $saved = DocumentChecklist::reconcile([$changed], [$previous]);
            check($saved[0]['workflowState'] === $state && $saved[0]['reviewedFiles'] === $proof, 'Progress changed review evidence.');
            $imported = DocumentChecklist::forImport($saved);
            check($imported[0]['workflowState'] === $state && $imported[0]['fileIds'] === [] && $imported[0]['reviewedFiles'] === [], 'Import lost progress or retained local proof.');
            check(!DocumentChecklist::evaluate($imported, [documentFile()])['readyToSubmit'], 'Imported progress counted as review.');
        }
        $record = (new RecordValidator())->normalize(['kind' => 'funding', 'name' => 'Example fund', 'data' => ['documentChecklist' => [array_replace($previous, ['workflowState' => 'done'])]]], 'w1', 'alice', members());
        check($record['data']['documentChecklist'][0]['workflowState'] === 'done' && $record['data']['documentChecklist'][0]['reviewedFiles'] === [], 'A new completed workflow inherited approval.');
    },
    'document sections cover every record kind with stable folder categories' => static function (): void {
        $kinds = [];
        foreach (DocumentChecklist::SECTIONS as $key => $section) {
            foreach ($section['kinds'] as $kind) {
                check(DocumentChecklist::section($kind) === $key, 'Record kind uses a different section.');
                $kinds[] = $kind;
            }
        }
        $expected = RecordValidator::KINDS;
        sort($kinds); sort($expected);
        check($kinds === $expected, 'A record kind is missing or belongs to two document sections.');
        check(array_column(DocumentChecklist::CATEGORIES, 'folderName') === ['SUPPORTING_DOCUMENTS', 'BACKGROUND_DOCUMENTS', 'PROPOSAL_AND_APPENDIX'], 'Category folder names changed.');
    },
    'document requirements normalize without mutating input or changing stable identities' => static function (): void {
        $input = [['id' => 'registration', 'label' => "\u{FEFF}  Registration  \u{00A0}", 'category' => 'supporting', 'required' => false, 'notes' => "Two\nlines"], documentRequirement()];
        $before = $input;
        $normalized = DocumentChecklist::normalize($input);
        check($input === $before, 'Normalization changed the input.');
        check($normalized[0]['label'] === 'Registration' && $normalized[0]['required'] === false && $normalized[0]['notes'] === "Two\nlines", 'Requirement detail was lost.');
        check($normalized[0]['expectedFileName'] === '' && $normalized[0]['fileIds'] === [], 'Missing links were invented.');
        check(DocumentChecklist::normalize($normalized) === $normalized, 'Normalization changed a saved identity.');
        check(array_column(DocumentChecklist::normalize(array_reverse($normalized)), 'id') === ['proposal', 'registration'], 'Reordering changed identities.');
        check(DocumentChecklist::normalize(null) === [], 'Null checklist must be empty.');
    },
    'document checklist validation rejects paths wildcards fake completion and invalid file evidence' => static function (): void {
        foreach ([['id' => ''], ['id' => 'bad/id'], ['id' => "id\n"], ['id' => str_repeat('x', 81)], ['label' => ''], ['label' => str_repeat('x', 181)],
            ['notes' => str_repeat('x', 4001)], ['category' => 'SUPPORTING_DOCUMENTS'], ['category' => []], ['category' => ['proposal']], ['required' => 'true'],
            ['expectedFileName' => '../Proposal.pdf'], ['expectedFileName' => 'folder\\Proposal.pdf'], ['expectedFileName' => '*.pdf'], ['expectedFileName' => '?.pdf'],
            ['expectedFileName' => '.'], ['expectedFileName' => '..'], ['expectedFileName' => "file\n.pdf"], ['expectedFileName' => str_repeat('x', 241)],
            ['fileIds' => [0]], ['fileIds' => [-1]], ['fileIds' => [1.5]], ['fileIds' => ['17']], ['fileIds' => [9007199254740992]], ['fileIds' => [17, 17]], ['fileIds' => range(1, 21)],
            ['reviewedFiles' => [['id' => 17, 'etag' => '']]], ['reviewedFiles' => [['id' => 17, 'etag' => 'v1'], ['id' => 17, 'etag' => 'v2']]],
            ['reviewedFiles' => [['id' => 17, 'etag' => "a\nb"]]], ['reviewedFiles' => [['id' => 17, 'etag' => 'v1', 'approved' => true]]],
            ['done' => true], ['folderId' => 99],
        ] as $invalid) {
            rejects(static fn() => DocumentChecklist::normalize([documentRequirement($invalid)]), 422, 'validation_failed');
        }
        foreach ([false, ['invalid' => []], [null], [[]], [documentRequirement(), documentRequirement()]] as $invalid) {
            rejects(static fn() => DocumentChecklist::normalize($invalid), 422, 'validation_failed');
        }
        $tooMany = array_map(static fn(int $index): array => documentRequirement(['id' => 'r-' . $index]), range(1, 101));
        rejects(static fn() => DocumentChecklist::normalize($tooMany), 422, 'validation_failed');
    },
    'document presence uses exact names and category while unlinked requirements remain incomplete' => static function (): void {
        $items = [documentRequirement(), documentRequirement(['id' => 'unlinked', 'expectedFileName' => '']),
            documentRequirement(['id' => 'optional', 'required' => false, 'expectedFileName' => 'Optional.pdf'])];
        $result = DocumentChecklist::evaluate($items, [documentFile(['name' => 'PROPOSAL.PDF']), documentFile(['id' => 18, 'name' => 'Optional.pdf', 'category' => 'background'])]);
        check($result['requiredTotal'] === 2 && $result['presentRequired'] === 1 && $result['percentPresent'] === 50, 'Presence denominator includes an optional item or misses a matching file.');
        check($result['reviewedRequired'] === 0 && !$result['readyToSubmit'], 'Upload was treated as review.');
        check(array_column($result['rows'], 'status') === ['present', 'unlinked', 'missing'], 'Row statuses do not reflect current evidence.');
        check(array_column($result['missing'], 'id') === ['unlinked'] && array_column($result['unreviewed'], 'id') === ['proposal'], 'Missing and unreviewed obligations were not separated.');
        check(DocumentChecklist::evaluate([documentRequirement()], [documentFile(['name' => 'Proposal.pdf.backup'])])['presentRequired'] === 0, 'A partial filename matched.');
    },
    'explicit document IDs all need to exist in the category and take precedence over names' => static function (): void {
        $item = documentRequirement(['fileIds' => [17, 18]]);
        $result = DocumentChecklist::evaluate([$item], [documentFile(), documentFile(['id' => 18, 'category' => 'supporting']), documentFile(['id' => 19])]);
        check($result['presentRequired'] === 0 && $result['rows'][0]['missingFileIds'] === [18], 'A same-name or moved file replaced an explicit ID.');
        check(count($result['rows'][0]['matchedFiles']) === 1, 'Wrong category files were returned.');
        $complete = DocumentChecklist::evaluate([$item], [documentFile(['name' => 'Renamed.pdf']), documentFile(['id' => 18, 'name' => 'Budget.xlsx'])]);
        check($complete['readyForReview'] && !$complete['readyToSubmit'], 'Explicit files cannot be reviewed or were automatically approved.');
    },
    'document review requires current etags and is invalidated by changed or missing files' => static function (): void {
        $item = documentRequirement(['fileIds' => [17, 18], 'reviewedFiles' => [['id' => 17, 'etag' => 'version-one'], ['id' => 18, 'etag' => 'budget-one']]]);
        $files = [documentFile(), documentFile(['id' => 18, 'name' => 'Budget.xlsx', 'etag' => 'budget-one'])];
        check(DocumentChecklist::evaluate([$item], $files)['readyToSubmit'], 'Matching versions did not preserve human review.');
        $changed = DocumentChecklist::evaluate([$item], [$files[0], array_replace($files[1], ['etag' => 'budget-two'])]);
        check($changed['percentPresent'] === 100 && $changed['percentReviewed'] === 0 && $changed['readyForReview'] && !$changed['readyToSubmit'], 'An edited file retained review.');
        check(DocumentChecklist::evaluate([$item], [$files[0]])['rows'][0]['status'] === 'missing', 'Deleted file retained presence.');
        check(!DocumentChecklist::evaluate([documentRequirement(['reviewedFiles' => [['id' => 17, 'etag' => 'version-one']]])], [documentFile(['etag' => ''])])['readyToSubmit'], 'Unknown version passed review.');
    },
    'folder entries duplicate nodes and ambiguous same-name files never falsely complete review' => static function (): void {
        $item = documentRequirement(['reviewedFiles' => [['id' => 17, 'etag' => 'version-one']]]);
        check(count(DocumentChecklist::evaluate([$item], [documentFile(), documentFile()])['rows'][0]['files']) === 1, 'Repeated node inflated matched files.');
        $multiple = DocumentChecklist::evaluate([$item], [documentFile(), documentFile(['id' => 18, 'name' => 'PROPOSAL.PDF'])]);
        check($multiple['readyForReview'] && !$multiple['readyToSubmit'], 'A second same-name file bypassed review.');
        check(DocumentChecklist::evaluate([$item], [documentFile(['type' => 'folder'])])['presentRequired'] === 0, 'Folder was counted as a document.');
        check(DocumentChecklist::evaluate([$item], [documentFile(['mimeType' => 'httpd/unix-directory'])])['presentRequired'] === 0, 'Directory MIME type was counted as a document.');
    },
    'empty or optional document checklists cannot claim submission readiness' => static function (): void {
        foreach ([[], [documentRequirement(['required' => false])]] as $items) {
            $result = DocumentChecklist::evaluate($items, [documentFile()]);
            check($result['requiredTotal'] === 0 && $result['percentPresent'] === null && $result['percentReviewed'] === null, 'No required checklist must remain unassessed.');
            check(!$result['readyForReview'] && !$result['readyToSubmit'], 'An empty checklist claimed readiness.');
        }
        $items = [documentRequirement(['reviewedFiles' => [['id' => 17, 'etag' => 'version-one']]]), documentRequirement(['id' => 'optional', 'required' => false, 'expectedFileName' => 'Later.pdf'])];
        $result = DocumentChecklist::evaluate($items, [documentFile()]);
        check($result['readyToSubmit'] && $result['missing'] === [], 'Missing optional documents blocked required readiness.');
    },
    'inaccessible or incomplete Files listings remain unknown and disclose no matching file metadata' => static function (): void {
        foreach ([[false, true], [true, false], [false, false]] as [$accessible, $complete]) {
            $result = DocumentChecklist::evaluate([documentRequirement(['reviewedFiles' => [['id' => 17, 'etag' => 'version-one']]])], [documentFile()], $accessible, $complete);
            check(!$result['known'] && !$result['readyForReview'] && !$result['readyToSubmit'], 'Unknown Files access claimed readiness.');
            foreach (['presentRequired', 'reviewedRequired', 'percentPresent', 'percentReviewed'] as $key) { check($result[$key] === null, 'Unknown progress was reported as known.'); }
            check($result['rows'][0]['status'] === 'unknown' && $result['rows'][0]['present'] === null && $result['rows'][0]['reviewed'] === null, 'Unknown row has definite evidence.');
            check($result['rows'][0]['files'] === [] && $result['missing'] === [] && $result['unreviewed'] === [], 'Unknown listing exposed matching files or asserted missing items.');
        }
    },
    'document requirements work on every kind and retain the record payload limit' => static function (): void {
        foreach (RecordValidator::KINDS as $kind) {
            $data = ['documentChecklist' => [documentRequirement()], 'unrelated' => 'Leave for the normal validator'];
            $result = DetailedFields::extract($kind, $data);
            check($result['documentChecklist'] === [documentRequirement()], 'Checklist was dropped on ' . $kind);
            check($data === ['unrelated' => 'Leave for the normal validator'], 'Extraction consumed another field.');
        }
        $record = (new RecordValidator())->normalize(['kind' => 'funding', 'name' => 'Example fund', 'data' => ['documentChecklist' => [documentRequirement()]]], 'w1', 'alice', members());
        check($record['data']['documentChecklist'] === [documentRequirement()], 'Canonical validation dropped checklist requirements.');
        $large = array_map(static fn(int $index): array => documentRequirement(['id' => 'r' . $index, 'notes' => str_repeat('x', 4000)]), range(1, 40));
        rejects(static fn() => (new RecordValidator())->normalize(['kind' => 'funding', 'name' => 'Oversized', 'data' => ['documentChecklist' => $large]], 'w1', 'alice', members()), 422, 'validation_failed');
    },
    'document transfer preserves instructions but resets local file IDs and review evidence' => static function (): void {
        $input = [documentRequirement(['fileIds' => [17], 'reviewedFiles' => [['id' => 17, 'etag' => 'version-one']], 'notes' => 'Keep these instructions', 'required' => false])];
        $before = $input;
        $expected = [array_replace($input[0], ['fileIds' => [], 'reviewedFiles' => []])];
        check(DocumentChecklist::forImport($input) === $expected, 'Transfer lost instructions or preserved server-local identities.');
        check($input === $before, 'Transfer changed the source checklist.');
        check(!DocumentChecklist::evaluate($expected, [documentFile()])['readyToSubmit'], 'An imported requirement became reviewed on another server.');
        check(DocumentChecklist::forImport(null) === [], 'Empty transfer is not empty.');
    },
    'agent API edits invalidate old document reviews whenever requirement scope changes' => static function (): void {
        $reviewed = documentRequirement(['fileIds' => [17, 18], 'notes' => 'Check the signed final version',
            'reviewedFiles' => [['id' => 17, 'etag' => 'version-one'], ['id' => 18, 'etag' => 'budget-one']]]);
        $validator = new RecordValidator();
        $created = $validator->normalize(['kind' => 'funding', 'name' => 'Example fund', 'data' => ['documentChecklist' => [$reviewed]]], 'w1', 'alice', members());
        check($created['data']['documentChecklist'][0]['reviewedFiles'] === [], 'New record arrived already reviewed.');
        $previous = record(['kind' => 'funding', 'data' => ['documentChecklist' => [$reviewed]]]);
        foreach ([['id' => 'new-requirement'], ['label' => 'Updated final proposal'], ['category' => 'supporting'], ['required' => false],
            ['expectedFileName' => 'Revised-proposal.pdf'], ['notes' => 'Now check a signature from every partner'], ['fileIds' => [17]]] as $patch) {
            $input = array_replace($previous, ['data' => ['documentChecklist' => [array_replace($reviewed, $patch)]]]);
            $saved = $validator->normalize($input, 'w1', 'alice', members(), $previous);
            check($saved['data']['documentChecklist'][0]['reviewedFiles'] === [], 'Changed requirement inherited old proof: ' . json_encode($patch));
        }
        check($previous['data']['documentChecklist'][0]['reviewedFiles'] === $reviewed['reviewedFiles'], 'Reconciliation mutated the previous record.');
    },
    'same-scope document review can be saved cleared and reordered without inventing approvals' => static function (): void {
        $item = documentRequirement(['fileIds' => [17, 18]]);
        $reviews = [['id' => 17, 'etag' => 'version-one'], ['id' => 18, 'etag' => 'budget-one']];
        $reviewed = array_replace($item, ['reviewedFiles' => $reviews]);
        check(DocumentChecklist::reconcile([$reviewed], [$item])[0]['reviewedFiles'] === $reviews, 'Explicit review was blocked.');
        $reordered = array_replace($reviewed, ['label' => '  Final proposal ', 'expectedFileName' => 'PROPOSAL.PDF', 'fileIds' => [18, 17]]);
        check(DocumentChecklist::reconcile([$reordered], [$reviewed])[0]['reviewedFiles'] === $reviews, 'Harmless order or filename case invalidated review.');
        check(DocumentChecklist::reconcile([$item], [$reviewed])[0]['reviewedFiles'] === [], 'Review could not be cleared.');
        check(DocumentChecklist::reconcile([$reviewed])[0]['reviewedFiles'] === [], 'New requirement inherited review.');
        $previous = record(['kind' => 'funding', 'data' => ['documentChecklist' => [$item]]]);
        $input = array_replace($previous, ['data' => ['documentChecklist' => [$reviewed]]]);
        $saved = (new RecordValidator())->normalize($input, 'w1', 'alice', members(), $previous);
        check($saved['data']['documentChecklist'][0]['reviewedFiles'] === $reviews, 'Canonical validator blocked explicit same-scope review.');
    },
];
