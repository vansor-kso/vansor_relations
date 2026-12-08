<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\DetailedFields;
use OCA\VansorRelations\Domain\MailPage;
use OCA\VansorRelations\Domain\MailRules;

return [
    'Mail lists normalize exact addresses and domain shorthand with bounded input' => static function (): void {
        check(MailRules::normalize([' A+Grants@Example.org ', 'a+grants@example.org'], 'email-list', 'mailAddresses') === ['a+grants@example.org'], 'Address normalization or deduplication changed.');
        check(MailRules::normalize(['*@Example.org', '@example.org'], 'domain-list', 'mailDomains') === ['example.org'], 'Domain shorthand was not normalized.');
        check(DetailedFields::validate('mailAddresses', null, ['type' => 'email-list']) === [], 'Null list must normalize to an empty list.');
        foreach (['*@example.org', 'Name <a@example.org>', 'a@@example.org', '.a@example.org', 'a..b@example.org', 'a@example.org%'] as $value) {
            rejects(fn() => MailRules::normalize([$value], 'email-list', 'mailAddresses'), 422, 'validation_failed');
        }
        foreach (['*.example.org', 'example.org%', 'example.org/path', 'https://example.org', 'example', 'bad-.org'] as $value) {
            rejects(fn() => MailRules::normalize([$value], 'domain-list', 'mailDomains'), 422, 'validation_failed');
        }
        rejects(fn() => MailRules::normalize(array_map(fn(int $i): string => 'd' . $i . '.org', range(1, 31)), 'domain-list', 'mailDomains'), 422, 'validation_failed');
        rejects(fn() => MailRules::normalize(['x' => 'a@example.org'], 'email-list', 'mailAddresses'), 422, 'validation_failed');
    },
    'Mail effective rules honor opt-outs and reject lookalike or subdomain matches' => static function (): void {
        $data = ['email' => 'Primary@Example.org', 'secondaryEmail' => 'extra@example.org', 'mailAddresses' => ['primary@example.org'], 'mailDomains' => ['example.org']];
        $rules = MailRules::effective($data);
        check($rules['addresses'] === ['primary@example.org', 'extra@example.org'], 'Contact addresses were not included and deduplicated.');
        check(MailRules::matches('GRANTS@example.org', $rules) === [['type' => 'domain', 'value' => 'example.org']], 'Exact case-insensitive domain did not match.');
        foreach (['grants@evil-example.org', 'grants@example.org.evil.test', 'grants@sub.example.org'] as $value) {
            check(MailRules::matches($value, $rules) === [], 'A lookalike or subdomain was matched.');
        }
        check(MailRules::effective($data + ['mailTrackingEnabled' => false]) === ['addresses' => [], 'domains' => []], 'Disabled tracking still has active rules.');
        check(MailRules::effective($data + ['mailIncludeContactAddresses' => false])['addresses'] === ['primary@example.org'], 'Contact opt-out was ignored.');
    },
    'Mail pagination rejects unbounded requests and preserves timestamp/id cursors' => static function (): void {
        check(MailPage::options(25, 'both', null, '1796601600:123')['cursor'] === [1796601600, 123], 'Timestamp/id cursor lost its ordering components.');
        rejects(fn() => MailPage::options(101, 'both', null, ''), 422, 'mail_query_invalid');
        rejects(fn() => MailPage::options(25, 'all', null, ''), 422, 'mail_query_invalid');
        rejects(fn() => MailPage::options(25, 'both', null, '0;DROP TABLE'), 422, 'mail_cursor_invalid');
    },
];
