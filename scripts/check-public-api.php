<?php
declare(strict_types=1);

/** Fail on known private core/companion dependencies in runtime PHP.
 * This regression guard supplements integration tests; it is not an API audit.
 */
$root = $argv[1] ?? dirname(__DIR__) . '/nextcloud/vansor_relations';
// Teams explicitly documents CirclesManager and its returned models as the app integration API.
// https://github.com/nextcloud/circles#documentation — https://nextcloud.github.io/circles/
$publicCompanionClasses = ['OCA\\Circles\\CirclesManager', 'OCA\\Circles\\Model\\Circle',
    'OCA\\Circles\\Model\\Member', 'OCA\\Circles\\Exceptions\\MembershipNotFoundException',
    'OCA\\Circles\\Exceptions\\FederatedUserNotFoundException'];
$errors = [];
$files = 0;
foreach (['lib', 'appinfo', 'templates'] as $directory) {
    $iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root . '/' . $directory, FilesystemIterator::SKIP_DOTS));
    foreach ($iterator as $file) {
        if ($file->getExtension() !== 'php') { continue; }
        $files++;
        $relative = substr($file->getPathname(), strlen($root) + 1);
        foreach (token_get_all(file_get_contents($file->getPathname())) as $token) {
            if (!is_array($token)) { continue; }
            [$type, $value, $line] = $token;
            if (in_array($type, [T_NAME_QUALIFIED, T_NAME_FULLY_QUALIFIED, T_STRING], true)) {
                $name = ltrim($value, '\\');
                if ($name === 'OC' || str_starts_with($name, 'OC\\') || str_starts_with($name, 'OC_')
                    || (str_starts_with($name, 'OCA\\') && !str_starts_with($name, 'OCA\\VansorRelations\\') && !in_array($name, $publicCompanionClasses, true))) {
                    $errors[] = "$relative:$line depends on private class $name";
                }
            }
            if ($type === T_CONSTANT_ENCAPSED_STRING && preg_match('/^[\'\"](?:mail_(?:accounts|aliases|mailboxes|messages|recipients)|deck_(?:boards|stacks|cards)|calendarobjects|calendars)[\'\"]$/', $value)) {
                $errors[] = "$relative:$line depends on an internal companion database table";
            }
        }
    }
}
if ($errors !== []) {
    fwrite(STDERR, implode("\n", $errors) . "\n");
    exit(1);
}
echo json_encode(['status' => 'passed', 'phpFiles' => $files, 'scope' => 'Known private class and companion table regression checks'], JSON_PRETTY_PRINT) . "\n";
