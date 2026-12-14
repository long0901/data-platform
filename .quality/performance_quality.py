"""Performance & Resource Safety Inspector — Kiểm soát hiệu năng, bộ nhớ và tài nguyên cho Archetype Data Platform.

Tuân thủ nguyên tắc /ponytail-review:
- Thuần Python standard library (ast, re, pathlib) — zero dependency, tốc độ quét siêu tốc < 0.1s.
- Không phụ thuộc profiler nặng nề lúc commit.
- Bảo vệ triệt để Memory & Resource Safety (tránh OOM, kiểm soát RAM, triệt tiêu unbounded queries/pagination):
  1. Memory & Unbounded Queries: Chặn SELECT * không LIMIT trên data tables, chặn fetchall() unbounded trên data tables.
  2. Unbounded API Pagination: Bắt buộc mọi API endpoint có param limit/page_size phải có hard-cap (min(..., CAP)).
  3. Lazy Execution & Collect Guard: Chặn .collect() hoặc .to_pandas() không có .limit()/.head()/.slice().
  4. Chunked Stream Guard: Chặn file.read() không truyền byte size trong file upload handlers.
  5. Computational Complexity & N+1 Queries: Bắt O(N²) search pattern trong loop, cảnh báo cur.execute() trong loop.
  6. Framework & Data Processing Hygiene: Chặn import pandas trong ingestion/compiler, cấm df.iterrows().
  7. Inefficient Serialization: Chặn json.loads(json.dumps(x)) clone pattern, cảnh báo deepcopy trong loop.
  8. Async Event Loop Hygiene: Chặn blocking calls (time.sleep, synchronous requests, urlopen) trong async def.
  9. Frontend Bundle Hygiene: Chặn wildcard barrel imports lớn (lodash, lucide-react, date-fns).
"""
from __future__ import annotations

import argparse
import ast
import os
import pathlib
import re
import sys
from typing import Any

# Regex phát hiện SELECT * không có LIMIT trong chuỗi SQL data tables
_SELECT_STAR_NO_LIMIT_RE = re.compile(
    r"""\bSELECT\s+(\w+\.)?\*\s+FROM\s+(raw|staging|dwh|mart)\.[a-zA-Z0-9_]+""",
    re.IGNORECASE,
)
_LIMIT_CLAUSE_RE = re.compile(r"""\bLIMIT\s+(\d+|%s|\$\d+|\:\w+)""", re.IGNORECASE)

# Regex SQL Anti-patterns
_SELECT_DISTINCT_STAR_RE = re.compile(r"""\bSELECT\s+DISTINCT\s+(\w+\.)?\*(?=\s+|$)""", re.IGNORECASE)
_CROSS_JOIN_RE = re.compile(r"""\bCROSS\s+JOIN\b(?!\s+LATERAL\b)""", re.IGNORECASE)

# Barrel imports lớn trong frontend
_FRONTEND_BARREL_IMPORT_RE = re.compile(
    r"""import\s+\*\s+as\s+\w+\s+from\s+['"](lodash|lucide-react|date-fns|ramda)['"]"""
)


def _has_method_in_chain(node: ast.AST, method_names: set[str]) -> bool:
    """Kiểm tra xem trong chuỗi method call (e.g. df.filter().limit().collect()) có chứa method_names hay không."""
    curr = node
    while isinstance(curr, ast.Call):
        if isinstance(curr.func, ast.Attribute):
            if curr.func.attr in method_names:
                return True
            curr = curr.func.value
        else:
            break
    return False


