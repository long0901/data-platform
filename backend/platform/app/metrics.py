"""Prometheus metrics instrumentation for Data Platform API.

Pure Python, thread-safe, standard Prometheus text exposition format (v0.0.4).
"""

from __future__ import annotations

import time
from collections import defaultdict
from threading import Lock

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request


class MetricsCollector:
    def __init__(self):
        self._lock = Lock()
        # http_requests_total: (method, handler, status) -> count
        self.http_requests_total = defaultdict(int)
        # http_request_duration_seconds: (method, handler) -> (count, sum_seconds)
        self.http_request_duration: defaultdict[tuple[str, str], list[float]] = defaultdict(lambda: [0.0, 0.0])
        # active requests
        self.active_requests = 0
        # platform custom metrics
        self.platform_plan_total = defaultdict(int)
        self.platform_apply_total = defaultdict(int)
        self.platform_apply_duration_sum = 0.0
        self.platform_apply_duration_count = 0

    def record_request(self, method: str, handler: str, status_code: int, duration: float):
        status_group = f"{status_code // 100}xx"
        with self._lock:
            self.http_requests_total[(method, handler, status_group)] += 1
            entry = self.http_request_duration[(method, handler)]
            entry[0] += 1
            entry[1] += duration

    def inc_active(self):
        with self._lock:
            self.active_requests += 1

    def dec_active(self):
        with self._lock:
            self.active_requests = max(0, self.active_requests - 1)

    def record_plan(self, outcome: str):
        with self._lock:
            self.platform_plan_total[outcome] += 1

    def record_apply(self, outcome: str, duration: float):
        with self._lock:
            self.platform_apply_total[outcome] += 1
            self.platform_apply_duration_count += 1
            self.platform_apply_duration_sum += duration

    def generate_prometheus_text(self) -> str:
        lines = []
        with self._lock:
            # Active requests gauge
            lines.append("# HELP http_server_in_flight_requests Current active in-flight requests")
            lines.append("# TYPE http_server_in_flight_requests gauge")
            lines.append(f"http_server_in_flight_requests {self.active_requests}")

            # HTTP requests total counter
            lines.append("# HELP http_requests_total Total number of HTTP requests processed")
            lines.append("# TYPE http_requests_total counter")
            for (m, h, s), count in self.http_requests_total.items():
                lines.append(f'http_requests_total{{method="{m}",handler="{h}",status="{s}"}} {count}')

            # HTTP request duration
            lines.append("# HELP http_request_duration_seconds Summary of request latencies")
            lines.append("# TYPE http_request_duration_seconds summary")
            for (m, h), (count, sum_dur) in self.http_request_duration.items():
                lines.append(f'http_request_duration_seconds_count{{method="{m}",handler="{h}"}} {count}')
                lines.append(f'http_request_duration_seconds_sum{{method="{m}",handler="{h}"}} {sum_dur:.6f}')

            # Platform plan
            lines.append("# HELP platform_plan_total Total number of declarative plans generated")
            lines.append("# TYPE platform_plan_total counter")
            for outcome, count in self.platform_plan_total.items():
                lines.append(f'platform_plan_total{{outcome="{outcome}"}} {count}')

            # Platform apply
            lines.append("# HELP platform_apply_total Total number of declarative applies executed")
            lines.append("# TYPE platform_apply_total counter")
            for outcome, count in self.platform_apply_total.items():
                lines.append(f'platform_apply_total{{outcome="{outcome}"}} {count}')

        lines.append("")
        return "\n".join(lines)


collector = MetricsCollector()


class PrometheusMetricsMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        # Ignore metrics scraping from counting itself in duration
        path = request.url.path
        if path == "/metrics":
            return await call_next(request)

        # Normalize handler to avoid high cardinality
        # Group dynamic paths: /api/ingestion/sources/{name} -> /api/ingestion/sources/:name
        handler = path
        parts = path.strip("/").split("/")
        if len(parts) >= 3 and parts[0] == "api" and parts[1] == "ingestion":
            handler = f"/api/ingestion/{parts[2]}"
        elif len(parts) >= 2 and parts[0] == "api":
            handler = f"/api/{parts[1]}"

        collector.inc_active()
        start = time.time()
        try:
            response = await call_next(request)
            collector.record_request(request.method, handler, response.status_code, time.time() - start)
            return response
        except Exception:
            collector.record_request(request.method, handler, 500, time.time() - start)
            raise
        finally:
            collector.dec_active()
