"""Pure ASGI middlewares (Correlation / Request ID propagation)."""

from __future__ import annotations

import uuid
from contextvars import ContextVar
from typing import Any

from starlette.datastructures import MutableHeaders

request_id_ctx: ContextVar[str | None] = ContextVar("request_id", default=None)


class RequestIdMiddleware:
    """Pure ASGI middleware gắn `X-Request-ID` cho mọi HTTP request/response và `contextvars`."""

    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return

        req_id: str | None = None
        for key, value in scope.get("headers", ()):
            if key.lower() == b"x-request-id":
                decoded = value.decode("latin-1").strip()
                if decoded:
                    req_id = decoded
                break

        if not req_id:
            req_id = f"req-{uuid.uuid4().hex[:16]}"

        scope.setdefault("state", {})["request_id"] = req_id
        token = request_id_ctx.set(req_id)

        async def send_wrapper(message: dict[str, Any]) -> None:
            if message.get("type") == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["X-Request-ID"] = req_id
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            request_id_ctx.reset(token)
