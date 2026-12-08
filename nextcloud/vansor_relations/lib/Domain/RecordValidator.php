<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Validates the typed payload before access checks and transactional persistence. */
final class RecordValidator {
    public const KINDS = ['organization', 'person', 'site', 'task', 'interaction', 'opportunity', 'project', 'agreement', 'document', 'relationship', 'view', 'feedback', 'funding', 'initiative'];
    private const PRIORITIES = ['critical', 'high', 'normal', 'low'];
    private const DATA_FIELDS = [
        'organization' => ['industry', 'website', 'email', 'phone', 'legalName', 'registrationId', 'vatNumber', 'region', 'technologies', 'sourceUrl', 'verifiedAt'],
        'person' => ['firstName', 'lastName', 'jobTitle', 'organizationId', 'email', 'phone', 'preferredChannel', 'language', 'timezone', 'consentNotes'],
        'site' => ['organizationId', 'personId', 'address', 'city', 'country', 'region', 'latitude', 'longitude', 'locationType', 'precision', 'verifiedAt'],
        'task' => ['relatedId', 'dueAt', 'startAt', 'endAt', 'completedAt', 'assigneeId', 'assigneeIds', 'assigneeName'],
        'interaction' => ['occurredAt', 'channel', 'completed', 'summary', 'outcome', 'nextStep'],
        'opportunity' => ['organizationId', 'stage', 'amount', 'currency', 'probability', 'expectedCloseAt', 'nextStep', 'lossReason'],
        'project' => ['startAt', 'endAt', 'milestones'],
        'agreement' => ['organizationId', 'agreementType', 'startAt', 'endAt', 'noticeDays', 'renewalAt', 'amount', 'currency', 'documentId'],
        'document' => ['fileId', 'url', 'documentType', 'expiresAt'],
        'relationship' => ['sourceId', 'targetId', 'relationshipType', 'startAt', 'endAt', 'influence'],
        'view' => ['filters', 'mapBounds', 'viewType'],
        'feedback' => ['screen', 'severity', 'resolved'],
        'funding' => ['organizationId', 'deadlines', 'applications', 'partnerNeeds', 'partnerAssignments'],
        'initiative' => ['relatedId', 'priorityRatings'],
    ];

    /** Return a canonical record; derived and immutable fields come from the server. */
    public function normalize(array $input, string $workspaceId, string $userId, array $members, ?array $existing = null, ?string $trustedId = null): array {
        $kind = $this->text($input['kind'] ?? '', 'kind', 32, true);
        if (!in_array($kind, self::KINDS, true)) {
            $this->fail('Choose a supported record kind.', 'kind');
        }
        if ($existing !== null && $existing['kind'] !== $kind) {
            $this->fail('The kind of an existing record cannot change.', 'kind');
        }
        $memberIds = array_column($members, 'userId');
        $ownerId = $this->text($input['ownerId'] ?? $existing['ownerId'] ?? $userId, 'ownerId', 64, true);
        if (!in_array($ownerId, $memberIds, true) && ($existing['ownerId'] ?? null) !== $ownerId) {
            $this->fail('Choose an owner who belongs to this workspace.', 'ownerId');
        }
        $visibility = $input['visibility'] ?? 'workspace';
        $this->choice($visibility, ['workspace', 'restricted'], 'visibility');
        $allowed = $this->strings($input['allowedUserIds'] ?? [], 'allowedUserIds', 250, 64);
        foreach ($allowed as $allowedId) {
            if (!in_array($allowedId, $memberIds, true)) {
                $this->fail('Every access recipient must belong to this workspace.', 'allowedUserIds');
            }
        }
        sort($allowed);
        $priority = $input['priority'] ?? 'normal';
        $this->choice($priority, self::PRIORITIES, 'priority');
        $data = $input['data'] ?? [];
        if (!is_array($data) || ($data !== [] && array_is_list($data))) {
            $this->fail('Record data must be an object.', 'data');
        }
        $status = $this->text($input['status'] ?? (in_array($kind, ['task', 'opportunity', 'feedback'], true) ? 'open' : 'active'), 'status', 32, true);
        $data = $this->validateData($kind, $data, $status, $memberIds);
        if (array_key_exists('documentChecklist', $data)) {
            $data['documentChecklist'] = DocumentChecklist::reconcile($data['documentChecklist'], $existing['data']['documentChecklist'] ?? []);
        }
        $owner = current(array_filter($members, static fn(array $member): bool => $member['userId'] === $ownerId));
        return [
            'id' => $existing['id'] ?? $trustedId ?? Ids::uuid(),
            'workspaceId' => $workspaceId,
            'kind' => $kind,
            'name' => $this->text($input['name'] ?? '', 'name', 255, true),
            'roles' => $this->strings($input['roles'] ?? [], 'roles', 40, 80),
            'status' => $status,
            'priority' => $priority,
            'ownerId' => $ownerId,
            'ownerName' => $owner['displayName'] ?? (($existing['ownerId'] ?? null) === $ownerId ? ($existing['ownerName'] ?? $ownerId) : $ownerId),
            'visibility' => $visibility,
            'allowedUserIds' => $allowed,
            'tags' => $this->strings($input['tags'] ?? [], 'tags', 80, 100),
            'data' => $data,
            'revision' => $existing === null ? 1 : $existing['revision'] + 1,
            'createdAt' => $existing['createdAt'] ?? Ids::now(),
            'updatedAt' => Ids::now(),
            'deletedAt' => $existing['deletedAt'] ?? null,
        ];
    }

