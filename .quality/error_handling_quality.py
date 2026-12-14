"""Error Handling & Resilience Quality Inspector — Kiểm soát tính kiên cường (Resilience), xử lý lỗi và an toàn tài nguyên.

Tuân thủ nguyên tắc /ponytail-review:
- Thuần Python standard library (ast, pathlib) — zero dependency, tốc độ quét siêu tốc < 0.15s.
- Bảo vệ triệt để 4 trụ cột Error Handling & Resilience:
  1. Anti-Bare Except: CẤM tuyệt đối bare 'except:' (bắt cả SystemExit/SIGTERM, chặn container shutdown).
  2. Swallowed Exceptions Ledger: Bắt các khối 'except Exception: pass/continue' để đưa vào cảnh báo review.
  3. Mandatory HTTP Timeout: Bắt buộc 100% requests.* và httpx.* phải có timeout=... (chống treo worker thread).
  4. Mandatory DB Connect Timeout: Bắt buộc 100% psycopg2.connect/asyncpg phải có connect_timeout=... (chống hang connection).
"""
from __future__ import annotations

import argparse
import ast
import pathlib
import sys
from typing import Any


def validate_python_error_handling(path: pathlib.Path) -> tuple[list[str], list[str]]:
    """Phân tích AST file Python để kiểm tra các chuẩn Error Handling & Resilience qua ast.walk."""
    errors: list[str] = []
    warnings: list[str] = []
    try:
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    except Exception as e:
        return [f"{path}: Lỗi phân tích cú pháp AST — {e}"], []

    fname = str(path)
    http_methods = {"get", "post", "put", "delete", "patch", "head", "request"}
    for node in ast.walk(tree):
        if isinstance(node, ast.Try):
            for h in node.handlers:
                if h.type is None:
                    errors.append(
                        f"{fname}:{h.lineno}: Cấm sử dụng bare 'except:' — "
                        f"cú pháp này bắt cả SystemExit và KeyboardInterrupt, ngăn cản container shutdown gracefully khi nhận SIGTERM. "
                        f"Bắt buộc chỉ định rõ Exception class cụ thể hoặc 'except Exception:'."
                    )
                elif len(h.body) == 1 and isinstance(h.body[0], (ast.Pass, ast.Continue)):
                    exc = getattr(h.type, "id", None) or getattr(h.type, "attr", "")
                    if exc in {"Exception", "BaseException"}:
                        warnings.append(
                            f"{fname}:{h.lineno}: Swallowed exception — khối 'except {exc}: {type(h.body[0]).__name__.lower()}' "
                            f"nuốt lỗi âm thầm mà không log qua logger.*, không conn.rollback() và không re-raise. "
                            f"Khuyến nghị ghi nhận lỗi hoặc thu hẹp phạm vi ngoại lệ (như except (ValueError, OSError): pass)."
                        )
                    else:
                        warnings.append(
                            f"{fname}:{h.lineno}: Bỏ qua ngoại lệ cụ thể '{exc}' bằng pass. "
                            f"Khuyến nghị ghi log logger.debug() hoặc chú thích lý do bỏ qua."
                        )
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and isinstance(node.func.value, ast.Name):
            val_id, attr = node.func.value.id, node.func.attr
            if val_id in {"requests", "httpx"} and attr in http_methods:
                if not any(kw.arg == "timeout" for kw in node.keywords):
                    errors.append(
                        f"{fname}:{node.lineno}: Lệnh gọi HTTP '{val_id}.{attr}()' thiếu tham số 'timeout=' bắt buộc. "
                        f"Mặc định Python requests sẽ chờ vô tận (hang forever) nếu endpoint bị đơ, làm cạn kiệt thread pool."
                    )
            elif val_id in {"psycopg2", "asyncpg", "pg"} and attr == "connect":
                if not any(kw.arg in {"connect_timeout", "timeout"} for kw in node.keywords):
                    errors.append(
                        f"{fname}:{node.lineno}: Lệnh kết nối Database '{val_id}.connect()' thiếu tham số 'connect_timeout=' bắt buộc. "
                        f"Nguy cơ treo kết nối process khi xảy ra sự cố mạng hoặc cơ sở dữ liệu khởi động lại."
                    )

    return errors, warnings


def inspect_repository_error_handling(repo_root: pathlib.Path) -> tuple[bool, list[str], list[str], dict[str, int]]:
    """Quét toàn bộ repository để kiểm tra chất lượng xử lý lỗi (Error Handling Quality)."""
    all_errors: list[str] = []
    all_warnings: list[str] = []
    stats = {
        "backend_files_checked": 0,
        "airflow_files_checked": 0,
    }

    target_dirs = [
        (repo_root / "backend" / "platform" / "app", "backend_files_checked"),
        (repo_root / "backend" / "airflow" / "dags", "airflow_files_checked"),
    ]
    ignored_subdirs = {"__pycache__", "tests"}

    for tdir, stat_key in target_dirs:
        if not tdir.exists():
            continue
        for py_file in tdir.rglob("*.py"):
            try:
                rel_parts = set(py_file.relative_to(repo_root).parts)
            except ValueError:
                continue
            if rel_parts & ignored_subdirs:
                continue

            stats[stat_key] += 1
            errs, warns = validate_python_error_handling(py_file)
            all_errors.extend(errs)
            all_warnings.extend(warns)

    is_success = len(all_errors) == 0
    return is_success, all_errors, all_warnings, stats


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Error Handling & Resilience Quality Inspector cho Archetype Data Platform")
    parser.add_argument(
        "--root",
        type=str,
        default=".",
        help="Thư mục gốc của repository (mặc định: .)",
    )
    args = parser.parse_args(argv)
    root_path = pathlib.Path(args.root).resolve()

    print("=" * 72)
    print(f"🛡️  ERROR HANDLING & RESILIENCE QUALITY INSPECTOR: {root_path}")
    print("=" * 72)

    is_success, errors, warnings, stats = inspect_repository_error_handling(root_path)

    print(f"📊 Backend Files Checked : {stats['backend_files_checked']}")
    print(f"📊 Airflow Files Checked : {stats['airflow_files_checked']}")
    print("-" * 72)

    if warnings:
        print(f"⚠️  CẢNH BÁO RESILIENCE ({len(warnings)} cảnh báo):")
        for w in warnings:
            print(f"  [WARN] {w}")
        print("-" * 72)

    if errors:
        print(f"❌ PHÁT HIỆN {len(errors)} LỖI XỬ LÝ LỖI NGHIÊM TRỌNG:")
        for e in errors:
            print(f"  [ERROR] {e}")
        print("=" * 72)
        return 1

    print("✅ TOÀN BỘ MÃ NGUỒN ĐẠT TIÊU CHUẨN XỬ LÝ LỖI & KIÊN CƯỜNG (RESILIENCE QUALITY)!")
    print("=" * 72)
    return 0


if __name__ == "__main__":
    sys.exit(main())
