<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Document requirements, live file presence and version-specific review are separate facts. */
final class DocumentChecklist {
    public const SECTIONS = [
        'funding' => ['label' => 'Funding', 'kinds' => ['funding']],
        'stakeholders' => ['label' => 'Stakeholders', 'kinds' => ['organization', 'person', 'site', 'relationship']],
        'products' => ['label' => 'Products & ideas', 'kinds' => ['initiative']],
        'work' => ['label' => 'Work', 'kinds' => ['task', 'interaction', 'opportunity', 'project', 'agreement', 'document', 'view', 'feedback']],
    ];
    public const CATEGORIES = [
        'supporting' => ['label' => 'Supporting documents', 'folderName' => 'SUPPORTING_DOCUMENTS'],
        'background' => ['label' => 'Background documents', 'folderName' => 'BACKGROUND_DOCUMENTS'],
        'proposal' => ['label' => 'Proposal & appendix', 'folderName' => 'PROPOSAL_AND_APPENDIX'],
    ];
    public const LIMIT = 100;
    public const FILE_LIMIT = 20;
    public const WORKFLOW_STATES = ['untouched', 'underway', 'done', 'blocked'];
    private const FIELDS = ['id', 'label', 'category', 'required', 'workflowState', 'expectedFileName', 'notes', 'fileIds', 'reviewedFiles'];
    private const MAX_FILE_ID = 9007199254740991;

    /** Resolve canonical record kinds; Map and Overview do not own duplicate roots. */
    public static function section(string $kind): string {
        foreach (self::SECTIONS as $key => $section) {
            if (in_array($kind, $section['kinds'], true)) { return $key; }
        }
        return 'work';
    }

    /** Validate bounded requirements while preserving stable identities through edits. */
    public static function normalize(mixed $value): array {
        if ($value === null) { return []; }
        self::list($value, self::LIMIT, 'documentChecklist');
        $seen = []; $result = [];
        foreach ($value as $index => $input) {
            $path = 'documentChecklist.' . $index;
            self::object($input, self::FIELDS, $path);
            $id = $input['id'] ?? null;
            if (!is_string($id) || preg_match('/^[A-Za-z0-9_-]{1,80}$/D', $id) !== 1 || isset($seen[$id])) {
                self::fail($path . '.id', 'Use a unique identifier of at most 80 letters, digits, hyphens or underscores.');
            }
            $seen[$id] = true;
            $category = $input['category'] ?? 'proposal';
            if (!is_string($category) || !array_key_exists($category, self::CATEGORIES)) {
                self::fail($path . '.category', 'Choose supporting, background or proposal.');
            }
            $required = $input['required'] ?? true;
            if (!is_bool($required)) { self::fail($path . '.required', 'Required must be true or false.'); }
            // Old requirements start untouched; changing progress never creates review evidence.
            $workflowState = array_key_exists('workflowState', $input) ? $input['workflowState'] : 'untouched';
            if (!is_string($workflowState) || !in_array($workflowState, self::WORKFLOW_STATES, true)) {
                self::fail($path . '.workflowState', 'Choose untouched, underway, done or blocked for preparation progress.');
            }
            $expectedFileName = self::text($input['expectedFileName'] ?? '', $path . '.expectedFileName', 240);
            if ($expectedFileName !== '' && (preg_match('~[\\\\/*?\x00-\x1f\x7f]~u', $expectedFileName) === 1 || in_array($expectedFileName, ['.', '..'], true))) {
                self::fail($path . '.expectedFileName', 'Use one exact filename without paths, wildcards or control characters.');
            }
            $fileIds = $input['fileIds'] ?? [];
            self::list($fileIds, self::FILE_LIMIT, $path . '.fileIds');
            $fileSeen = [];
            foreach ($fileIds as $fileIndex => $fileId) {
                self::fileId($fileId, $path . '.fileIds.' . $fileIndex);
                if (isset($fileSeen[$fileId])) { self::fail($path . '.fileIds', 'Each file ID must appear only once in this requirement.'); }
                $fileSeen[$fileId] = true;
            }
            $reviews = $input['reviewedFiles'] ?? [];
            self::list($reviews, self::FILE_LIMIT, $path . '.reviewedFiles');
            $reviewedFiles = []; $reviewSeen = [];
            foreach ($reviews as $reviewIndex => $review) {
                $reviewPath = $path . '.reviewedFiles.' . $reviewIndex;
                self::object($review, ['id', 'etag'], $reviewPath);
                $fileId = self::fileId($review['id'] ?? null, $reviewPath . '.id');
                if (isset($reviewSeen[$fileId])) { self::fail($reviewPath . '.id', 'Review each file ID only once in this requirement.'); }
                $reviewSeen[$fileId] = true;
                $etag = self::text($review['etag'] ?? null, $reviewPath . '.etag', 200, true);
                if (preg_match('/[\x00-\x1f\x7f]/u', $etag) === 1) { self::fail($reviewPath . '.etag', 'Use the current file version without control characters.'); }
                $reviewedFiles[] = ['id' => $fileId, 'etag' => $etag];
            }
            $result[] = ['id' => $id, 'label' => self::text($input['label'] ?? null, $path . '.label', 180, true),
                'category' => $category, 'required' => $required, 'workflowState' => $workflowState, 'expectedFileName' => $expectedFileName,
                'notes' => self::text($input['notes'] ?? '', $path . '.notes', 4000), 'fileIds' => $fileIds, 'reviewedFiles' => $reviewedFiles];
        }
        return $result;
    }