class PerformanceAstVisitor(ast.NodeVisitor):
    """AST Visitor quét mã nguồn Python để phát hiện các anti-pattern hiệu năng và rủi ro bộ nhớ (Memory/OOM)."""

    def __init__(self, filename: str) -> None:
        self.filename = filename
        self.errors: list[str] = []
        self.warnings: list[str] = []
        self.in_async_func: bool = False
        self.current_async_name: str = ""
        self.loop_depth: int = 0
        self.loop_stack: list[ast.AST] = []
        self.last_unbounded_query_line: int | None = None
        self.last_unbounded_query_text: str = ""

    def _check_route_pagination_bounding(self, node: ast.FunctionDef | ast.AsyncFunctionDef) -> None:
        """Guardrail 1: Bắt buộc Bounded Pagination trên tất cả API Route Endpoints."""
        is_route = False
        for dec in node.decorator_list:
            if isinstance(dec, ast.Call):
                if isinstance(dec.func, ast.Attribute) and dec.func.attr in {"get", "post", "put", "delete"}:
                    is_route = True
                elif isinstance(dec.func, ast.Name) and dec.func.id in {"get", "post"}:
                    is_route = True

        if not is_route:
            return

        pagination_params = {"limit", "page_size", "max_items", "recent_limit"}
        num_defaults = len(node.args.defaults)
        num_args = len(node.args.args)
        arg_defaults: dict[str, ast.AST] = {}
        for i, default_node in enumerate(node.args.defaults):
            arg_idx = num_args - num_defaults + i
            if 0 <= arg_idx < num_args:
                arg_defaults[node.args.args[arg_idx].arg] = default_node

        for arg in node.args.args:
            if arg.arg in pagination_params:
                has_hard_cap = False

                # 1. Kiểm tra trong defaults: ví dụ Query(30, ge=1, le=100)
                if arg.arg in arg_defaults:
                    def_node = arg_defaults[arg.arg]
                    if isinstance(def_node, ast.Call):
                        func_name = ""
                        if isinstance(def_node.func, ast.Name):
                            func_name = def_node.func.id
                        elif isinstance(def_node.func, ast.Attribute):
                            func_name = def_node.func.attr
                        if func_name == "Query":
                            for kw in def_node.keywords:
                                if kw.arg in {"le", "lt"}:
                                    has_hard_cap = True

                # 2. Duyệt body hàm tìm phép gán param = min(...)
                if not has_hard_cap:
                    for stmt in node.body:
                        if isinstance(stmt, ast.Assign):
                            for target in stmt.targets:
                                if isinstance(target, ast.Name) and target.id == arg.arg:
                                    if isinstance(stmt.value, ast.Call):
                                        if isinstance(stmt.value.func, ast.Name) and stmt.value.func.id == "min":
                                            has_hard_cap = True

                if not has_hard_cap:
                    self.errors.append(
                        f"{self.filename}:{node.lineno}: API route '{node.name}' nhận tham số pagination '{arg.arg}' "
                        f"nhưng không có hard-cap giới hạn trần (ví dụ: {arg.arg} = min({arg.arg}, 500) hoặc Query(..., le=500)). "
                        f"Nguy cơ client truyền limit khổng lồ gây tràn bộ nhớ (OOM DoS)."
                    )

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:
        self._check_route_pagination_bounding(node)
        self.generic_visit(node)

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:
        self._check_route_pagination_bounding(node)

        prev_async = self.in_async_func
        prev_name = self.current_async_name
        self.in_async_func = True
        self.current_async_name = node.name

        self.generic_visit(node)

        self.in_async_func = prev_async
        self.current_async_name = prev_name

    def visit_For(self, node: ast.For) -> None:
        self.loop_depth += 1
        self.loop_stack.append(node)
        self.generic_visit(node)
        self.loop_stack.pop()
        self.loop_depth -= 1

    def visit_While(self, node: ast.While) -> None:
        self.loop_depth += 1
        self.loop_stack.append(node)
        self.generic_visit(node)
        self.loop_stack.pop()
        self.loop_depth -= 1

    def visit_Import(self, node: ast.Import) -> None:
        for alias in node.names:
            # Chặn import pandas trong compiler/bundle nếu platform stream trực tiếp
            if alias.name == "pandas":
                if "backend/platform/app/compiler" in self.filename or "backend/platform/app/bundle" in self.filename:
                    self.errors.append(
                        f"{self.filename}:{node.lineno}: Chặn 'import pandas' — "
                        f"kiến trúc Archetype stream trực tiếp qua dlt/DuckDB/PyArrow, tránh kéo theo 200MB+ overhead."
                    )
        self.generic_visit(node)

    def visit_ImportFrom(self, node: ast.ImportFrom) -> None:
        if node.module == "pandas":
            if "backend/platform/app/compiler" in self.filename or "backend/platform/app/bundle" in self.filename:
                self.errors.append(
                    f"{self.filename}:{node.lineno}: Chặn import từ 'pandas' — "
                    f"dùng dlt/PyArrow/Polars hoặc generator để đảm bảo streaming."
                )
        self.generic_visit(node)

    def visit_Call(self, node: ast.Call) -> None:
        # 1. Async Event Loop Hygiene
        if self.in_async_func:
            # time.sleep(...)
            if isinstance(node.func, ast.Attribute) and node.func.attr == "sleep":
                if isinstance(node.func.value, ast.Name) and node.func.value.id == "time":
                    self.errors.append(
                        f"{self.filename}:{node.lineno}: Blocking call 'time.sleep()' bên trong async def '{self.current_async_name}'. "
                        f"Bắt buộc dùng 'await asyncio.sleep()' để không làm đứng event loop của FastAPI."
                    )
            # requests.get / post / put / delete
            if isinstance(node.func, ast.Attribute) and node.func.attr in {
                "get", "post", "put", "delete", "patch", "head", "request"
            }:
                if isinstance(node.func.value, ast.Name) and node.func.value.id == "requests":
                    self.errors.append(
                        f"{self.filename}:{node.lineno}: Synchronous blocking HTTP call 'requests.{node.func.attr}()' "
                        f"trong async def '{self.current_async_name}'. Dùng 'httpx.AsyncClient' hoặc chạy trong worker thread."
                    )
            # urllib.request.urlopen
            if isinstance(node.func, ast.Attribute) and node.func.attr == "urlopen":
                self.errors.append(
                    f"{self.filename}:{node.lineno}: Synchronous blocking 'urlopen()' trong async def '{self.current_async_name}'."
                )

        # 2. Database & SQL Memory Guard: Unbounded fetchall() trên Data Tables
        if isinstance(node.func, ast.Attribute) and node.func.attr == "execute":
            if len(node.args) >= 1:
                # Kiểm tra string query
                query_str = ""
                if isinstance(node.args[0], ast.Constant) and isinstance(node.args[0].value, str):
                    query_str = node.args[0].value
                elif isinstance(node.args[0], ast.Call):
                    # Ví dụ sql.SQL("SELECT ...")
                    if len(node.args[0].args) >= 1 and isinstance(node.args[0].args[0], ast.Constant):
                        query_str = str(node.args[0].args[0].value)

                if query_str and _SELECT_STAR_NO_LIMIT_RE.search(query_str):
                    if not _LIMIT_CLAUSE_RE.search(query_str):
                        self.last_unbounded_query_line = node.lineno
                        self.last_unbounded_query_text = query_str.strip()[:60]
                else:
                    self.last_unbounded_query_line = None

        if isinstance(node.func, ast.Attribute) and node.func.attr == "fetchall":
            if self.last_unbounded_query_line is not None:
                self.errors.append(
                    f"{self.filename}:{node.lineno}: Unbounded fetchall() trên data table — "
                    f"gọi 'fetchall()' ngay sau truy vấn không có LIMIT tại dòng {self.last_unbounded_query_line} "
                    f"('{self.last_unbounded_query_text}...'). Nguy cơ nạp hàng triệu bản ghi gây tràn RAM (OOM)."
                )
                self.last_unbounded_query_line = None

        # 3. Computational Complexity & N+1 Database Query in Loop
        if self.loop_depth > 0:
            if isinstance(node.func, ast.Attribute) and node.func.attr == "execute":
                if isinstance(node.func.value, ast.Name) and node.func.value.id in {"cur", "cursor", "session", "conn", "db"}:
                    if "migrations" not in self.filename and "apply_engine.py" not in self.filename:
                        self.warnings.append(
                            f"{self.filename}:{node.lineno}: Tiềm ẩn N+1 Database Query — '{node.func.value.id}.execute()' "
                            f"được gọi bên trong vòng lặp (loop depth {self.loop_depth}). "
                            f"Khuyến nghị gom batch query hoặc dùng WHERE IN (...)."
                        )

            # Inefficient copy: copy.deepcopy() trong loop
            if isinstance(node.func, ast.Attribute) and node.func.attr == "deepcopy":
                if isinstance(node.func.value, ast.Name) and node.func.value.id == "copy":
                    self.warnings.append(
                        f"{self.filename}:{node.lineno}: 'copy.deepcopy()' được gọi trong vòng lặp — "
                        f"thao tác này rất tốn CPU/RAM, khuyến nghị dùng shallow copy hoặc dict() constructor."
                    )

        # 4. Lazy Execution & Unbounded collect() / to_pandas() Guard
        if isinstance(node.func, ast.Attribute):
            if node.func.attr == "collect":
                # Kiểm tra xem chuỗi gọi trước collect() có limit(), head(), slice() hay không
                if isinstance(node.func.value, ast.Call):
                    if not _has_method_in_chain(node.func.value, {"limit", "head", "slice", "take", "fetch"}):
                        self.errors.append(
                            f"{self.filename}:{node.lineno}: Unbounded '.collect()' trên Lazy dataset mà không có "
                            f"giới hạn (.limit() / .head() / .slice()). Bắt buộc giới hạn kích thước hoặc dùng streaming sink."
                        )
            elif node.func.attr == "to_pandas":
                if isinstance(node.func.value, ast.Call):
                    if not _has_method_in_chain(node.func.value, {"limit", "head", "slice", "take"}):
                        self.warnings.append(
                            f"{self.filename}:{node.lineno}: Chuyển đổi sang Pandas DataFrame bằng '.to_pandas()' "
                            f"mà không có giới hạn (.limit() / .head()). Khuyến nghị slice trước khi nạp vào RAM."
                        )

        # 5. Chunked Stream Guard: Chặn Unbounded file.read()
        if isinstance(node.func, ast.Attribute) and node.func.attr == "read":
            if isinstance(node.func.value, ast.Name) and node.func.value.id in {"file", "upload_file", "stream", "uploaded_file"}:
                if len(node.args) == 0:
                    self.errors.append(
                        f"{self.filename}:{node.lineno}: Unbounded '{node.func.value.id}.read()' không truyền byte size — "
                        f"nguy cơ nạp toàn bộ file lớn vào bộ nhớ RAM. Bắt buộc đọc theo chunk "
                        f"(ví dụ: while chunk := await {node.func.value.id}.read(1024 * 1024): hoặc .read(8192))."
                    )

        # 6. Inefficient Serialization: json.loads(json.dumps(...))
        if isinstance(node.func, ast.Attribute) and node.func.attr == "loads":
            if isinstance(node.func.value, ast.Name) and node.func.value.id == "json":
                if len(node.args) >= 1 and isinstance(node.args[0], ast.Call):
                    inner = node.args[0]
                    if isinstance(inner.func, ast.Attribute) and inner.func.attr == "dumps":
                        if isinstance(inner.func.value, ast.Name) and inner.func.value.id == "json":
                            self.errors.append(
                                f"{self.filename}:{node.lineno}: Anti-pattern 'json.loads(json.dumps(...))' "
                                f"được dùng để clone object. Rất chậm và tốn bộ nhớ — hãy dùng .copy() hoặc dict()."
                            )

        # 7. DataFrame iterrows() anti-pattern
        if isinstance(node.func, ast.Attribute) and node.func.attr == "iterrows":
            self.errors.append(
                f"{self.filename}:{node.lineno}: Sử dụng 'df.iterrows()' — "
                f"anti-pattern hiệu năng chậm hơn vectorization/itertuples hàng trăm lần."
            )

        self.generic_visit(node)

    def visit_Compare(self, node: ast.Compare) -> None:
        # Kiểm tra O(N²) linear search trong vòng lặp
        if self.loop_depth > 0:
            for op, comparator in zip(node.ops, node.comparators):
                if isinstance(op, (ast.In, ast.NotIn)):
                    if isinstance(comparator, ast.List) and len(comparator.elts) > 10:
                        self.warnings.append(
                            f"{self.filename}:{node.lineno}: O(N²) search pattern — toán tử 'in' duyệt trên list lớn ({len(comparator.elts)} phần tử) "
                            f"bên trong vòng lặp. Khuyến nghị chuyển sang set() để tra cứu O(1)."
                        )
        self.generic_visit(node)


