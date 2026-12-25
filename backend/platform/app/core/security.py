"""Authentication & API token verification dependencies."""

from __future__ import annotations

import hmac

from fastapi import Depends, Header, HTTPException

from app.core.config import Settings, get_settings


def check_token(
    x_api_token: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> None:
    """Xác thực header `X-API-Token` bằng `hmac.compare_digest` (chống timing attack).

    - `api_token is None`: dev mode (cho phép truy cập, đã log warning lúc startup).
    - `api_token` có giá trị: bắt buộc khớp tuyệt đối.
    """
    if settings.api_token is None:
        return
    expected = settings.api_token.get_secret_value()
    if not (x_api_token and hmac.compare_digest(x_api_token, expected)):
        raise HTTPException(status_code=401, detail="X-API-Token không hợp lệ")