    /** A transfer preserves requirements, never another server's Files IDs or review evidence. */
    public static function forImport(mixed $value): array {
        return array_map(static fn(array $item): array => array_replace($item, ['fileIds' => [], 'reviewedFiles' => []]), self::normalize($value));
    }

    /** New or changed requirements cannot inherit review, even in a direct API update. */
    public static function reconcile(mixed $value, mixed $previousValue = []): array {
        $previous = array_column(self::normalize($previousValue), null, 'id');
        return array_map(static function (array $item) use ($previous): array {
            $saved = $previous[$item['id']] ?? null;
            if ($saved === null || self::reviewScope($saved) !== self::reviewScope($item)) { $item['reviewedFiles'] = []; }
            return $item;
        }, self::normalize($value));
    }

    /** Labels, instructions and selected files form the scope of a human review. */
    private static function reviewScope(array $item): array {
        $fileIds = $item['fileIds']; sort($fileIds, SORT_NUMERIC);
        return [$item['label'], $item['category'], $item['required'], mb_strtolower($item['expectedFileName'], 'UTF-8'), $item['notes'], $fileIds];
    }

    /**
     * Resolve requirements against a flat, permission-checked Files listing.
     * Explicit IDs take precedence over the name, and every ID must be in the category.
     * Inaccessible or incomplete listings never establish submission readiness.
     */
    public static function evaluate(array $checklist, array $files, bool $accessible = true, bool $complete = true): array {
        $items = self::normalize($checklist);
        $known = $accessible && $complete;
        $categories = array_fill_keys(array_keys(self::CATEGORIES), []);
        if ($known) {
            foreach ($files as $file) {
                if (!is_array($file) || !isset($file['id'], $file['name'], $file['category'])
                    || !is_int($file['id']) || $file['id'] <= 0 || $file['id'] > self::MAX_FILE_ID
                    || !is_string($file['name']) || !is_string($file['category']) || !array_key_exists($file['category'], $categories)
                    || ($file['type'] ?? null) === 'folder' || ($file['mimeType'] ?? null) === 'httpd/unix-directory') { continue; }
                if (!isset($categories[$file['category']][$file['id']])) { $categories[$file['category']][$file['id']] = $file; }
            }
        }
        $rows = [];
        foreach ($items as $item) {
            $categoryFiles = $categories[$item['category']];
            $linked = count($item['fileIds']) > 0 || $item['expectedFileName'] !== '';
            $matchedFiles = []; $missingFileIds = [];
            if ($known) {
                if ($item['fileIds']) {
                    foreach ($item['fileIds'] as $id) {
                        if (isset($categoryFiles[$id])) { $matchedFiles[] = $categoryFiles[$id]; }
                        else { $missingFileIds[] = $id; }
                    }
                } elseif ($item['expectedFileName'] !== '') {
                    $expected = mb_strtolower($item['expectedFileName'], 'UTF-8');
                    foreach ($categoryFiles as $file) {
                        if (mb_strtolower($file['name'], 'UTF-8') === $expected) { $matchedFiles[] = $file; }
                    }
                }
            }
            $present = $known ? $linked && count($matchedFiles) > 0 && count($missingFileIds) === 0 : null;
            $reviewed = $known ? $present : null;
            if ($present) {
                foreach ($matchedFiles as $file) {
                    $hasReview = false;
                    if (is_string($file['etag'] ?? null) && $file['etag'] !== '') {
                        foreach ($item['reviewedFiles'] as $review) {
                            if ($review['id'] === $file['id'] && $review['etag'] === $file['etag']) { $hasReview = true; break; }
                        }
                    }
                    if (!$hasReview) { $reviewed = false; break; }
                }
            }
            $status = !$known ? 'unknown' : (!$linked ? 'unlinked' : (!$present ? 'missing' : ($reviewed ? 'reviewed' : 'present')));
            $rows[] = $item + ['files' => $matchedFiles, 'matchedFiles' => $matchedFiles, 'missingFileIds' => $missingFileIds,
                'present' => $present, 'reviewed' => $reviewed, 'status' => $status];
        }
        $requiredRows = array_values(array_filter($rows, static fn(array $row): bool => $row['required']));
        $requiredTotal = count($requiredRows);
        $presentRequired = $known ? count(array_filter($requiredRows, static fn(array $row): bool => $row['present'])) : null;
        $reviewedRequired = $known ? count(array_filter($requiredRows, static fn(array $row): bool => $row['reviewed'])) : null;
        return ['total' => count($rows), 'known' => $known, 'accessible' => $accessible, 'complete' => $complete,
            'requiredTotal' => $requiredTotal, 'presentRequired' => $presentRequired, 'reviewedRequired' => $reviewedRequired,
            'percentPresent' => $known && $requiredTotal ? (int)round($presentRequired / $requiredTotal * 100) : null,
            'percentReviewed' => $known && $requiredTotal ? (int)round($reviewedRequired / $requiredTotal * 100) : null,
            'readyForReview' => $known && $requiredTotal > 0 && $presentRequired === $requiredTotal,
            'readyToSubmit' => $known && $requiredTotal > 0 && $reviewedRequired === $requiredTotal,
            'missing' => $known ? array_values(array_filter($requiredRows, static fn(array $row): bool => !$row['present'])) : [],
            'unreviewed' => $known ? array_values(array_filter($requiredRows, static fn(array $row): bool => $row['present'] && !$row['reviewed'])) : [],
            'rows' => $rows];
    }