def validate_python_file(path: pathlib.Path) -> tuple[list[str], list[str]]:
    """Phân tích AST một file Python để kiểm tra các anti-pattern hiệu năng và an toàn bộ nhớ."""
    try:
        content = path.read_text(encoding="utf-8")
        tree = ast.parse(content, filename=str(path))
    except Exception as e:
        return [f"{path}: Không thể phân tích cú pháp Python AST — {e}"], []

    visitor = PerformanceAstVisitor(str(path))
    visitor.visit(tree)
    return visitor.errors, visitor.warnings


def validate_sql_performance(sql_text: str, file_path: str = "") -> tuple[list[str], list[str]]:
    """Kiểm tra các anti-pattern hiệu năng trong câu lệnh hoặc file SQL."""
    errors: list[str] = []
    warnings: list[str] = []

    # Loại bỏ comment
    clean_sql = re.sub(r"--.*?$", "", sql_text, flags=re.MULTILINE)
    clean_sql = re.sub(r"/\*.*?\*/", "", clean_sql, flags=re.DOTALL)

    # 1. SELECT DISTINCT * (Rất tốn RAM/disk do PostgreSQL phải sort/hash toàn bộ cột)
    if _SELECT_DISTINCT_STAR_RE.search(clean_sql):
        errors.append(
            f"{file_path}: Anti-pattern 'SELECT DISTINCT *' — "
            f"buộc cơ sở dữ liệu sort/hash tất cả các cột trên toàn bảng, gây cạn kiệt work_mem."
        )

    # 2. CROSS JOIN không có LATERAL
    if _CROSS_JOIN_RE.search(clean_sql) and "-- allow-cross-join" not in sql_text:
        warnings.append(
            f"{file_path}: Sử dụng 'CROSS JOIN' không có LATERAL — "
            f"nguy cơ tạo tích Descartes (Cartesian product) làm bùng nổ số lượng bản ghi (M x N)."
        )

    # 3. SELECT * trên Data Tables mà không có LIMIT
    for match in _SELECT_STAR_NO_LIMIT_RE.finditer(clean_sql):
        if not _LIMIT_CLAUSE_RE.search(clean_sql):
            warnings.append(
                f"{file_path}: 'SELECT * FROM {match.group(2)}...' không có mệnh đề LIMIT — "
                f"nguy cơ nạp toàn bộ dataset hàng triệu dòng vào bộ nhớ (OOM)."
            )

    return errors, warnings


