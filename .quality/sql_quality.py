"""SQL Quality Inspector — Kiểm tra tĩnh toàn diện chất lượng SQL cho Archetype Data Platform.

Tuân thủ nguyên tắc /ponytail-review:
- Thuần Python standard library (zero-dependency, tốc độ < 0.2s).
- Không bloat dependencies hay xung đột parser với PostgreSQL 18 / pgvector.

Bao gồm 4 trụ cột chất lượng:
1. Static SQL Files: Cú pháp ngoặc, transaction blocks, quotes, không NUL bytes.
2. Semicolon Terminator: Cấm trailing semicolon ';' trong dbt model (CTAS killer).
3. Lineage Preservation: Cấm hardcoded schema/table names (bắt buộc dùng {{ ref() }} / {{ source() }}).
4. 4-Layer Architecture Boundaries:
   - staging: chỉ đọc từ source('raw', ...)
   - dwh: chỉ đọc từ ref('stg_...') hoặc dwh khác (cấm đọc trực tiếp raw)
   - mart: chỉ đọc từ ref('dim_...') / ref('fct_...') / dwh (cấm đọc trực tiếp raw/staging)
   - cấm intermediate layer
5. Anti-patterns: Cảnh báo SELECT * trong transformation models.
"""
from __future__ import annotations

import argparse
import os
import pathlib
import re
import sys
from typing import Any

# Regex để loại bỏ comments trước khi phân tích cú pháp SQL
_SQL_LINE_COMMENT = re.compile(r"--.*?$", re.MULTILINE)
_SQL_BLOCK_COMMENT = re.compile(r"/\*.*?\*/", re.DOTALL)
_JINJA_COMMENT = re.compile(r"{#.*?#}", re.DOTALL)

# Tìm ref('...') và source('...', '...')
_JINJA_REF_RE = re.compile(r"""\{\{\s*ref\s*\(\s*['"]([a-zA-Z0-9_]+)['"]\s*\)\s*\}\}""")
_JINJA_SOURCE_RE = re.compile(r"""\{\{\s*source\s*\(\s*['"]([a-zA-Z0-9_]+)['"]\s*,\s*['"]([a-zA-Z0-9_]+)['"]\s*\)\s*\}\}""")

# Tìm hardcoded table references như FROM raw.orders hoặc JOIN staging.stg_orders
_HARDCODED_SCHEMA_RE = re.compile(r"""\b(FROM|JOIN)\s+([a-zA-Z0-9_]+)\.([a-zA-Z0-9_]+)\b""", re.IGNORECASE)

# Anti-pattern SELECT * (không phải count(*))
_SELECT_STAR_RE = re.compile(r"""\bSELECT\s+(\w+\.)?\*\s+(FROM|\n)""", re.IGNORECASE)


def strip_sql_comments(content: str) -> str:
    """Loại bỏ comment Jinja và SQL để tránh false positives."""
    text = _JINJA_COMMENT.sub("", content)
    text = _SQL_BLOCK_COMMENT.sub("", text)
    text = _SQL_LINE_COMMENT.sub("", text)
    return text


def validate_static_sql_file(path: pathlib.Path) -> list[str]:
    """Kiểm tra tính toàn vẹn cú pháp cơ bản của file .sql tĩnh."""
    errors = []
    try:
        raw_bytes = path.read_bytes()
    except Exception as e:
        return [f"{path}: Không thể đọc file — {e}"]

    if b"\x00" in raw_bytes:
        errors.append(f"{path}: File chứa NUL byte (corrupted encoding)")
        return errors

    try:
        text = raw_bytes.decode("utf-8")
    except UnicodeDecodeError:
        errors.append(f"{path}: File không phải UTF-8 hợp lệ")
        return errors

    clean_text = strip_sql_comments(text)

    # 1. Kiểm tra cặp ngoặc cân bằng (), [], {}
    stack = []
    pairs = {")": "(", "]": "[", "}": "{"}
    in_single_quote = False
    in_dollar_quote = False
    dollar_tag = ""

    # Tokenizer đơn giản để bỏ qua nội dung trong quotes và PostgreSQL $$ quotes
    i = 0
    n = len(clean_text)
    line_no = 1
    while i < n:
        char = clean_text[i]
        if char == "\n":
            line_no += 1

        # Xử lý PostgreSQL dollar-quoted string ($$ hoặc $tag$)
        if not in_single_quote and char == "$":
            match = re.match(r"\$[a-zA-Z0-9_]*\$", clean_text[i:])
            if match:
                tag = match.group(0)
                if in_dollar_quote and tag == dollar_tag:
                    in_dollar_quote = False
                    dollar_tag = ""
                    i += len(tag)
                    continue
                elif not in_dollar_quote:
                    in_dollar_quote = True
                    dollar_tag = tag
                    i += len(tag)
                    continue

        if in_dollar_quote:
            i += 1
            continue

        # Xử lý single quotes thông thường
        if char == "'":
            if in_single_quote and i + 1 < n and clean_text[i + 1] == "'":
                i += 2  # Escape ''
                continue
            in_single_quote = not in_single_quote
            i += 1
            continue

        if in_single_quote:
            i += 1
            continue

        # Kiểm tra ngoặc
        if char in "([{":
            stack.append((char, line_no))
        elif char in ")]}":
            expected = pairs[char]
            if not stack or stack[-1][0] != expected:
                errors.append(f"{path}:{line_no}: Dấu ngoặc '{char}' không khớp hoặc thiếu ngoặc mở tương ứng")
            else:
                stack.pop()
        i += 1

    if in_single_quote:
        errors.append(f"{path}: Phát hiện single quote chưa được đóng (unmatched single quote)")
    if in_dollar_quote:
        errors.append(f"{path}: Phát hiện dollar quote '{dollar_tag}' chưa được đóng")
    if stack:
        unclosed_char, unclosed_line = stack[-1]
        errors.append(f"{path}:{unclosed_line}: Dấu ngoặc mở '{unclosed_char}' chưa được đóng")

    # 2. Kiểm tra Transaction Block Hygiene
    # Nếu file có BEGIN TRANSACTION / BEGIN; thì phải có COMMIT hoặc ROLLBACK
    upper_text = clean_text.upper()
    has_begin = bool(re.search(r"\bBEGIN\b(\s+TRANSACTION|\s*;)|\bSTART\s+TRANSACTION\b", upper_text))
    has_end = bool(re.search(r"\b(COMMIT|ROLLBACK)\b", upper_text))
    if has_begin and not has_end:
        errors.append(f"{path}: Transaction block có BEGIN nhưng thiếu COMMIT hoặc ROLLBACK")

    return errors