    /** Settings have a small allow-list; arbitrary outbound providers are excluded. */
    public function settings(array $input, array $existing = []): array {
        $settings = array_merge([
            'roles' => ['Customer', 'Prospect', 'Partner', 'Supplier', 'Investor', 'Shareholder', 'Research', 'Funder', 'Advisor', 'Authority', 'Other'],
            'staleDays' => 60,
            'defaultCurrency' => 'EUR',
            'customFields' => [],
            'priorityWeights' => PriorityWeights::DEFAULTS,
            'productPriorityRubric' => null,
            'fundingReminders' => FundingReminders::DEFAULTS,
            'branding' => ['companyName' => '', 'logo' => null],
            'locale' => 'en',
        ], $existing);
        if (array_key_exists('priorityWeights', $input) && !array_key_exists('productPriorityRubric', $input) && $settings['productPriorityRubric'] === null) {
            $settings['productPriorityRubric'] = ProductPriorityRubric::fromLegacyWeights($settings['priorityWeights']);
        }
        foreach ($input as $key => $value) {
            switch ($key) {
                case 'roles':
                    $settings[$key] = $this->strings($value, $key, 40, 80);
                    break;
                case 'staleDays':
                    if (!is_int($value) || $value < 1 || $value > 3650) {
                        $this->fail('Stale-contact days must be between 1 and 3650.', $key);
                    }
                    $settings[$key] = $value;
                    break;
                case 'defaultCurrency':
                    if (!is_string($value) || preg_match('/^[A-Z]{3}$/', $value) !== 1) {
                        $this->fail('Use a three-letter uppercase currency code.', $key);
                    }
                    $settings[$key] = $value;
                    break;
                case 'locale':
                    $this->choice($value, ['en', 'da'], $key);
                    $settings[$key] = $value;
                    break;
                case 'priorityWeights':
                    $settings[$key] = PriorityWeights::normalize($value);
                    break;
                case 'productPriorityRubric':
                    $settings[$key] = ProductPriorityRubric::normalize($value);
                    break;
                case 'fundingReminders':
                    $settings[$key] = FundingReminders::normalize($value);
                    break;
                case 'branding':
                    $settings[$key] = WorkspaceBranding::normalize($value);
                    break;
                case 'customFields':
                    if (!is_array($value) || !array_is_list($value) || count($value) > 80) {
                        $this->fail('Custom fields must be a list of at most 80 field definitions.', $key);
                    }
                    $seen = [];
                    foreach ($value as $definition) {
                        if (!is_array($definition)) {
                            $this->fail('Each custom field needs a key, label and type.', $key);
                        }
                        $fieldKey = $this->text($definition['key'] ?? '', 'customFields.key', 64, true);
                        if (preg_match('/^[a-zA-Z][a-zA-Z0-9_]*$/', $fieldKey) !== 1 || isset($seen[$fieldKey])) {
                            $this->fail('Custom field keys must be unique letters, digits and underscores.', $key);
                        }
                        $seen[$fieldKey] = true;
                        $this->text($definition['label'] ?? '', 'customFields.label', 100, true);
                        $this->choice($definition['type'] ?? 'text', ['text', 'number', 'date', 'boolean', 'select', 'url', 'email'], 'customFields.type');
                        if (isset($definition['options'])) {
                            $this->strings($definition['options'], 'customFields.options', 100, 100);
                        }
                        if (isset($definition['required']) && !is_bool($definition['required'])) {
                            $this->fail('Required must be true or false.', 'customFields.required');
                        }
                        if (isset($definition['kinds'])) {
                            $kinds = $this->strings($definition['kinds'], 'customFields.kinds', count(self::KINDS), 32);
                            if (array_diff($kinds, self::KINDS) !== []) {
                                $this->fail('Choose supported record types for custom fields.', 'customFields.kinds');
                            }
                        }
                    }
                    $settings[$key] = $value;
                    break;
                default:
                    $this->fail('Unknown workspace setting: ' . $key, $key);
            }
        }
        return $settings;
    }

