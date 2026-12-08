<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Domain\WorkspaceBranding;

return [
    'company logo and name survive settings updates without replacing other settings' => static function (): void {
        $svg = trim(file_get_contents(dirname(__DIR__, 2) . '/img/company-placeholder.svg'));
        $branding = ['companyName' => ' Example company ', 'logo' => ['fileName' => 'company.svg', 'mimeType' => 'image/svg+xml', 'content' => $svg]];
        $validator = new RecordValidator();
        $saved = $validator->settings(['branding' => $branding], ['defaultCurrency' => 'DKK']);
        check($saved['branding']['companyName'] === 'Example company' && $saved['branding']['logo']['content'] === $svg, 'Logo was not retained as vector artwork.');
        check($saved['defaultCurrency'] === 'DKK', 'Branding changed a separate workspace setting.');
        $saved = $validator->settings(['staleDays' => 45], $saved);
        check($saved['branding']['logo']['content'] === $svg, 'Unrelated settings overwrote branding.');
        check(WorkspaceBranding::normalize(['companyName' => '', 'logo' => null])['logo'] === null, 'Removing a custom logo failed.');
    },
    'company SVG rejects active content network references invalid XML and resource exhaustion' => static function (): void {
        $ns = 'xmlns="http://www.w3.org/2000/svg"';
        foreach (['<svg ' . $ns . ' onload="alert(1)"/>', '<svg ' . $ns . '><script>alert(1)</script></svg>', '<svg ' . $ns . '><foreignObject/></svg>',
            '<svg ' . $ns . '><image href="https://example.invalid/logo"/></svg>', '<svg ' . $ns . '><path style="fill:red"/></svg>',
            '<svg ' . $ns . '><path fill="url(https://example.invalid/x)"/></svg>', '<svg ' . $ns . '><path fill="url(&#106;avascript:evil)"/></svg>',
            '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///not-read">]><svg ' . $ns . '>&x;</svg>', '<?xml-stylesheet href="https://example.invalid/x"?><svg ' . $ns . '/>',
            '<svg ' . $ns . '><g></svg>', '<svg ' . $ns . '/><svg ' . $ns . '/>', '<svg ' . $ns . '><svg/></svg>',
            '<svg ' . $ns . '>' . str_repeat('<g>', 33) . str_repeat('</g>', 33) . '</svg>', str_repeat('x', WorkspaceBranding::MAX_BYTES + 1)] as $svg) {
            rejects(static fn() => WorkspaceBranding::normalize(['companyName' => 'Example', 'logo' => ['fileName' => 'logo.svg', 'mimeType' => 'image/svg+xml', 'content' => $svg]]), 422, 'validation_failed');
        }
    },
    'company logos accept local gradient SVG and small PNG but reject other types and huge dimensions' => static function (): void {
        $svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="brand"><stop offset="0" stop-color="#006d8f"/></linearGradient></defs><rect width="64" height="64" fill="url(#brand)"/></svg>';
        check(WorkspaceBranding::normalize(['companyName' => '', 'logo' => ['fileName' => 'gradient.svg', 'mimeType' => 'image/svg+xml', 'content' => $svg]])['logo']['content'] === $svg, 'Local gradients were rejected.');
        $png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aIOMAAAAASUVORK5CYII=';
        check(WorkspaceBranding::normalize(['companyName' => '', 'logo' => ['fileName' => 'small.png', 'mimeType' => 'image/png', 'content' => $png]])['logo']['content'] === $png, 'A small PNG was rejected.');
        $huge = base64_encode(substr_replace(base64_decode($png), pack('N', 50000), 16, 4));
        foreach ([['fileName' => 'big.png', 'mimeType' => 'image/png', 'content' => $huge], ['fileName' => '../x.svg', 'mimeType' => 'image/svg+xml', 'content' => $svg], ['fileName' => 'x.html', 'mimeType' => 'text/html', 'content' => $svg]] as $logo) {
            rejects(static fn() => WorkspaceBranding::normalize(['companyName' => 'Example', 'logo' => $logo]), 422, 'validation_failed');
        }
    },
];
