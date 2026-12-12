"""Do not redirect authenticated GitLab API reads to another endpoint."""
from urllib.request import HTTPRedirectHandler


class NoRedirect(HTTPRedirectHandler):
    """Reject redirects instead of forwarding protected release credentials."""

    def redirect_request(self, request, response, code, message, headers, new_url):
        """Keep the original authenticated origin authoritative."""
        return None
