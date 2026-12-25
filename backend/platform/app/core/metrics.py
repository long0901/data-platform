from __future__ import annotations

import time
from typing import Any

from prometheus_client import CONTENT_TYPE_LATEST, Counter, Gauge, Histogram, generate_latest

HTTP_IN_FLIGHT_REQUESTS = Gauge(
    "http_server_in_flight_requests",
    "Current active in-flight HTTP requests",
)

HTTP_REQUESTS_TOTAL = Counter(
    "http_requests_total",
    "Total number of HTTP requests processed",
    labelnames=("method", "handler", "status"),
)

HTTP_REQUEST_DURATION_SECONDS = Histogram(
    "http_request_duration_seconds",
    "HTTP request latency distribution in seconds",
    labelnames=("method", "handler"),
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0),
)


def _fallback_handler(path: str) -> str:
    """Fallback chuẩn hóa đường dẫn cho request 404/unmatched (không có route template)."""
    parts = [p for p in path.strip("/").split("/") if p]
    if len(parts) >= 3 and parts[0] == "api" and parts[1] == "ingestion":
        return f"/api/ingestion/{parts[2]}"
    if len(parts) >= 2 and parts[0] == "api":
        return f"/api/{parts[1]}"
    return "/unmatched"


def _resolve_handler(scope: dict[str, Any], path: str) -> str:
    route = scope.get("route")
    route_path = getattr(route, "path", None)
    if isinstance(route_path, str) and route_path:
        root_path = scope.get("root_path", "")
        if root_path and not route_path.startswith(root_path):
            return f"{root_path.rstrip('/')}{route_path}"
        # FastAPI 0.141+ `_IncludedRouter` strips router prefix in child scope, so outer `scope["route"].path`
        # omits parent router prefixes (e.g., `/api`, `/api/vectors`). Reconstruct prefix from `path` segments.
        if ":path}" not in route_path:
            path_segs = [s for s in path.strip("/").split("/") if s]
            route_segs = [s for s in route_path.strip("/").split("/") if s]
            prefix_len = len(path_segs) - len(route_segs)
            if prefix_len > 0:
                prefix = "/" + "/".join(path_segs[:prefix_len])
                return f"{prefix}{route_path}"
        elif path.startswith("/api/") and not route_path.startswith("/api/"):
            return f"/api{route_path}"
        return route_path
    return _fallback_handler(path)


def render_metrics() -> tuple[bytes, str]:
    """Xuất payload Prometheus exposition format mới nhất kèm Content-Type chuẩn."""
    return generate_latest(), CONTENT_TYPE_LATEST


class PrometheusMetricsMiddleware:
    """Pure ASGI middleware ghi nhận in-flight gauge, request counter và latency histogram."""

    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "")
        if path == "/metrics":
            await self.app(scope, receive, send)
            return

        method = scope.get("method", "UNKNOWN")
        status_code = 500
        resolved_handler: str | None = None

        async def send_wrapper(message: dict[str, Any]) -> None:
            nonlocal status_code, resolved_handler
            if message.get("type") == "http.response.start":
                status_code = int(message.get("status", 500))
                resolved_handler = _resolve_handler(scope, path)
            await send(message)

        HTTP_IN_FLIGHT_REQUESTS.inc()
        start = time.perf_counter()
        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            duration = time.perf_counter() - start
            handler = resolved_handler or _resolve_handler(scope, path)
            status_group = f"{status_code // 100}xx"
            HTTP_REQUESTS_TOTAL.labels(method=method, handler=handler, status=status_group).inc()
            HTTP_REQUEST_DURATION_SECONDS.labels(method=method, handler=handler).observe(duration)
            HTTP_IN_FLIGHT_REQUESTS.dec()
