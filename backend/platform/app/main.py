from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.gzip import GZipMiddleware
from starlette.responses import JSONResponse, Response

from app.ai.gateway_router import router as gateway_router
from app.ai.vector_router import router as vector_router
from app.api import router
from app.config import get_settings, validate_startup_config
from app.metrics import PrometheusMetricsMiddleware, collector

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    validate_startup_config(settings)
    if settings.api_token is None:
        logger.warning("PLATFORM_API_TOKEN is not set — API is running in unauthenticated dev mode")
    try:
        from app.ai.playbooks import init_playbooks_schema

        init_playbooks_schema()
    except Exception as e:
        logger.warning("Could not auto-initialize playbooks schema on startup: %s", e)
    yield


import uuid

from starlette.middleware.base import BaseHTTPMiddleware


class RequestIdMiddleware(BaseHTTPMiddleware):
    """Middleware gắn X-Request-ID (Correlation ID) cho mọi request để phục vụ distributed tracing & logging."""

    async def dispatch(self, request: Request, call_next):
        req_id = request.headers.get("X-Request-ID") or f"req-{uuid.uuid4().hex[:16]}"
        request.state.request_id = req_id
        response = await call_next(request)
        response.headers["X-Request-ID"] = req_id
        return response


app = FastAPI(title="Declarative Data Platform API", version="2.0.0", lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(PrometheusMetricsMiddleware)
app.add_middleware(RequestIdMiddleware)


@app.exception_handler(Exception)
async def global_unhandled_exception_handler(request: Request, exc: Exception):
    """Bắt unhandled exceptions để không rò rỉ traceback ra ngoài và đảm bảo format chuẩn {"detail": "..."}."""
    if isinstance(exc, (StarletteHTTPException, RequestValidationError)):
        raise exc
    logger.exception("Unhandled server error on %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error"},
    )


app.include_router(router)
app.include_router(vector_router)
app.include_router(gateway_router)


@app.get("/metrics", include_in_schema=False)
def get_metrics():
    """Prometheus metrics endpoint."""
    return Response(
        content=collector.generate_prometheus_text(),
        media_type="text/plain; version=0.0.4; charset=utf-8",
    )
