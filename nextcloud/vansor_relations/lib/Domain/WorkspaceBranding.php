<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Small workspace-owned logos, restricted to passive SVG or bounded PNG images. */
final class WorkspaceBranding {
    public const MAX_BYTES = 262144;
    private const SVG_NS = 'http://www.w3.org/2000/svg';
    private const ELEMENTS = ['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'title', 'desc', 'defs', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask'];
    private const ATTRIBUTES = ['id', 'viewBox', 'width', 'height', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'd', 'points', 'transform', 'fill', 'fill-rule', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity', 'opacity', 'color', 'preserveAspectRatio', 'offset', 'stop-color', 'stop-opacity', 'gradientUnits', 'gradientTransform', 'spreadMethod', 'fx', 'fy', 'fr', 'clip-path', 'clip-rule', 'clipPathUnits', 'mask', 'maskUnits', 'maskContentUnits', 'font-family', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline', 'letter-spacing', 'dx', 'dy', 'rotate', 'vector-effect'];

    /** Validate a partial-settings branding value without reading any external resource. */
    public static function normalize(mixed $value): array {
        if (!is_array($value) || array_is_list($value) || array_diff(array_keys($value), ['companyName', 'logo']) !== []) self::fail('Company appearance needs a company name and an optional logo.');
        $name = $value['companyName'] ?? '';
        if (!is_string($name) || !mb_check_encoding($name, 'UTF-8') || mb_strlen($name) > 120 || preg_match('/[\x00-\x1f]/', $name)) self::fail('The company name must be at most 120 characters.');
        $logo = $value['logo'] ?? null;
        if ($logo === null) return ['companyName' => trim($name), 'logo' => null];
        if (!is_array($logo) || array_is_list($logo) || array_diff(array_keys($logo), ['fileName', 'mimeType', 'content']) !== []) self::fail('Choose an SVG or PNG logo.');
        $file = $logo['fileName'] ?? '';
        if (!is_string($file) || !mb_check_encoding($file, 'UTF-8') || trim($file) === '' || mb_strlen($file) > 180 || preg_match('~[\\\\/\x00-\x1f]~', $file)) self::fail('Choose a logo with a simple file name.');
        $mime = $logo['mimeType'] ?? '';
        $content = $logo['content'] ?? null;
        if ($mime === 'image/svg+xml') $content = self::svg($content);
        elseif ($mime === 'image/png') $content = self::png($content);
        else self::fail('Choose an SVG or PNG logo.');
        return ['companyName' => trim($name), 'logo' => ['fileName' => trim($file), 'mimeType' => $mime, 'content' => $content]];
    }

    /** Reject active SVG constructs; parse XML with networking and entity substitution disabled. */
    private static function svg(mixed $content): string {
        if (!is_string($content) || !mb_check_encoding($content, 'UTF-8') || trim($content) === '' || strlen($content) > self::MAX_BYTES || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f]/', $content)) self::fail('Choose an SVG logo of at most 256 KiB.');
        if (preg_match('/<!DOCTYPE|<!ENTITY|<!\[CDATA\[/i', $content)) self::fail('SVG logos cannot contain document types, entities or CDATA.');
        $document = new \DOMDocument();
        $document->resolveExternals = false;
        $document->substituteEntities = false;
        $previousErrors = libxml_use_internal_errors(true);
        try { $parsed = $document->loadXML($content, LIBXML_NONET); }
        finally { libxml_clear_errors(); libxml_use_internal_errors($previousErrors); }
        if (!$parsed || $document->doctype !== null || $document->documentElement?->tagName !== 'svg') self::fail('This SVG is not valid XML. Export it as a plain SVG or PNG.');
        $elements = 0;
        $walk = static function (\DOMNode $node, int $depth) use (&$walk, &$elements): void {
            if ($node instanceof \DOMProcessingInstruction || $node instanceof \DOMCdataSection || $node instanceof \DOMEntityReference) self::fail('SVG processing instructions and entities are not supported.');
            if ($node instanceof \DOMElement) {
                $depth++;
                if (++$elements > 2500 || $depth > 32) self::fail('This logo is too complex. Simplify the SVG or use a PNG.');
                if ($node->namespaceURI !== self::SVG_NS || $node->prefix !== '' || !in_array($node->tagName, self::ELEMENTS, true) || ($node->tagName === 'svg' && $depth !== 1)) self::fail('This SVG contains unsupported elements. Export a plain SVG or PNG.');
                foreach ($node->attributes as $attribute) {
                    if ($attribute->prefix !== '' || !in_array($attribute->name, self::ATTRIBUTES, true) || strlen($attribute->value) > 200000) self::fail('This SVG contains unsupported attributes. Export a plain SVG or PNG.');
                    $value = $attribute->value;
                    if (preg_match('~[\\\\<>@]|[a-z][a-z0-9+.-]*\s*:~i', $value) || (preg_match('/url\s*\(/i', $value) && !preg_match('/^url\(#[A-Za-z_][\w.-]*\)$/D', $value))) self::fail('SVG logos cannot reference external content or CSS.');
                }
            }
            foreach ($node->childNodes as $child) $walk($child, $depth);
        };
        $walk($document, 0);
        return trim($content);
    }

    /** Check file signature and dimensions without decoding or converting the image. */
    private static function png(mixed $content): string {
        if (!is_string($content) || strlen($content) > (int)ceil(self::MAX_BYTES / 3) * 4 || strlen($content) % 4 !== 0 || !preg_match('/^[A-Za-z0-9+\/]+={0,2}$/D', $content)) self::fail('Choose a PNG logo of at most 256 KiB.');
        $bytes = base64_decode($content, true);
        if ($bytes === false || strlen($bytes) < 33 || strlen($bytes) > self::MAX_BYTES || substr($bytes, 0, 8) !== "\x89PNG\r\n\x1a\n" || substr($bytes, 12, 4) !== 'IHDR') self::fail('The uploaded file is not a PNG image.');
        $size = @getimagesizefromstring($bytes);
        if ($size === false || $size[2] !== IMAGETYPE_PNG || $size[0] < 1 || $size[1] < 1 || $size[0] > 4096 || $size[1] > 4096) self::fail('The logo must be a PNG image of at most 4096 × 4096 pixels.');
        return $content;
    }

    private static function fail(string $message): never {
        throw new ApiException(422, 'validation_failed', $message, ['field' => 'branding']);
    }
}
