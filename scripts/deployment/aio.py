"""Use ordinary AIO/occ commands and inspect exact app bytes without business writes."""

from __future__ import annotations

import json
import re
import time
import xml.etree.ElementTree as ET
from pathlib import Path, PurePosixPath

from .config import APP_ID, VERSION, Config, DeploymentError, require
from .process import Runner

# These scripts were reviewed at this immutable upstream source revision.
# Unknown installed scripts must be reviewed before adding another profile.
AIO_PROFILE = {
    "source": "https://github.com/nextcloud/all-in-one/tree/3017e2722a556ab0e1acf53b617ea88618913843",
    "nextcloudEntrypointSha256": "ce6bedf7a73dec3383275a6d86cbe800aa25283023746829f5c580233c323a4e",
    "dailyBackupSha256": "d9be1a6f544558f52b575f6ca718ef139154a0056d34deb577194ef2e29f7ed5",
}

CATALOGUE = r"""
define('OC_CONSOLE', 1);
require getcwd() . '/lib/base.php';
$config = \OCP\Server::get(\OCP\IConfig::class);
if ($config->getSystemValueString('appstoreurl', 'https://apps.nextcloud.com/api/v1') !== 'https://apps.nextcloud.com/api/v1') {
    throw new \RuntimeException('Expected ordinary Store');
}
$result = null;
foreach (\OCP\Server::get(\OC\App\AppStore\Fetcher\AppFetcher::class)->get(false) as $app) {
    if (($app['id'] ?? '') === 'vansor_relations') {
        $release = $app['releases'][0] ?? [];
        $result = ['version' => $release['version'] ?? null, 'download' => $release['download'] ?? null,
            'isNightly' => $release['isNightly'] ?? null];
        break;
    }
}
echo json_encode($result, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
"""

MANIFEST = r"""
$base = $argv[1];
if (!is_dir($base) || is_link($base)) { throw new \RuntimeException('Invalid app root'); }
$result = [];
$it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($base, \FilesystemIterator::SKIP_DOTS));
foreach ($it as $file) {
    if ($file->isLink()) { throw new \RuntimeException('Symlink in app runtime'); }
    if ($file->isFile()) {
        if (count($result) >= 10000) { throw new \RuntimeException('Oversized runtime'); }
        $result[substr($file->getPathname(), strlen($base) + 1)] = hash_file('sha256', $file->getPathname());
    }
}
ksort($result);
echo json_encode($result, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
"""

STORAGE = r"""
define('OC_CONSOLE', 1);
require getcwd() . '/lib/base.php';
$c = \OCP\Server::get(\OCP\IConfig::class);
$data = $c->getSystemValueString('datadirectory', '');
$marker = getenv('NEXTCLOUD_DATA_DIR');
echo json_encode(['objectStore' => $c->getSystemValue('objectstore', null) !== null ||
    $c->getSystemValue('objectstore_multibucket', null) !== null,
    'configuredDirectory' => $data, 'dataDirectory' => realpath($data),
    'markerDirectory' => is_string($marker) && $marker !== '' ? realpath($marker) : false], JSON_THROW_ON_ERROR);
"""


def version_tuple(value: str) -> tuple[int, ...]:
    """Compare stable versions; do not silently downgrade an installation."""
    require(isinstance(value, str) and VERSION.fullmatch(value), "Installed app version must be a supported stable version")
    return tuple(map(int, value.split(".")))


def compatible(value: str, dependency) -> bool:
    """Apply inclusive dependency ranges at the precision declared by app metadata."""
    if not isinstance(value, str) or re.fullmatch(r"\d+(?:\.\d+)*", value) is None or dependency is None:
        return False
    actual = tuple(map(int, value.split(".")))
    for attribute, lower in (("min-version", True), ("max-version", False)):
        text = dependency.get(attribute)
        if text is None or re.fullmatch(r"\d+(?:\.\d+)*", text) is None:
            return False
        bound = tuple(map(int, text.split(".")))
        compared = (actual + (0,) * len(bound))[:len(bound)]
        if (lower and compared < bound) or (not lower and compared > bound):
            return False
    return True