    private function validateData(string $kind, array $data, string $status, array $memberIds): array {
        $details = DetailedFields::extract($kind, $data);
        $allowed = array_merge(['description', 'relatedIds', 'customFields'], self::DATA_FIELDS[$kind]);
        if (in_array($kind, ScheduledDates::KINDS, true)) { $allowed[] = 'scheduledDates'; }
        $structured = ['relatedIds', 'assigneeIds', 'technologies', 'customFields', 'milestones', 'filters', 'mapBounds', 'deadlines', 'scheduledDates', 'applications', 'priorityRatings', 'partnerNeeds', 'partnerAssignments'];
        $numbers = ['latitude', 'longitude', 'amount', 'probability', 'noticeDays', 'fileId'];
        $booleans = ['completed', 'resolved'];
        foreach ($data as $field => $value) {
            if (!in_array($field, $allowed, true)) {
                $this->fail('Use customFields for additional information; unsupported data field: ' . $field, 'data.' . $field);
            }
            if ($value !== null && !in_array($field, array_merge($structured, $numbers, $booleans), true) && !is_string($value)) {
                $this->fail('This field must contain text.', 'data.' . $field);
            }
            if (is_string($value)) {
                $data[$field] = $this->text($value, 'data.' . $field, in_array($field, ['description', 'summary', 'outcome', 'nextStep', 'consentNotes'], true) ? 30000 : 2048);
            } elseif (!is_null($value) && !is_bool($value) && !is_int($value) && !is_float($value) && !is_array($value)) {
                $this->fail('Unsupported field value.', 'data.' . $field);
            }
        }
        // Keep data an object on JSON output, including records with no optional fields.
        $data['description'] ??= '';
        if (array_key_exists('priorityRatings', $data)) { $data['priorityRatings'] = ProductPriorityRubric::ratings($data['priorityRatings']); }
        if (array_key_exists('scheduledDates', $data)) { $data['scheduledDates'] = ScheduledDates::normalize($data['scheduledDates']); }
        if (isset($data['relatedIds'])) {
            $data['relatedIds'] = $this->strings($data['relatedIds'], 'data.relatedIds', 100, 64);
        }
        if (isset($data['technologies'])) {
            $data['technologies'] = $this->strings($data['technologies'], 'data.technologies', 100, 100);
        }
        if (isset($data['customFields'])) {
            if (!is_array($data['customFields']) || ($data['customFields'] !== [] && array_is_list($data['customFields'])) || count($data['customFields']) > 80) {
                $this->fail('Custom values must be an object containing at most 80 entries.', 'data.customFields');
            }
            foreach ($data['customFields'] as $key => $value) {
                if (!is_string($key) || strlen($key) > 64 || !(is_scalar($value) || $value === null) || (is_string($value) && strlen($value) > 10000)) {
                    $this->fail('Custom values must be text, numbers, booleans or null.', 'data.customFields');
                }
            }
        }
        foreach (['url', 'website', 'sourceUrl'] as $field) {
            if (!empty($data[$field])) {
                if (!is_string($data[$field]) || filter_var($data[$field], FILTER_VALIDATE_URL) === false || !in_array(strtolower(parse_url($data[$field], PHP_URL_SCHEME) ?? ''), ['http', 'https'], true) || parse_url($data[$field], PHP_URL_USER) !== null || parse_url($data[$field], PHP_URL_PASS) !== null) {
                    $this->fail('Use a complete http or https URL without embedded credentials.', 'data.' . $field);
                }
            }
        }
        if (!empty($data['email']) && (!is_string($data['email']) || filter_var($data['email'], FILTER_VALIDATE_EMAIL) === false)) {
            $this->fail('Enter a valid email address.', 'data.email');
        }
        foreach (['organizationId', 'personId', 'relatedId', 'documentId', 'sourceId', 'targetId'] as $field) {
            if (isset($data[$field]) && $data[$field] !== '') {
                $data[$field] = $this->text($data[$field], 'data.' . $field, 64, true);
            }
        }
        foreach (['verifiedAt', 'dueAt', 'completedAt', 'occurredAt', 'expectedCloseAt', 'startAt', 'endAt', 'renewalAt', 'expiresAt'] as $field) {
            if (!empty($data[$field])) {
                $this->date($data[$field], 'data.' . $field);
            }
        }
        if (!empty($data['startAt']) && !empty($data['endAt']) && strtotime($data['endAt']) < strtotime($data['startAt'])) {
            $this->fail('The end date must be on or after the start date.', 'data.endAt');
        }
        if ($kind === 'site') {
            if ((int)!empty($data['organizationId']) + (int)!empty($data['personId']) !== 1) {
                $this->fail('Link a location to exactly one organisation or person.', 'data.organizationId');
            }
            $lat = $data['latitude'] ?? null;
            $lng = $data['longitude'] ?? null;
            if (($lat === null) !== ($lng === null)) {
                $this->fail('Supply both latitude and longitude, or leave both unknown.', 'data.latitude');
            }
            if ($lat !== null) {
                $this->number($lat, 'data.latitude', -90, 90);
                $this->number($lng, 'data.longitude', -180, 180);
            }
            $data['latitude'] = $lat;
            $data['longitude'] = $lng;
            $data['precision'] ??= $lat === null ? 'unknown' : 'city';
            $this->choice($data['precision'], ['exact', 'city', 'region', 'unknown'], 'data.precision');
        }
        if ($kind === 'task') {
            if (isset($data['assigneeIds'])) {
                $data['assigneeIds'] = $this->strings($data['assigneeIds'], 'data.assigneeIds', 250, 64);
                if (array_diff($data['assigneeIds'], $memberIds)) {
                    $this->fail('Choose task assignees who belong to this workspace.', 'data.assigneeIds');
                }
            }
            if (!empty($data['assigneeId']) && !in_array($data['assigneeId'], $memberIds, true)) {
                $this->fail('Choose a task assignee who belongs to this workspace.', 'data.assigneeId');
            }
            if (in_array($status, ['done', 'completed'], true)) {
                $data['completedAt'] ??= Ids::now();
            } else {
                $data['completedAt'] = null;
            }
        }
        if ($kind === 'interaction') {
            $data['channel'] ??= 'note';
            $this->choice($data['channel'], ['meeting', 'call', 'email', 'visit', 'note'], 'data.channel');
            $data['completed'] ??= $data['channel'] !== 'note';
            if (!is_bool($data['completed'])) {
                $this->fail('Interaction completion must be true or false.', 'data.completed');
            }
            $data['occurredAt'] ??= Ids::now();
        }
        if (in_array($kind, ['opportunity', 'agreement'], true)) {
            if (isset($data['amount'])) {
                $this->number($data['amount'], 'data.amount', 0, 1000000000000);
            }
            if (($data['currency'] ?? null) === '') {
                unset($data['currency']);
            }
            if (isset($data['currency']) && (!is_string($data['currency']) || preg_match('/^[A-Z]{3}$/', $data['currency']) !== 1)) {
                $this->fail('Use a three-letter uppercase currency code.', 'data.currency');
            }
        }
        if ($kind === 'opportunity') {
            $data['stage'] ??= 'lead';
            $this->choice($data['stage'], ['lead', 'qualified', 'discovery', 'proposal', 'negotiation', 'won', 'lost'], 'data.stage');
            if (isset($data['probability'])) {
                $this->number($data['probability'], 'data.probability', 0, 100);
            }
        }
        if ($kind === 'agreement' && isset($data['noticeDays']) && (!is_int($data['noticeDays']) || $data['noticeDays'] < 0 || $data['noticeDays'] > 3650)) {
            $this->fail('Notice days must be a whole number between 0 and 3650.', 'data.noticeDays');
        }
        if ($kind === 'document' && isset($data['fileId']) && (!is_int($data['fileId']) || $data['fileId'] < 1)) {
            $this->fail('A Nextcloud file ID must be a positive whole number.', 'data.fileId');
        }
        if ($kind === 'relationship') {
            foreach (['sourceId', 'targetId'] as $field) {
                $this->text($data[$field] ?? '', 'data.' . $field, 64, true);
            }
            if ($data['sourceId'] === $data['targetId']) {
                $this->fail('Choose two different records for a relationship.', 'data.targetId');
            }
            if (isset($data['influence'])) {
                $this->choice($data['influence'], ['high', 'medium', 'low'], 'data.influence');
            }
        }
        if ($kind === 'project' && isset($data['milestones'])) {
            if (!is_array($data['milestones']) || !array_is_list($data['milestones']) || count($data['milestones']) > 200) {
                $this->fail('Milestones must be a list with no more than 200 entries.', 'data.milestones');
            }
            $milestoneIds = [];
            foreach ($data['milestones'] as &$milestone) {
                if (!is_array($milestone) || !is_bool($milestone['done'] ?? false)) {
                    $this->fail('Milestone completion must be true or false.', 'data.milestones');
                }
                $this->text($milestone['name'] ?? '', 'data.milestones.name', 255, true);
                $milestone['id'] ??= Ids::uuid();
                if (!is_string($milestone['id']) || preg_match('/^[A-Za-z0-9_-]{1,64}$/', $milestone['id']) !== 1 || isset($milestoneIds[$milestone['id']])) {
                    $this->fail('Milestone identifiers must be unique within the project.', 'data.milestones.id');
                }
                $milestoneIds[$milestone['id']] = true;
                if (!empty($milestone['dueAt'])) {
                    $this->date($milestone['dueAt'], 'data.milestones.dueAt');
                }
            }
            unset($milestone);
        }
        if ($kind === 'view') {
            if (($data['viewType'] ?? '') === 'stakeholder-mindmap') { $data = MindmapView::normalize($data); }
            if (isset($data['viewType'])) {
                $this->choice($data['viewType'], ['map', 'directory', 'pipeline', 'stakeholder-mindmap'], 'data.viewType');
            }
            if (isset($data['filters']) && (!is_array($data['filters']) || ($data['filters'] !== [] && array_is_list($data['filters'])))) {
                $this->fail('Saved filters must be an object.', 'data.filters');
            }
            if (isset($data['mapBounds']) && (!is_array($data['mapBounds']) || count($data['mapBounds']) !== 4)) {
                $this->fail('Saved bounds must contain south, west, north and east.', 'data.mapBounds');
            }
            if (isset($data['mapBounds'])) {
                $bounds = $data['mapBounds'];
                if (array_is_list($bounds)) {
                    // Older contract drafts used [west, south, east, north].
                    $bounds = ['south' => $bounds[1], 'west' => $bounds[0], 'north' => $bounds[3], 'east' => $bounds[2]];
                }
                foreach (['south', 'west', 'north', 'east'] as $side) {
                    $latitude = in_array($side, ['south', 'north'], true);
                    // Leaflet may return unwrapped longitude beyond 180 for a viewport.
                    $this->number($bounds[$side] ?? null, 'data.mapBounds.' . $side, $latitude ? -90 : -10000, $latitude ? 90 : 10000);
                }
                if ($bounds['south'] > $bounds['north'] || $bounds['west'] >= $bounds['east']) {
                    $this->fail('Saved map bounds must define a valid viewport.', 'data.mapBounds');
                }
                $data['mapBounds'] = $bounds;
            }
        }
        if ($kind === 'feedback') {
            if (isset($data['severity'])) {
                $this->choice($data['severity'], ['idea', 'issue', 'blocker'], 'data.severity');
            }
            if (isset($data['resolved']) && !is_bool($data['resolved'])) {
                $this->fail('Resolution must be true or false.', 'data.resolved');
            }
        }
        $data = array_merge($data, $details);
        if ($kind === 'funding') { $data = FundingFields::normalize($data); }
        if ($kind === 'initiative') { InitiativeFields::validate($data); }
        if (strlen(json_encode($data, JSON_THROW_ON_ERROR)) > 131072) {
            $this->fail('Record details cannot exceed 128 KiB.', 'data');
        }
        return $data;
    }