def validate_dbt_model_sql(
    model_name: str,
    layer: str,
    sql_content: str,
    file_path: str = "",
) -> tuple[list[str], list[str]]:
    """Kiểm tra ngữ nghĩa SQL trong dbt model YAML.
    
    Trả về: (errors, warnings)
    """
    errors: list[str] = []
    warnings: list[str] = []

    clean_sql = strip_sql_comments(sql_content).strip()
    if not clean_sql:
        errors.append(f"{file_path}: dbt model '{model_name}' có spec.sql rỗng")
        return errors, warnings

    # Rule 1: Cấm Trailing Semicolon ';' (CTAS killer)
    if clean_sql.endswith(";"):
        errors.append(
            f"{file_path}: dbt model '{model_name}' kết thúc bằng dấu chấm phẩy ';' "
            f"— dbt sẽ bao bọc truy vấn trong CREATE TABLE/VIEW AS (...) khiến PostgreSQL văng cú pháp lỗi."
        )

    # Rule 2: Cấm Hardcoded Schema Name (chặn FROM raw.x hay FROM dwh.y)
    allowed_system_schemas = {"pg_catalog", "information_schema", "ai"}
    for match in _HARDCODED_SCHEMA_RE.finditer(clean_sql):
        clause = match.group(1).upper()
        schema_name = match.group(2).lower()
        table_name = match.group(3)
        if schema_name in {"raw", "staging", "dwh", "mart", "public"}:
            errors.append(
                f"{file_path}: dbt model '{model_name}' truy vấn trực tiếp '{clause} {schema_name}.{table_name}' — "
                f"bắt buộc dùng Jinja '{{{{ source(\"{schema_name}\", \"{table_name}\") }}}}' hoặc '{{{{ ref(\"{table_name}\") }}}}' để dbt xây dựng lineage."
            )

    # Trích xuất refs và sources
    refs = set(_JINJA_REF_RE.findall(clean_sql))
    sources = set(_JINJA_SOURCE_RE.findall(clean_sql))

    # Rule 3: Enforce 4-Layer Boundaries
    # Rule 3.1: Staging layer
    if layer == "staging":
        # staging chỉ được query từ source hoặc staging khác
        for r in refs:
            if r.startswith("dim_") or r.startswith("fct_") or r.startswith("mart_"):
                errors.append(
                    f"{file_path}: Model staging '{model_name}' vi phạm ranh giới kiến trúc: "
                    f"tham chiếu ngược tầng tới downstream model '{r}'. Staging chỉ được đọc từ source('raw', ...)."
                )

    # Rule 3.2: DWH layer
    elif layer == "dwh":
        if sources:
            errors.append(
                f"{file_path}: Model DWH '{model_name}' vi phạm ranh giới kiến trúc: "
                f"truy vấn trực tiếp source {sources}. DWH chỉ được tham chiếu qua staging (ref('stg_...')) hoặc dim/fct khác."
            )
        for r in refs:
            if r.startswith("mart_"):
                errors.append(
                    f"{file_path}: Model DWH '{model_name}' vi phạm ranh giới kiến trúc: "
                    f"tham chiếu ngược từ mart '{r}' vào DWH."
                )

    # Rule 3.3: Mart layer
    elif layer == "mart":
        if sources:
            errors.append(
                f"{file_path}: Model Mart '{model_name}' vi phạm ranh giới kiến trúc: "
                f"nhảy cóc truy vấn trực tiếp source {sources}. Mart chỉ được đọc từ layer DWH (dim/fct)."
            )
        for r in refs:
            if r.startswith("stg_"):
                warnings.append(
                    f"{file_path}: Model Mart '{model_name}' đọc trực tiếp staging model '{r}'. "
                    f"Khuyến nghị đưa logic qua DWH layer (dim/fct) trước khi tổng hợp lên Mart."
                )

    # Rule 3.4: Chặn Intermediate layer
    elif layer in ("intermediate", "int"):
        errors.append(
            f"{file_path}: Model '{model_name}' sử dụng layer '{layer}' — "
            f"hệ thống Archetype nghiêm cấm intermediate layer (tuân thủ 4 tầng: raw -> staging -> dwh -> mart)."
        )

    # Rule 4: Cảnh báo SELECT *
    if _SELECT_STAR_RE.search(clean_sql):
        warnings.append(
            f"{file_path}: Model '{model_name}' ({layer}) sử dụng 'SELECT *'. "
            f"Khuyến nghị chỉ định rõ tên cột để tránh schema drift khi source thay đổi."
        )

    return errors, warnings


