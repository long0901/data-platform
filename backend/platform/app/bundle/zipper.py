"""Zip I/O cho workspace bundle."""

from __future__ import annotations

import io
import zipfile
from collections.abc import Mapping
from pathlib import PurePosixPath


def zip_entries(files: Mapping[str, str | bytes]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        for path, content in files.items():
            zf.writestr(path.replace("\\", "/"), content)
    return buffer.getvalue()


MAX_ZIP_MEMBERS = 2000
MAX_TOTAL_UNCOMPRESSED = 200 * 1024 * 1024  # 200MB


def _is_safe_member(name: str) -> bool:
    """Chặn zip-slip: member tuyệt đối (vd '/etc/passwd') hoặc chứa '..' thoát ra ngoài
    thư mục giải nén (vd 'pipelines/../../../../etc/x'). z.namelist() trả nguyên văn
    không sanitize gì — nếu không chặn ở đây, store.create_version() sẽ ghi thẳng ra
    ngoài workspace khi caller nối chuỗi 'rel' vào path đích."""
    posix = PurePosixPath(name)
    if posix.is_absolute():
        return False
    return ".." not in posix.parts


def unzip_entries(data: bytes) -> dict[str, bytes]:
    out: dict[str, bytes] = {}
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        infolist = z.infolist()
        if len(infolist) > MAX_ZIP_MEMBERS:
            raise ValueError(f"bundle chứa quá {MAX_ZIP_MEMBERS} files (nhận {len(infolist)})")
        total_size = sum(info.file_size for info in infolist)
        if total_size > MAX_TOTAL_UNCOMPRESSED:
            raise ValueError(
                f"tổng dung lượng giải nén ({total_size} bytes) vượt quá giới hạn {MAX_TOTAL_UNCOMPRESSED} bytes"
            )
        for info in infolist:
            name = info.filename.replace("\\", "/")
            if name.endswith("/"):
                continue
            if not _is_safe_member(name):
                raise ValueError(f"bundle chứa entry không an toàn (path traversal/zip-slip): {name!r}")
            out[name] = z.read(info.filename)
    return out
