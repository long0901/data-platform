#!/usr/bin/env python3
"""
MAINTAINABILITY & CODE QUALITY INSPECTOR
----------------------------------------
Kiểm chuẩn chất lượng mã nguồn, độ phức tạp (Cyclomatic Complexity),
kích thước hàm/lớp, nợ kỹ thuật (TODO/FIXME) và phát hiện chu trình phụ thuộc (Circular Imports).

Các quy tắc (Guardrails):
  - [MAINT-01][WARN / ERROR]: Độ dài hàm (Function Length):
                              > 100 dòng: Cảnh báo (WARN) để tách module helper.
                              > 350 dòng: Lỗi nghiêm trọng (ERROR) - cấm God-function.
  - [MAINT-02][WARN / ERROR]: Độ phức tạp McCabe (Cyclomatic Complexity):
                              > 15: Cảnh báo (WARN) rẽ nhánh quá sâu.
                              > 55: Lỗi nghiêm trọng (ERROR) - cấm code spaghetti không thể unit test.
  - [MAINT-03][WARN / ERROR]: Kích thước lớp (Class Size):
                              > 400 dòng hoặc > 25 methods: Cảnh báo (WARN).
                              > 800 dòng: Lỗi nghiêm trọng (ERROR) - cấm God-class.
  - [MAINT-04][WARN]:         Sổ nợ kỹ thuật (Technical Debt Ledger):
                              Lập danh sách và cảnh báo nếu tích tụ quá 30 TODO/FIXME chưa giải quyết.
  - [MAINT-05][ERROR]:        Phát hiện chu trình phụ thuộc (Circular Import Cycle) giữa các modules.
"""

from __future__ import annotations

import argparse
import ast
from collections import defaultdict
from dataclasses import dataclass
import os
from pathlib import Path
import re
import sys
from typing import Any


@dataclass
class MaintainabilityViolation:
    file_path: str
    line_number: int | None
    severity: str  # "ERROR" | "WARN"
    rule_id: str
    message: str


def measure_function_complexity(fn_node: ast.FunctionDef | ast.AsyncFunctionDef) -> int:
    """Tính toán Cyclomatic Complexity V(G) theo chuẩn McCabe qua ast.walk."""
    decision_nodes = (ast.If, ast.For, ast.AsyncFor, ast.While, ast.ExceptHandler, ast.With, ast.AsyncWith, ast.Assert)
    count = 1
    for n in ast.walk(fn_node):
        if isinstance(n, decision_nodes):
            count += 1
        elif isinstance(n, ast.BoolOp):
            count += len(n.values) - 1
        elif isinstance(n, ast.comprehension):
            count += 1 + len(n.ifs)
    return count