    private function text(mixed $value, string $field, int $max, bool $required = false): string {
        if (!is_string($value) || !mb_check_encoding($value, 'UTF-8') || mb_strlen($value) > $max || str_contains($value, "\0")) {
            $this->fail("$field must be UTF-8 text of at most $max characters.", $field);
        }
        $value = trim($value);
        if ($required && $value === '') {
            $this->fail("$field is required.", $field);
        }
        return $value;
    }

    private function strings(mixed $value, string $field, int $count, int $max): array {
        if (!is_array($value) || !array_is_list($value) || count($value) > $count) {
            $this->fail("$field must be a list with at most $count values.", $field);
        }
        return array_values(array_unique(array_map(fn(mixed $item): string => $this->text($item, $field, $max, true), $value)));
    }

    private function choice(mixed $value, array $choices, string $field): void {
        if (!in_array($value, $choices, true)) {
            $this->fail('Choose a valid value for ' . $field . '.', $field);
        }
    }

    private function number(mixed $value, string $field, float $min, float $max): void {
        if ((!is_int($value) && !is_float($value)) || !is_finite((float)$value) || $value < $min || $value > $max) {
            $this->fail("$field must be a number between $min and $max.", $field);
        }
    }

    private function date(mixed $value, string $field): void {
        if (!is_string($value) || preg_match('/^\d{4}-\d{2}-\d{2}(T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/', $value) !== 1) {
            $this->fail('Use an ISO date or timestamp for ' . $field . '.', $field);
        }
        try {
            $date = new \DateTimeImmutable($value);
            if ($date->format('Y-m-d') !== substr($value, 0, 10)) {
                $this->fail('Enter a real calendar date.', $field);
            }
        } catch (\Exception) {
            $this->fail('Enter a real calendar date.', $field);
        }
    }

    private function fail(string $message, string $field): never {
        throw new ApiException(422, 'validation_failed', $message, ['field' => $field]);
    }
}