class Aio:
    """Run fixed commands on the protected local host; no SSH or arbitrary hooks."""

    def __init__(self, config: Config, runner: Runner | None = None):
        self.config = config
        self.runner = runner or Runner()

    def docker(self, *arguments: str, timeout: int = 120, limit: int = 2_000_000) -> str:
        """Execute Docker without echoing commands or their private output."""
        return self.runner.run([*self.config.docker, *arguments], timeout=timeout, limit=limit)

    def inspect(self, container: str, field: str):
        """Read one bounded Docker metadata field, never the full credential-bearing config."""
        value = self.docker("inspect", "--format", "{{json ." + field + "}}", container)
        try:
            return json.loads(value)
        except ValueError:
            raise DeploymentError("Docker returned invalid inspection metadata") from None

    def occ(self, *arguments: str, timeout: int = 120) -> str:
        """Address only the configured Nextcloud container as its HTTP user."""
        return self.docker("exec", "--user", "www-data", "--workdir", "/var/www/html",
                           self.config.nextcloud, "php", "occ", *arguments, timeout=timeout)

    def php(self, code: str, *arguments: str):
        """Run an included read-only observer, retaining only bounded parsed JSON."""
        value = self.docker("exec", "--user", "www-data", "--workdir", "/var/www/html",
                            self.config.nextcloud, "php", "-r", code, *arguments)
        try:
            return json.loads(value)
        except ValueError:
            raise DeploymentError("A native observer returned invalid JSON") from None

    def snapshot(self) -> dict:
        """Read core and installed app versions/status without loading business records."""
        try:
            core = json.loads(self.occ("status", "--output=json"))
            apps = json.loads(self.occ("app:list", "--output=json"))
        except ValueError:
            raise DeploymentError("Nextcloud state could not be read") from None
        require(core.get("installed") is True and core.get("maintenance") is False
                and core.get("needsDbUpgrade") is False, "Nextcloud must be healthy before an app update")
        require(isinstance(apps.get("enabled"), dict) and isinstance(apps.get("disabled"), dict),
                "Nextcloud returned an unsupported app inventory")
        version = apps["enabled"].get(APP_ID)
        version_tuple(version)
        return {"coreVersion": core.get("version"), "coreVersionString": core.get("versionstring"),
                "appVersion": version, "apps": apps}

    def wait_ready(self) -> dict:
        """Wait briefly for an ordinary AIO backup restart, without repair or retries of writes."""
        until = time.monotonic() + self.config.readiness_timeout
        while True:
            try:
                state = self.snapshot()
                if self.inspect(self.config.nextcloud, "State").get("Running") is True:
                    return state
            except DeploymentError:
                pass
            require(time.monotonic() < until, "Nextcloud did not become healthy after the AIO restart")
            time.sleep(min(5, max(0, until - time.monotonic())))

    def compatibility(self, expected_version: str, state: dict) -> None:
        """Check candidate metadata against the actual target before publication."""
        info = Path(__file__).resolve().parents[2] / "nextcloud/vansor_relations/appinfo/info.xml"
        metadata = ET.parse(info).getroot()
        require(metadata.findtext("id") == APP_ID and metadata.findtext("version") == expected_version,
                "The production preflight checkout does not identify the selected candidate")
        php = self.docker("exec", self.config.nextcloud, "php", "-r", "echo PHP_VERSION;", limit=4096)
        require(compatible(state["coreVersionString"], metadata.find("dependencies/nextcloud"))
                and compatible(php, metadata.find("dependencies/php")),
                "This production Nextcloud/PHP version is outside the candidate's declared compatibility")

    def require_unchanged(self, before: dict, after: dict, *, allow_app_update: bool = False) -> None:
        """Refuse to report success if core, other apps or enable states changed."""
        require(before["coreVersion"] == after["coreVersion"], "Nextcloud core changed during the deployment window")
        old, new = json.loads(json.dumps(before["apps"])), json.loads(json.dumps(after["apps"]))
        if allow_app_update:
            old["enabled"].pop(APP_ID, None)
            new["enabled"].pop(APP_ID, None)
        require(old == new, "An unrelated app version or enabled state changed during the deployment window")

    def profile(self) -> None:
        """Require the exact reviewed startup and backup behaviors before any mutation."""
        for container, path, key in [
            (self.config.nextcloud, "/entrypoint.sh", "nextcloudEntrypointSha256"),
            (self.config.master, "/daily-backup.sh", "dailyBackupSha256"),
        ]:
            actual = self.docker("exec", container, "sha256sum", path, limit=4096).split()[0]
            require(actual == AIO_PROFILE[key], "This AIO script version is not in the reviewed deployment profile")
        require(self.inspect(self.config.master, "State").get("Running") is True, "The AIO mastercontainer is not running")
        require(self.inspect(self.config.borg, "State").get("Running") is False,
                "AIO is already performing a backup, restore or integrity check")

    def storage(self) -> str:
        """Require the actual primary data directory to be included in the AIO Borg mounts."""
        observed = self.php(STORAGE)
        require(observed.get("objectStore") is False, "Primary object storage needs a separate coherent backup; automatic deployment is unsupported")
        directory = self.occ("config:system:get", "datadirectory")
        require(directory.startswith("/") and "\n" not in directory and len(directory) <= 4096,
                "Nextcloud returned an invalid data directory")
        require(observed.get("configuredDirectory") == directory
                and isinstance(observed.get("dataDirectory"), str)
                and observed["dataDirectory"] == observed.get("markerDirectory"),
                "The AIO skip-update marker directory does not match the actual Nextcloud data directory")
        directory = observed["dataDirectory"]
        require(directory.startswith("/") and "\n" not in directory and len(directory) <= 4096,
                "The resolved Nextcloud data directory is invalid")
        self.docker("exec", self.config.nextcloud, "test", "!", "-e", directory + "/.noaiobackup")
        self.docker("exec", self.config.nextcloud, "test", "!", "-e", directory + "/skip.update")
        self.docker("exec", self.config.master, "test", "!", "-e", "/mnt/docker-aio-config/data/daily_backup_running")
        mounts = self.inspect(self.config.nextcloud, "Mounts")
        candidates = [m for m in mounts if PurePosixPath(directory).is_relative_to(m["Destination"])]
        require(bool(candidates), "The data directory is not backed by a known AIO mount")
        mount = max(candidates, key=lambda row: len(row["Destination"]))
        source = str(PurePosixPath(mount["Source"]) / PurePosixPath(directory).relative_to(mount["Destination"]))
        borg = self.inspect(self.config.borg, "Mounts")
        destinations = {m["Destination"]: m for m in borg}
        prefix = "/nextcloud_aio_volumes/"
        needed = {prefix + item for item in ("nextcloud_aio_nextcloud", "nextcloud_aio_database",
                  "nextcloud_aio_database_dump", "nextcloud_aio_mastercontainer", "nextcloud_aio_nextcloud_data")}
        require(needed.issubset(destinations), "The Borg container is missing required AIO backup volumes")
        require(destinations[prefix + "nextcloud_aio_nextcloud_data"]["Source"].rstrip("/") == source.rstrip("/"),
                "The Borg backup does not include this installation's actual data mount")
        return directory

    def selected_release(self, release: dict) -> None:
        """Check the target's ordinary native catalogue before changing its app."""
        selected = self.php(CATALOGUE)
        require(isinstance(selected, dict) and selected.get("version") == release["version"]
                and selected.get("download") == release["download"] and selected.get("isNightly") is False,
                "This installation's ordinary Store catalogue has not selected the exact release; retry after propagation")

    def verify_app(self, release: dict, expected_files: dict) -> None:
        """Verify native trusted integrity and every installed runtime file."""
        require(self.occ("config:app:get", APP_ID, "installed_version") == release["version"],
                "The installed app version differs from the accepted release")
        self.occ("integrity:check-app", APP_ID)
        path = self.occ("app:getpath", APP_ID)
        require(path.startswith("/") and "\n" not in path, "The native app path is invalid")
        require(self.php(MANIFEST, path) == expected_files, "Installed runtime files differ from the accepted signed archive")

    def update(self) -> None:
        """Perform one ordinary app-specific update, never a core or all-app upgrade."""
        self.occ("app:update", APP_ID, timeout=600)
