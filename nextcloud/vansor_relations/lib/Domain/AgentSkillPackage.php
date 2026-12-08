<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Read only explicitly packaged agent resources, with bounded size and verified content. */
final class AgentSkillPackage {
    private const MAX_FILE_BYTES = 2097152;
    private const MAX_TOTAL_BYTES = 16777216;
    private const MAX_FILES = 256;
    private ?array $manifest = null;

    public function __construct(private string $directory) {
    }

    /** Return the validated public index; this never reads workspace or user files. */
    public function manifest(): array {
        if ($this->manifest !== null) { return $this->manifest; }
        $path = $this->file('manifest.json');
        $size = filesize($path);
        if ($size === false || $size < 1 || $size > 131072) { $this->unavailable(); }
        try { $data = json_decode($this->read($path, $size), true, 32, JSON_THROW_ON_ERROR); }
        catch (\JsonException) { $this->unavailable(); }
        if (!is_array($data) || ($data['schemaVersion'] ?? null) !== 1
            || !is_string($data['skillName'] ?? null) || !preg_match('/^[a-z0-9][a-z0-9-]{0,63}$/D', $data['skillName'])
            || !is_int($data['contractVersion'] ?? null) || $data['contractVersion'] < 1
            || !is_array($data['bundle'] ?? null) || !is_int($data['bundle']['sizeBytes'] ?? null)
            || $data['bundle']['sizeBytes'] < 4 || $data['bundle']['sizeBytes'] > self::MAX_TOTAL_BYTES
            || !is_string($data['bundle']['sha256'] ?? null) || !preg_match('/^[a-f0-9]{64}$/D', $data['bundle']['sha256'])
            || !is_array($data['files'] ?? null) || !array_is_list($data['files'])
            || count($data['files']) < 1 || count($data['files']) > self::MAX_FILES) { $this->unavailable(); }
        $files = []; $seen = []; $total = 0;
        foreach ($data['files'] as $entry) {
            if (!is_array($entry) || !self::validPath($entry['path'] ?? null) || $entry['path'] === 'manifest.json'
                || isset($seen[$entry['path']]) || !is_int($entry['sizeBytes'] ?? null)
                || $entry['sizeBytes'] < 0 || $entry['sizeBytes'] > self::MAX_FILE_BYTES
                || !is_string($entry['sha256'] ?? null) || !preg_match('/^[a-f0-9]{64}$/D', $entry['sha256'])) { $this->unavailable(); }
            $seen[$entry['path']] = true; $total += $entry['sizeBytes'];
            if ($total > self::MAX_TOTAL_BYTES) { $this->unavailable(); }
            $files[] = ['path' => $entry['path'], 'sha256' => $entry['sha256'], 'sizeBytes' => $entry['sizeBytes']];
        }
        if (!isset($seen['SKILL.md'])) { $this->unavailable(); }
        return $this->manifest = ['schemaVersion' => 1, 'skillName' => $data['skillName'],
            'contractVersion' => $data['contractVersion'], 'files' => $files,
            'bundle' => ['sha256' => $data['bundle']['sha256'], 'sizeBytes' => $data['bundle']['sizeBytes']]];
    }

    /** Fetch an exact manifest member; never decode or normalize a requested path into another file. */
    public function resource(string $path): array {
        if (!self::validPath($path)) { $this->missing(); }
        $entry = null;
        foreach ($this->manifest()['files'] as $item) {
            if ($item['path'] === $path) { $entry = $item; break; }
        }
        if ($entry === null) { $this->missing(); }
        $file = $this->file($path);
        if (filesize($file) !== $entry['sizeBytes']) { $this->unavailable(); }
        $contents = $this->read($file, $entry['sizeBytes']);
        if (!hash_equals($entry['sha256'], hash('sha256', $contents))) { $this->unavailable(); }
        $mime = match (strtolower(pathinfo($path, PATHINFO_EXTENSION))) {
            'md' => 'text/markdown; charset=utf-8',
            'json' => 'application/json; charset=utf-8',
            'csv' => 'text/csv; charset=utf-8',
            'txt', 'py', 'sh', 'yaml', 'yml' => 'text/plain; charset=utf-8',
            default => 'application/octet-stream',
        };
        return [...$entry, 'contents' => $contents, 'mimeType' => $mime];
    }

    /** Download the one fixed archive supplied with the app, never a caller-selected archive. */
    public function archive(): array {
        $manifest = $this->manifest();
        foreach ($manifest['files'] as $entry) { $this->resource($entry['path']); }
        $parent = realpath(dirname($this->directory));
        $name = 'relations-workspace-skill.zip';
        $path = realpath(dirname($this->directory) . '/' . $name);
        if ($parent === false || $path === false || dirname($path) !== $parent || !is_file($path)) { $this->unavailable(); }
        $size = filesize($path);
        if ($size === false || $size !== $manifest['bundle']['sizeBytes']) { $this->unavailable(); }
        $contents = $this->read($path, $size);
        if (!str_starts_with($contents, "PK\x03\x04") || !hash_equals($manifest['bundle']['sha256'], hash('sha256', $contents))) { $this->unavailable(); }
        return ['fileName' => $name, 'contents' => $contents, 'sha256' => hash('sha256', $contents), 'sizeBytes' => $size];
    }

    /** Reject traversal, encodings, control characters, absolute paths and ambiguous separators. */
    private static function validPath(mixed $path): bool {
        return is_string($path) && strlen($path) <= 240
            && preg_match('#^[A-Za-z0-9][A-Za-z0-9_.-]*(?:/[A-Za-z0-9][A-Za-z0-9_.-]*)*$#D', $path) === 1;
    }

    /** Enforce the package boundary after filesystem resolution, including symlink targets. */
    private function file(string $name): string {
        $root = realpath($this->directory);
        $file = realpath($this->directory . '/' . $name);
        if ($root === false || $file === false || !str_starts_with($file, $root . DIRECTORY_SEPARATOR) || !is_file($file)) { $this->unavailable(); }
        return $file;
    }

    /** Bound every read by its already checked size, including a concurrent growth of the file. */
    private function read(string $path, int $size): string {
        $contents = @file_get_contents($path, false, null, 0, $size + 1);
        if ($contents === false || strlen($contents) !== $size) { $this->unavailable(); }
        return $contents;
    }

    private function missing(): never {
        throw new ApiException(404, 'agent_resource_unavailable', 'Choose an exact resource path from the installed agent resource index.');
    }

    private function unavailable(): never {
        throw new ApiException(503, 'agent_skill_unavailable', 'The installed agent skill package is missing or inconsistent. Ask the administrator to repair or update the app package.');
    }
}
