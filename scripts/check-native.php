<?php
declare(strict_types=1);

/** Validate app metadata using the exact installed Nextcloud schema. */
$root = dirname(__DIR__);
$server = $argv[1] ?? getenv('NEXTCLOUD_TEST_ROOT') ?: '';
$info = $root . '/nextcloud/vansor_relations/appinfo/info.xml';
$schema = rtrim($server, '/') . '/resources/app-info.xsd';
if (!is_file($schema)) {
    fwrite(STDERR, "Pass an installed Nextcloud root (with resources/app-info.xsd).\n");
    exit(2);
}
libxml_use_internal_errors(true);
$document = new DOMDocument();
if (!$document->load($info) || !$document->schemaValidate($schema)) {
    foreach (libxml_get_errors() as $error) {
        fwrite(STDERR, trim($error->message) . "\n");
    }
    exit(1);
}
echo "Native info.xml validates against the installed Nextcloud schema.\n";
