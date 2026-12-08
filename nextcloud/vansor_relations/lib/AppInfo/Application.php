<?php
declare(strict_types=1);

namespace OCA\VansorRelations\AppInfo;

use OCP\AppFramework\App;

/** Registers the native app; concrete services are resolved by Nextcloud DI. */
final class Application extends App {
    public const APP_ID = 'vansor_relations';
    public const VERSION = '0.1.2';

    public function __construct(array $urlParams = []) {
        parent::__construct(self::APP_ID, $urlParams);
    }
}