    private static function object(mixed $value, array $allowed, string $path): void {
        if (!is_array($value) || array_is_list($value) || array_diff(array_keys($value), $allowed)) {
            self::fail($path, 'Use only the supported fields for this entry.');
        }
    }

    private static function list(mixed $value, int $maximum, string $path): void {
        if (!is_array($value) || !array_is_list($value) || count($value) > $maximum) { self::fail($path, "Use a list of at most $maximum entries."); }
    }

    private static function text(mixed $value, string $path, int $maximum, bool $required = false): string {
        if (!is_string($value) || !mb_check_encoding($value, 'UTF-8') || mb_strlen($value, 'UTF-8') > $maximum || str_contains($value, "\0")) {
            self::fail($path, "Enter text of at most $maximum characters.");
        }
        // Match JavaScript trim, including Unicode separators and the byte-order mark.
        $result = preg_replace('/^[\p{Z}\x{0009}-\x{000D}\x{FEFF}]+|[\p{Z}\x{0009}-\x{000D}\x{FEFF}]+$/u', '', $value);
        if ($required && $result === '') { self::fail($path, 'Give this entry a name.'); }
        return $result;
    }

    private static function fileId(mixed $value, string $path): int {
        if (!is_int($value) || $value <= 0 || $value > self::MAX_FILE_ID) { self::fail($path, 'Use a positive Nextcloud file ID, not a path or URL.'); }
        return $value;
    }

    private static function fail(string $field, string $message): never {
        throw new ApiException(422, 'validation_failed', $message, ['field' => 'data.' . $field]);
    }
}