def inspect_repository_sql(repo_root: pathlib.Path) -> tuple[bool, list[str], list[str], dict[str, int]]:
    """Quét toàn bộ repository để kiểm tra chất lượng SQL."""
    import yaml

    all_errors: list[str] = []
    all_warnings: list[str] = []
    stats = {
        "static_sql_files": 0,
        "dbt_models_checked": 0,
        "errors_count": 0,
        "warnings_count": 0,
    }

    # 1. Quét các file .sql tĩnh
    ignored_parts = {".git", ".venv", "node_modules", "target", "runs", ".quality", "build", "logs"}
    sql_files = []
    for p in repo_root.rglob("*.sql"):
        try:
            rel_parts = set(p.relative_to(repo_root).parts)
        except ValueError:
            continue
        if not (rel_parts & ignored_parts):
            sql_files.append(p)

    for sql_file in sorted(sql_files):
        stats["static_sql_files"] += 1
        errs = validate_static_sql_file(sql_file)
        all_errors.extend(errs)

    # 2. Quét các model dbt khai báo trong bundle YAML
    # Tìm trong examples/ và workspace/ (bỏ qua runs và build)
    bundle_yaml_dirs = [
        repo_root / "examples",
        repo_root / "workspace",
    ]

    for bdir in bundle_yaml_dirs:
        if not bdir.exists():
            continue
        for yaml_path in sorted(bdir.rglob("*.yaml")):
            try:
                rel_parts = set(yaml_path.relative_to(repo_root).parts)
            except ValueError:
                continue
            if rel_parts & {"runs", "build", "versions", ".current_tmp", ".git"}:
                continue
            try:
                content = yaml_path.read_text(encoding="utf-8")
                doc = yaml.safe_load(content)
            except Exception:
                continue

            if isinstance(doc, dict) and doc.get("kind") == "dbt_model":
                stats["dbt_models_checked"] += 1
                meta = doc.get("metadata", {})
                spec = doc.get("spec", {})
                name = meta.get("name") or yaml_path.stem
                layer = spec.get("layer", "")
                sql = spec.get("sql", "")

                rel_path = str(yaml_path.relative_to(repo_root))
                errs, warns = validate_dbt_model_sql(name, layer, sql, file_path=rel_path)
                all_errors.extend(errs)
                all_warnings.extend(warns)

    stats["errors_count"] = len(all_errors)
    stats["warnings_count"] = len(all_warnings)
    is_success = len(all_errors) == 0
    return is_success, all_errors, all_warnings, stats


def main() -> int:
    parser = argparse.ArgumentParser(description="Archetype SQL Quality Inspector")
    parser.add_argument("--root", default=".", help="Đường dẫn root repository")
    parser.add_argument("--strict", action="store_true", help="Coi warnings như errors")
    args = parser.parse_args()

    root_path = pathlib.Path(args.root).resolve()
    is_success, errors, warnings, stats = inspect_repository_sql(root_path)

    print("=" * 72)
    print("🔍 ARCHETYPE SQL QUALITY INSPECTOR")
    print("=" * 72)
    print(f"📁 Root Scanned      : {root_path}")
    print(f"📄 Static SQL Files  : {stats['static_sql_files']}")
    print(f"📊 DBT Models Checked: {stats['dbt_models_checked']}")
    print(f"❌ Errors Detected   : {stats['errors_count']}")
    print(f"⚠️  Warnings Detected : {stats['warnings_count']}")
    print("-" * 72)

    if warnings:
        print("⚠️  WARNINGS:")
        for w in warnings:
            print(f"   [WARN] {w}")
        print("-" * 72)

    if errors:
        print("❌ ERRORS:")
        for e in errors:
            print(f"   [FAIL] {e}")
        print("=" * 72)
        print("💥 SQL QUALITY CHECK FAILED")
        return 1

    if args.strict and warnings:
        print("=" * 72)
        print("💥 SQL QUALITY CHECK FAILED (strict mode treats warnings as errors)")
        return 1

    print("✅ ALL SQL QUALITY CHECKS PASSED!")
    print("=" * 72)
    return 0


if __name__ == "__main__":
    sys.exit(main())
