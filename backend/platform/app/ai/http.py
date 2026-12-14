"""Small safety boundary for outbound AI provider requests."""

from __future__ import annotations

import urllib.request
from urllib.parse import urlsplit


def validate_http_url(url: str) -> str:
    """Allow only absolute HTTP(S) URLs for provider traffic."""
    parsed = urlsplit(url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("provider URL must use an absolute http or https URL")
    return url


def urlopen(request: urllib.request.Request, **kwargs):
    """Open a validated provider request using urllib's default TLS checks."""
    validate_http_url(request.full_url)
    return urllib.request.urlopen(request, **kwargs)  # noqa: S310