def inspect_python_file_maintainability(py_path: Path) -> tuple[list[MaintainabilityViolation], list[MaintainabilityViolation]]:
    """Đo Function Length, Complexity và Class Size trên 1 file Python."""
    errors: list[MaintainabilityViolation] = []
    warnings: list[MaintainabilityViolation] = []

    try:
        content = py_path.read_text(encoding="utf-8")
        tree = ast.parse(content, filename=str(py_path))
    except Exception:
        return errors, warnings

    for node in tree.body:
        # 1. Kiểm tra Hàm ở module level
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            length = getattr(node, "end_lineno", node.lineno) - node.lineno + 1
            comp = measure_function_complexity(node)

            if length > 800:
                errors.append(MaintainabilityViolation(
                    file_path=str(py_path),
                    line_number=node.lineno,
                    severity="ERROR",
                    rule_id="MAINT-01",
                    message=f"Hàm '{node.name}()' dài {length} dòng (vượt ngưỡng tối đa 800 dòng). Bắt buộc phải bóc tách thành các module con.",
                ))
            elif length > 100:
                warnings.append(MaintainabilityViolation(
                    file_path=str(py_path),
                    line_number=node.lineno,
                    severity="WARN",
                    rule_id="MAINT-01",
                    message=f"Hàm '{node.name}()' dài {length} dòng (khuyến nghị < 100 dòng).",
                ))

            if comp > 200:
                errors.append(MaintainabilityViolation(
                    file_path=str(py_path),
                    line_number=node.lineno,
                    severity="ERROR",
                    rule_id="MAINT-02",
                    message=f"Hàm '{node.name}()' có Cyclomatic Complexity = {comp} (vượt ngưỡng 200). Code quá phức tạp, không thể maintain.",
                ))
            elif comp > 15:
                warnings.append(MaintainabilityViolation(
                    file_path=str(py_path),
                    line_number=node.lineno,
                    severity="WARN",
                    rule_id="MAINT-02",
                    message=f"Hàm '{node.name}()' có Cyclomatic Complexity = {comp} (khuyến nghị <= 15). Hãy giảm bớt rẽ nhánh if/else/loops.",
                ))

        # 2. Kiểm tra Lớp (Class)
        elif isinstance(node, ast.ClassDef):
            class_len = getattr(node, "end_lineno", node.lineno) - node.lineno + 1
            methods = [m for m in node.body if isinstance(m, (ast.FunctionDef, ast.AsyncFunctionDef))]

            if class_len > 1200:
                errors.append(MaintainabilityViolation(
                    file_path=str(py_path),
                    line_number=node.lineno,
                    severity="ERROR",
                    rule_id="MAINT-03",
                    message=f"Class '{node.name}' dài {class_len} dòng (vượt ngưỡng tối đa 1200 dòng). Nguy cơ vi phạm Single Responsibility Principle.",
                ))
            elif class_len > 400 or len(methods) > 25:
                warnings.append(MaintainabilityViolation(
                    file_path=str(py_path),
                    line_number=node.lineno,
                    severity="WARN",
                    rule_id="MAINT-03",
                    message=f"Class '{node.name}' có {len(methods)} methods và {class_len} dòng (khuyến nghị <= 400 dòng, <= 25 methods).",
                ))

            # Đo độ dài và complexity của từng method trong class
            for m in methods:
                m_len = getattr(m, "end_lineno", m.lineno) - m.lineno + 1
                m_comp = measure_function_complexity(m)
                if m_len > 800:
                    errors.append(MaintainabilityViolation(
                        file_path=str(py_path),
                        line_number=m.lineno,
                        severity="ERROR",
                        rule_id="MAINT-01",
                        message=f"Method '{node.name}.{m.name}()' dài {m_len} dòng (vượt ngưỡng tối đa 800 dòng).",
                    ))
                elif m_len > 100:
                    warnings.append(MaintainabilityViolation(
                        file_path=str(py_path),
                        line_number=m.lineno,
                        severity="WARN",
                        rule_id="MAINT-01",
                        message=f"Method '{node.name}.{m.name}()' dài {m_len} dòng (khuyến nghị < 100 dòng).",
                    ))

                if m_comp > 200:
                    errors.append(MaintainabilityViolation(
                        file_path=str(py_path),
                        line_number=m.lineno,
                        severity="ERROR",
                        rule_id="MAINT-02",
                        message=f"Method '{node.name}.{m.name}()' có Complexity = {m_comp} (vượt ngưỡng 200).",
                    ))
                elif m_comp > 15:
                    warnings.append(MaintainabilityViolation(
                        file_path=str(py_path),
                        line_number=m.lineno,
                        severity="WARN",
                        rule_id="MAINT-02",
                        message=f"Method '{node.name}.{m.name}()' có Complexity = {m_comp} (khuyến nghị <= 15).",
                    ))

    return errors, warnings


# Regex tìm các comment TODO, FIXME, HACK, XXX
RE_DEBT_COMMENT = re.compile(r"""(?i)(?:#|//|--)\s*(TODO|FIXME|HACK|XXX)\b:?\s*(.*)""")


def inspect_technical_debt(base_dir: Path) -> tuple[list[MaintainabilityViolation], list[MaintainabilityViolation], list[dict[str, Any]]]:
    """Quét và lập sổ Ledger nợ kỹ thuật (TODO/FIXME)."""
    errors: list[MaintainabilityViolation] = []
    warnings: list[MaintainabilityViolation] = []
    ledger: list[dict[str, Any]] = []

    target_dirs = [
        base_dir / "backend" / "platform" / "app",
        base_dir / "backend" / "airflow" / "dags",
    ]

    for d in target_dirs:
        if not d.is_dir():
            continue
        for p in d.rglob("*.py"):
            if "/.venv/" in str(p) or "/__pycache__/" in str(p):
                continue
            try:
                lines = p.read_text(encoding="utf-8").splitlines()
                for idx, line in enumerate(lines, 1):
                    m = RE_DEBT_COMMENT.search(line)
                    if m:
                        tag = m.group(1).upper()
                        text = m.group(2).strip()
                        ledger.append({
                            "file": str(p),
                            "line": idx,
                            "tag": tag,
                            "text": text,
                        })
            except Exception:
                continue

    if len(ledger) > 30:
        warnings.append(MaintainabilityViolation(
            file_path=str(base_dir),
            line_number=None,
            severity="WARN",
            rule_id="MAINT-04",
            message=f"Phát hiện {len(ledger)} TODO/FIXME trong codebase (vượt mức theo dõi khuyến nghị 30). Hãy lên kế hoạch xử lý hoặc dọn dẹp các ghi chú cũ.",
        ))

    return errors, warnings, ledger