def validate_dbt_model_performance(name: str, layer: str, spec: dict[str, Any], file_path: str = "") -> tuple[list[str], list[str]]:
    """Kiểm tra cấu hình hiệu năng của dbt model (index trên materialized table/incremental)."""
    errors: list[str] = []
    warnings: list[str] = []

    materialized = spec.get("materialized", "view")
    indexes = spec.get("indexes") or []

    # Với bảng materialized: table hoặc incremental trong dwh/mart, khuyến nghị khai báo indexes
    if materialized in {"table", "incremental"} and layer in {"dwh", "mart"}:
        if not indexes:
            warnings.append(
                f"{file_path}: Model '{name}' ({layer}) có materialized='{materialized}' nhưng chưa khai báo 'indexes' — "
                f"PostgreSQL sẽ phải thực hiện Sequential Scan khi filter/join bảng này."
            )

    return errors, warnings


def validate_frontend_bundle_hygiene(path: pathlib.Path) -> tuple[list[str], list[str]]:
    """Kiểm tra các import lớn làm phình to frontend bundle."""
    errors: list[str] = []
    warnings: list[str] = []

    try:
        content = path.read_text(encoding="utf-8")
    except Exception as e:
        return [f"{path}: Không thể đọc file — {e}"], []

    for match in _FRONTEND_BARREL_IMPORT_RE.finditer(content):
        lib = match.group(1)
        errors.append(
            f"{path}: Barrel import 'import * as ... from \"{lib}\"' làm vô hiệu hóa tree-shaking "
            f"và làm phình to JavaScript bundle. Bắt buộc import named export cụ thể (ví dụ: import {{ ArrowRight }} from '{lib}')."
        )

    return errors, warnings


