<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\AgentSkillPackage;

/** Create a bounded public-package fixture without reading or changing the installed guide. */
function skillPackageFixture(): array {
    $base = sys_get_temp_dir() . '/relations-agent-skill-' . bin2hex(random_bytes(6));
    $directory = $base . '/agent-skill';
    mkdir($directory . '/references', 0700, true);
    $files = ['SKILL.md' => "# Example skill\n", 'references/work.md' => "# Work\nUse actual task IDs.\n"];
    $manifest = ['schemaVersion' => 1, 'skillName' => 'example-skill', 'contractVersion' => 4, 'files' => []];
    foreach ($files as $path => $contents) {
        file_put_contents($directory . '/' . $path, $contents);
        $manifest['files'][] = ['path' => $path, 'sha256' => hash('sha256', $contents), 'sizeBytes' => strlen($contents)];
    }
    file_put_contents($directory . '/manifest.json', json_encode($manifest, JSON_THROW_ON_ERROR));
    // A real, small, deterministic stored ZIP. Archive member equality is checked on the actual release separately.
    file_put_contents($base . '/relations-workspace-skill.zip', base64_decode('UEsDBBQAAAAAAAAAIVxJaVEBEAAAABAAAAAWAAAAZXhhbXBsZS1za2lsbC9TS0lMTC5tZCMgRXhhbXBsZSBza2lsbApQSwECFAMUAAAAAAAAACFcSWlRARAAAAAQAAAAFgAAAAAAAAAAAAAAgAEAAAAAZXhhbXBsZS1za2lsbC9TS0lMTC5tZFBLBQYAAAAAAQABAEQAAABEAAAAAAA=', true));
    $manifest['bundle'] = ['sha256' => hash_file('sha256', $base . '/relations-workspace-skill.zip'), 'sizeBytes' => filesize($base . '/relations-workspace-skill.zip')];
    file_put_contents($directory . '/manifest.json', json_encode($manifest, JSON_THROW_ON_ERROR));
    return [$base, $directory, $manifest];
}

/** Remove only the test-owned temporary tree, without following a symlink. */
function removeSkillPackageFixture(string $path): void {
    if (is_link($path) || is_file($path)) { unlink($path); return; }
    foreach (new DirectoryIterator($path) as $entry) {
        if (!$entry->isDot()) { removeSkillPackageFixture($entry->getPathname()); }
    }
    rmdir($path);
}

return [
    'agent package serves exact verified manifest resources and a bounded fixed archive' => function (): void {
        [$base, $directory, $manifest] = skillPackageFixture();
        try {
            $package = new AgentSkillPackage($directory);
            check($package->manifest() === $manifest, 'Manifest content changed.');
            $file = $package->resource('references/work.md');
            check($file['contents'] === "# Work\nUse actual task IDs.\n" && $file['mimeType'] === 'text/markdown; charset=utf-8', 'Wrong resource content or type.');
            $archive = $package->archive();
            check($archive['fileName'] === 'relations-workspace-skill.zip' && $archive['sha256'] === hash('sha256', $archive['contents']), 'Archive identity is not tied to its returned bytes.');
            check($archive['sizeBytes'] === strlen($archive['contents']), 'Archive size is incorrect.');
        } finally { removeSkillPackageFixture($base); }
    },
    'agent resources reject traversal encoded paths unlisted files and manifest self access' => function (): void {
        [$base, $directory] = skillPackageFixture();
        try {
            file_put_contents($directory . '/unlisted.txt', 'Not in the portable public skill.');
            $package = new AgentSkillPackage($directory);
            foreach (['', '../outside.md', '/etc/passwd', 'references/../../config.php', 'references//work.md', './SKILL.md',
                'references\\work.md', 'references/%2e%2e/SKILL.md', 'SKILL.md%00', "SKILL.md\0", 'manifest.json', 'unlisted.txt'] as $path) {
                rejects(fn() => $package->resource($path), 404, 'agent_resource_unavailable');
            }
        } finally { removeSkillPackageFixture($base); }
    },
    'agent resources detect changed hashes sizes and symlinks escaping the package' => function (): void {
        [$base, $directory] = skillPackageFixture();
        try {
            $package = new AgentSkillPackage($directory); $package->manifest();
            file_put_contents($directory . '/SKILL.md', "# Changed skill\n");
            clearstatcache();
            rejects(fn() => $package->resource('SKILL.md'), 503, 'agent_skill_unavailable');
            file_put_contents($directory . '/SKILL.md', "# Much longer changed skill\n");
            clearstatcache();
            rejects(fn() => $package->resource('SKILL.md'), 503, 'agent_skill_unavailable');
            unlink($directory . '/SKILL.md');
            file_put_contents($base . '/outside.md', "# Example skill\n");
            symlink($base . '/outside.md', $directory . '/SKILL.md');
            clearstatcache();
            rejects(fn() => $package->resource('SKILL.md'), 503, 'agent_skill_unavailable');
            rejects(fn() => $package->archive(), 503, 'agent_skill_unavailable');
        } finally { removeSkillPackageFixture($base); }
    },
    'agent manifest rejects malformed entries duplicates overlimits and missing entrypoint' => function (): void {
        [$base, $directory, $manifest] = skillPackageFixture();
        try {
            $variants = [
                array_replace($manifest, ['schemaVersion' => 2]),
                array_replace($manifest, ['bundle' => ['sha256' => str_repeat('0', 64), 'sizeBytes' => 16777217]]),
                array_replace($manifest, ['skillName' => '../private']),
                array_replace($manifest, ['files' => [$manifest['files'][0], $manifest['files'][0]]]),
                array_replace($manifest, ['files' => [$manifest['files'][1]]]),
                array_replace($manifest, ['files' => [array_replace($manifest['files'][0], ['path' => '../private'])]]),
                array_replace($manifest, ['files' => [array_replace($manifest['files'][0], ['sizeBytes' => 2097153])]]),
                array_replace($manifest, ['files' => [array_replace($manifest['files'][0], ['sha256' => 'invalid'])]]),
                array_replace($manifest, ['files' => array_fill(0, 257, $manifest['files'][0])]),
            ];
            foreach ($variants as $invalid) {
                file_put_contents($directory . '/manifest.json', json_encode($invalid, JSON_THROW_ON_ERROR));
                clearstatcache();
                rejects(fn() => (new AgentSkillPackage($directory))->manifest(), 503, 'agent_skill_unavailable');
            }
            file_put_contents($directory . '/manifest.json', '{malformed'); clearstatcache();
            rejects(fn() => (new AgentSkillPackage($directory))->manifest(), 503, 'agent_skill_unavailable');
        } finally { removeSkillPackageFixture($base); }
    },
    'agent archive rejects stale mismatched or missing bytes without leaking internal paths' => function (): void {
        [$base, $directory] = skillPackageFixture();
        try {
            $package = new AgentSkillPackage($directory); $package->manifest();
            $path = $base . '/relations-workspace-skill.zip';
            $contents = file_get_contents($path); $contents[20] = 'x'; file_put_contents($path, $contents);
            clearstatcache();
            rejects(fn() => $package->archive(), 503, 'agent_skill_unavailable');
            unlink($path); clearstatcache();
            rejects(fn() => $package->archive(), 503, 'agent_skill_unavailable');
            try { $package->archive(); }
            catch (\OCA\VansorRelations\Exception\ApiException $error) {
                $payload = $error->payload();
                check($payload['error']['details'] === [] && !str_contains(json_encode($payload, JSON_THROW_ON_ERROR), $base), 'Unavailable package disclosed internal paths or metadata.');
            }
        } finally { removeSkillPackageFixture($base); }
    },
];
