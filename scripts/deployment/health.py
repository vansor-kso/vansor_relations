"""Read-only authenticated HTTP acceptance without exposing workspace contents."""

from __future__ import annotations

import base64
import json
import urllib.request

from .config import Config, DeploymentError, require


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """Keep the app password on its explicitly configured HTTPS origin."""

    def redirect_request(self, request, response, code, message, headers, new_url):
        """A reverse-proxy redirect needs configuration correction, not credential forwarding."""
        return None


def check_health(config: Config, password: str, expected_version: str, *, opener=None) -> dict:
    """Check core status and the selected workspace's bootstrap using GET requests only."""
    opener = opener or urllib.request.build_opener(NoRedirect())
    auth = base64.b64encode((config.health_user + ":" + password).encode()).decode()
    checks = [
        (config.base_url + "/status.php", {}),
        (config.base_url + "/index.php/apps/vansor_relations/api/v1/bootstrap",
         {"Authorization": "Basic " + auth, "OCS-APIRequest": "true", "X-Vansor-Workspace": config.workspace_id}),
    ]
    results = []
    try:
        for url, headers in checks:
            with opener.open(urllib.request.Request(url, headers=headers), timeout=30) as response:
                require(response.status == 200, "A read-only HTTP health check did not succeed")
                payload = response.read(2_000_001)
                require(len(payload) <= 2_000_000, "A health response exceeded its limit")
                results.append(json.loads(payload))
    except DeploymentError:
        raise
    except Exception:
        raise DeploymentError("Read-only HTTPS health failed; inspect the private service or health credentials") from None
    status, boot = results
    require(status.get("installed") is True and status.get("maintenance") is False
            and status.get("needsDbUpgrade") is False, "Nextcloud HTTP status is not healthy")
    require(boot.get("mode") == "nextcloud" and boot.get("version") == expected_version
            and boot.get("workspace", {}).get("id") == config.workspace_id,
            "Authenticated bootstrap does not match the requested version and workspace")
    return {"status": "passed", "readOnly": True, "bootstrapVersion": expected_version,
            "workspaceAccessVerified": True, "httpStatus": 200}