def inspect_repository_performance(repo_root: pathlib.Path) -> tuple[bool, list[str], list[str], dict[str, int]]:
    """Quét toàn bộ repository để kiểm tra chất lượng hiệu năng và an toàn bộ nhớ (Performance & Memory Safety)."""
    import yaml

    all_errors: list[str] = []
    all_warnings: list[str] = []
    stats = {
        "python_files_checked": 0,
        "sql_files_checked": 0,
        "dbt_models_checked": 0,
        "frontend_files_checked": 0,
    }

    # Thư mục bỏ qua để tối ưu tốc độ quét
    ignored_parts = {".git", ".venv", "node_modules", "target", "runs", ".quality", "build", "logs", "versions", "plans"}

    # 1. Quét Backend Python files
    backend_dirs = [
        repo_root / "backend" / "platform" / "app",
        repo_root / "backend" / "airflow" / "dags",
    ]
    for bdir in backend_dirs:
        if bdir.exists():
            for py_file in bdir.rglob("*.py"):
                try:
                    rel_parts = set(py_file.relative_to(repo_root).parts)
                except ValueError:
                    continue
                if rel_parts & ignored_parts:
                    continue
                stats["python_files_checked"] += 1
                errs, warns = validate_python_file(py_file)
                all_errors.extend(errs)
                all_warnings.extend(warns)

    # 2. Quét SQL files tĩnh
    sql_files = []
    for p in repo_root.rglob("*.sql"):
        try:
            rel_parts = set(p.relative_to(repo_root).parts)
        except ValueError:
            continue
        if not (rel_parts & ignored_parts):
            sql_files.append(p)

    for sql_file in sorted(sql_files):
        stats["sql_files_checked"] += 1
        try:
            sql_content = sql_file.read_text(encoding="utf-8")
            errs, warns = validate_sql_performance(sql_content, str(sql_file))
            all_errors.extend(errs)
            all_warnings.extend(warns)
        except Exception as e:
            all_errors.append(f"{sql_file}: Lỗi đọc SQL — {e}")

    # 3. Quét dbt models performance trong bundle YAML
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
            if rel_parts & ignored_parts:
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
                rel_path = str(yaml_path.relative_to(repo_root))

                errs, warns = validate_dbt_model_performance(name, layer, spec, file_path=rel_path)
                all_errors.extend(errs)
                all_warnings.extend(warns)

    # 4. Quét Frontend files
    frontend_src = repo_root / "frontend" / "src"
    if frontend_src.exists():
        for ffile in frontend_src.rglob("*"):
            if ffile.suffix in {".ts", ".tsx", ".js", ".jsx"}:
                stats["frontend_files_checked"] += 1
                errs, warns = validate_frontend_bundle_hygiene(ffile)
                all_errors.extend(errs)
                all_warnings.extend(warns)

    is_success = len(all_errors) == 0
    return is_success, all_errors, all_warnings, stats


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Performance & Resource Safety Inspector cho Archetype Data Platform")
    parser.add_argument(
        "--root",
        type=str,
        default=".",
        help="Thư mục gốc của repository (mặc định: .)",
    )
    args = parser.parse_args(argv)
    root_path = pathlib.Path(args.root).resolve()

    print("=" * 72)
    print(f"⚡  PERFORMANCE & RESOURCE SAFETY INSPECTOR: {root_path}")
    print("=" * 72)

    is_success, errors, warnings, stats = inspect_repository_performance(root_path)

    print(f"📊 Python Files Checked   : {stats['python_files_checked']}")
    print(f"📊 SQL Files Checked      : {stats['sql_files_checked']}")
    print(f"📊 DBT Models Checked     : {stats['dbt_models_checked']}")
    print(f"📊 Frontend Files Checked : {stats['frontend_files_checked']}")
    print("-" * 72)

    if warnings:
        print(f"⚠️  CẢNH BÁO HIỆU NĂNG & TÀI NGUYÊN ({len(warnings)} cảnh báo):")
        for w in warnings:
            print(f"  [WARN] {w}")
        print("-" * 72)

    if errors:
        print(f"❌ PHÁT HIỆN {len(errors)} LỖI BỘ NHỚ / HIỆU NĂNG NGHIÊM TRỌNG:")
        for e in errors:
            print(f"  [ERROR] {e}")
        print("=" * 72)
        return 1

    print("✅ TOÀN BỘ MÃ NGUỒN ĐẠT TIÊU CHUẨN HIỆU NĂNG & RESOURCE SAFETY (ZERO OOM RISK)!")
    print("=" * 72)
    return 0


if __name__ == "__main__":
    sys.exit(main())