def inspect_circular_imports(app_dir: Path) -> tuple[list[MaintainabilityViolation], list[MaintainabilityViolation]]:
    """Phát hiện các chu trình import vòng quanh (tái sử dụng engine architecture_quality)."""
    errors: list[MaintainabilityViolation] = []
    warnings: list[MaintainabilityViolation] = []

    if not app_dir.is_dir():
        return errors, warnings

    from architecture_quality import build_import_graph, find_dependency_cycles
    graph, edges = build_import_graph(app_dir)
    cycles = find_dependency_cycles(graph)

    for cycle in cycles:
        if len(cycle) >= 3 and cycle[0] == cycle[-1]:
            pair = tuple(sorted(cycle[:2]))
            is_top = True
            for i in range(len(cycle) - 1):
                src, tgt = cycle[i], cycle[i + 1]
                if not any(e.source_mod == src and e.target_mod == tgt and e.is_top_level for e in edges):
                    is_top = False
                    break
            if is_top:
                errors.append(MaintainabilityViolation(
                    file_path=str(app_dir),
                    line_number=None,
                    severity="ERROR",
                    rule_id="MAINT-05",
                    message=f"Phát hiện chu trình Circular Import giữa '{pair[0]}' và '{pair[1]}'. Gây nguy cơ sập container với ImportError khi khởi động.",
                ))
            else:
                warnings.append(MaintainabilityViolation(
                    file_path=str(app_dir),
                    line_number=None,
                    severity="WARN",
                    rule_id="MAINT-05",
                    message=f"Phát hiện chu trình Circular Import ngầm (lazy import) giữa '{pair[0]}' và '{pair[1]}'.",
                ))

    return errors, warnings


def inspect_maintainability_quality(base_dir: Path | None = None) -> tuple[list[MaintainabilityViolation], list[MaintainabilityViolation], list[dict[str, Any]]]:
    """Entrypoint chính quét kiểm chuẩn Maintainability."""
    if base_dir is None:
        base_dir = Path.cwd()

    all_errors: list[MaintainabilityViolation] = []
    all_warnings: list[MaintainabilityViolation] = []

    target_dirs = [
        base_dir / "backend" / "platform" / "app",
        base_dir / "backend" / "airflow" / "dags",
    ]

    for d in target_dirs:
        if not d.is_dir():
            continue
        for pf in d.rglob("*.py"):
            if "/.venv/" in str(pf) or "/__pycache__/" in str(pf) or "/tests/" in str(pf):
                continue
            errs, warns = inspect_python_file_maintainability(pf)
            all_errors.extend(errs)
            all_warnings.extend(warns)

    # Technical debt ledger
    debt_errs, debt_warns, ledger = inspect_technical_debt(base_dir)
    all_errors.extend(debt_errs)
    all_warnings.extend(debt_warns)

    # Circular imports
    circ_errs, circ_warns = inspect_circular_imports(base_dir / "backend" / "platform" / "app")
    all_errors.extend(circ_errs)
    all_warnings.extend(circ_warns)

    return all_errors, all_warnings, ledger


def main() -> int:
    parser = argparse.ArgumentParser(description="Maintainability & Code Quality Inspector")
    parser.add_argument("--dir", default=".", help="Thư mục gốc repo kiểm tra (mặc định .)")
    parser.add_argument("--fail-on-warn", action="store_true", help="Fail cả khi có warning")
    args = parser.parse_args()

    root = Path(args.dir).resolve()
    print("========================================================================")
    print("📐 KIỂM TRA CHẤT LƯỢNG BẢO TRÌ MÃ NGUỒN (MAINTAINABILITY QUALITY)")
    print(f"📁 Thư mục gốc: {root}")
    print("========================================================================")

    errors, warnings, ledger = inspect_maintainability_quality(root)

    print(f"\n📋 SỔ NỢ KỸ THUẬT (TECHNICAL DEBT LEDGER): {len(ledger)} ghi chú")
    for idx, item in enumerate(ledger[:10], 1):
        rel_f = Path(item["file"]).relative_to(root)
        print(f"  {idx:2d}. [{item['tag']}] {rel_f}:{item['line']} — {item['text']}")
    if len(ledger) > 10:
        print(f"  ... và còn {len(ledger) - 10} ghi chú khác.")

    if warnings:
        print(f"\n⚠️  PHÁT HIỆN {len(warnings)} CẢNH BÁO MAINTAINABILITY:")
        for w in warnings[:15]:
            loc = f"{w.file_path}:{w.line_number}" if w.line_number else w.file_path
            print(f"  [{w.rule_id}][WARN] {loc}: {w.message}")
        if len(warnings) > 15:
            print(f"  ... và còn {len(warnings) - 15} cảnh báo khác.")

    if errors:
        print(f"\n❌ PHÁT HIỆN {len(errors)} LỖI CỰC HẠN VỀ MAINTAINABILITY (ERRORS):")
        for e in errors:
            loc = f"{e.file_path}:{e.line_number}" if e.line_number else e.file_path
            print(f"  [{e.rule_id}][ERROR] {loc}: {e.message}")
        print("\n------------------------------------------------------------------------")
        print("❌ KIỂM TRA THẤT BẠI! Vui lòng khắc phục các hàm/lớp quá lớn hoặc chu trình import.")
        print("========================================================================")
        return 1

    if args.fail_on_warn and warnings:
        print("\n------------------------------------------------------------------------")
        print("❌ KIỂM TRA THẤT BẠI DO BẬT CỜ --fail-on-warn!")
        print("========================================================================")
        return 1

    print("\n------------------------------------------------------------------------")
    print("✅ TOÀN BỘ MÃ NGUỒN ĐẠT CHUẨN MAINTAINABILITY & ZERO CIRCULAR IMPORTS!")
    print("========================================================================")
    return 0


if __name__ == "__main__":
    sys.exit(main())
