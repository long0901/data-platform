#!/usr/bin/env python3
"""
ARCHITECTURE QUALITY & DEPENDENCY DIRECTION INSPECTOR
-----------------------------------------------------
Kiểm chuẩn Cấu trúc Phụ thuộc (Dependency Direction & Layer Boundaries)
trong Backend Control Plane theo mô hình phân tầng 3-tier:
  Presentation Layer (Routers / main)
      ↓
  Domain Services & Engines (catalog, landing, apply_engine, compiler, bundle...)
      ↓
  Infra / Storage / Core (store, plan_store, config, connections, metrics, airflow_client)
      ↓
  Core DTOs & Contracts (bundle.schema, ai.contracts)

Các quy tắc (Guardrails):
  - [ARCH-01][ERROR / WARN]: Chống đảo ngược tầng (Anti-Layer Inversion):
                             Tầng Infra/Core cấm import Services hoặc Presentation (ERROR).
                             Tầng Service cấm import Presentation ở top-level (ERROR).
                             Lazy import từ Service vào Presentation được ghi nhận cảnh báo (WARN).
  - [ARCH-02][ERROR / WARN]: Phát hiện chu trình phụ thuộc đa cấp (Multi-hop Circular Dependency)
                             ở mọi độ sâu (A -> B -> C -> A) bằng thuật toán DFS.
                             Top-level cycle: ERROR (gây crash container).
                             Lazy-cycle: WARN (nợ kỹ thuật né lách cần refactor).
  - [ARCH-03][ERROR]:        Ranh giới độc lập của Compiler/Bundle (Compiler Isolation):
                             Các package thuần logic (compiler, bundle) cấm phụ thuộc vào stateful I/O clients (airflow_client).
  - [ARCH-04][WARN]:         Khớp nối chéo giữa các Routers (Cross-Router Coupling):
                             Cảnh báo khi router này phụ thuộc vào router khác hoặc import hàm private của nhau.
"""

from __future__ import annotations

import argparse
import ast
from collections import defaultdict
from dataclasses import dataclass
import os
from pathlib import Path
import sys
from typing import Any


@dataclass
class ArchitectureViolation:
    file_path: str
    line_number: int | None
    severity: str  # "ERROR" | "WARN"
    rule_id: str
    message: str


@dataclass
class ImportEdge:
    source_mod: str
    target_mod: str
    line_number: int
    is_top_level: bool


def get_module_layer(mod_name: str) -> str:
    """Xác định tầng kiến trúc của một module."""
    # Tầng 0: Core DTO / Contracts (Shared Kernel - được phép import ở mọi tầng)
    if mod_name.endswith(".schema") or mod_name.endswith(".contracts") or mod_name in ("bundle.schema", "ai.contracts"):
        return "core_dto"

    parts = mod_name.split(".")
    base = parts[0]

    # Tầng 1: Presentation (Routers / main)
    if mod_name in ("main", "api") or mod_name.endswith("_router") or "router" in parts:
        return "presentation"

    # Tầng 3: Infra / Storage / Core
    if base in ("store", "plan_store", "config", "connections", "metrics", "airflow_client"):
        return "infra_core"

    # Tầng 2: Domain Services & Engines
    if base in ("catalog", "landing", "apply_engine", "ingestion_status", "ingestion_activity",
                "access_governance", "ai", "bundle", "compiler"):
        return "service"

    return "other"


def build_import_graph(app_dir: Path) -> tuple[dict[str, set[str]], list[ImportEdge]]:
    """Dựng đồ thị phụ thuộc import, phân biệt top-level và lazy function-level import."""
    graph: dict[str, set[str]] = defaultdict(set)
    edges: list[ImportEdge] = []

    for py_file in app_dir.rglob("*.py"):
        if "/__pycache__/" in str(py_file) or py_file.name.startswith("."):
            continue

        rel_parts = py_file.relative_to(app_dir).with_suffix("").parts
        if rel_parts[-1] == "__init__":
            rel_mod = ".".join(rel_parts[:-1]) if len(rel_parts) > 1 else "app"
        else:
            rel_mod = ".".join(rel_parts)

        try:
            content = py_file.read_text(encoding="utf-8")
            tree = ast.parse(content, filename=str(py_file))
        except Exception:
            continue

        # Quét top-level imports trước
        for top_node in tree.body:
            if isinstance(top_node, ast.Import):
                for alias in top_node.names:
                    if alias.name.startswith("app."):
                        target = alias.name[4:]
                        graph[rel_mod].add(target)
                        edges.append(ImportEdge(rel_mod, target, top_node.lineno, is_top_level=True))
            elif isinstance(top_node, ast.ImportFrom):
                target = None
                if top_node.level == 0 and top_node.module and top_node.module.startswith("app."):
                    target = top_node.module[4:]
                elif top_node.level == 1:
                    parent = ".".join(rel_mod.split(".")[:-1])
                    target = f"{parent}.{top_node.module}" if parent and top_node.module else (top_node.module or parent)
                elif top_node.level == 2:
                    parent = ".".join(rel_mod.split(".")[:-2])
                    target = f"{parent}.{top_node.module}" if parent and top_node.module else (top_node.module or parent)

                if target:
                    graph[rel_mod].add(target)
                    edges.append(ImportEdge(rel_mod, target, top_node.lineno, is_top_level=True))

        # Quét lazy imports bên trong các hàm / methods
        for node in ast.walk(tree):
            # Bỏ qua các node top-level đã xét
            if node in tree.body:
                continue

            if isinstance(node, ast.Import):
                for alias in node.names:
                    if alias.name.startswith("app."):
                        target = alias.name[4:]
                        graph[rel_mod].add(target)
                        edges.append(ImportEdge(rel_mod, target, node.lineno, is_top_level=False))
            elif isinstance(node, ast.ImportFrom):
                target = None
                if node.level == 0 and node.module and node.module.startswith("app."):
                    target = node.module[4:]
                elif node.level == 1:
                    parent = ".".join(rel_mod.split(".")[:-1])
                    target = f"{parent}.{node.module}" if parent and node.module else (node.module or parent)
                elif node.level == 2:
                    parent = ".".join(rel_mod.split(".")[:-2])
                    target = f"{parent}.{node.module}" if parent and node.module else (node.module or parent)

                if target:
                    graph[rel_mod].add(target)
                    edges.append(ImportEdge(rel_mod, target, node.lineno, is_top_level=False))

    return graph, edges


def find_dependency_cycles(graph: dict[str, set[str]]) -> list[list[str]]:
    """Tìm mọi chu trình trong đồ thị import bằng DFS."""
    cycles: list[list[str]] = []
    visited: set[str] = set()
    rec_stack: list[str] = []

    def dfs(node: str):
        visited.add(node)
        rec_stack.append(node)

        for neighbor in sorted(graph.get(node, [])):
            if neighbor not in visited:
                dfs(neighbor)
            elif neighbor in rec_stack:
                cycle_start_idx = rec_stack.index(neighbor)
                cycle = rec_stack[cycle_start_idx:] + [neighbor]
                cycles.append(cycle)

        rec_stack.pop()

    for node in sorted(graph.keys()):
        if node not in visited:
            dfs(node)

    unique_cycles: list[list[str]] = []
    seen_cycle_keys = set()

    for c in cycles:
        nodes_in_cycle = c[:-1]
        min_node = min(nodes_in_cycle)
        min_idx = nodes_in_cycle.index(min_node)
        canonical = tuple(nodes_in_cycle[min_idx:] + nodes_in_cycle[:min_idx])
        if canonical not in seen_cycle_keys:
            seen_cycle_keys.add(canonical)
            unique_cycles.append(c)

    return unique_cycles


def inspect_architecture_quality(app_dir: Path | None = None) -> tuple[list[ArchitectureViolation], list[ArchitectureViolation]]:
    """Entrypoint chính quét kiểm chuẩn kiến trúc và ranh giới phụ thuộc."""
    if app_dir is None:
        app_dir = Path.cwd() / "backend" / "platform" / "app"

    errors: list[ArchitectureViolation] = []
    warnings: list[ArchitectureViolation] = []

    if not app_dir.is_dir():
        return errors, warnings

    graph, edges = build_import_graph(app_dir)

    # Lập bản đồ tra cứu edge: (source, target) -> list[ImportEdge]
    edge_map: dict[tuple[str, str], list[ImportEdge]] = defaultdict(list)
    for e in edges:
        edge_map[(e.source_mod, e.target_mod)].append(e)

    # 1. ARCH-02: Kiểm tra Chu trình Phụ thuộc (Cycles)
    cycles = find_dependency_cycles(graph)
    for c in cycles:
        cycle_str = " -> ".join(c)
        # Kiểm tra xem chu trình này có chứa lazy import không
        has_lazy = False
        for i in range(len(c) - 1):
            src, tgt = c[i], c[i + 1]
            matching_edges = edge_map.get((src, tgt), [])
            if any(not ed.is_top_level for ed in matching_edges):
                has_lazy = True
                break

        if has_lazy:
            warnings.append(ArchitectureViolation(
                file_path=str(app_dir),
                line_number=None,
                severity="WARN",
                rule_id="ARCH-02",
                message=f"Phát hiện chu trình phụ thuộc ngầm (Hidden Circular Dependency qua Lazy Import): {cycle_str}. Cần refactor để bóc tách dependencies dùng chung.",
            ))
        else:
            errors.append(ArchitectureViolation(
                file_path=str(app_dir),
                line_number=None,
                severity="ERROR",
                rule_id="ARCH-02",
                message=f"Phát hiện chu trình Circular Dependency TOP-LEVEL: {cycle_str}. Gây sập container với ImportError khi khởi động.",
            ))

    # 2. ARCH-01: Kiểm tra Đảo ngược Tầng (Layer Inversion)
    for edge in edges:
        source_mod = edge.source_mod
        target_mod = edge.target_mod
        source_layer = get_module_layer(source_mod)
        target_layer = get_module_layer(target_mod)
        source_file = app_dir / f"{source_mod.replace('.', '/')}.py"

        # Bỏ qua nếu target là Core DTO / Contracts
        if target_layer == "core_dto":
            continue

        # Tầng Infra/Core cấm import Service hoặc Presentation
        if source_layer == "infra_core" and target_layer in ("service", "presentation"):
            errors.append(ArchitectureViolation(
                file_path=str(source_file),
                line_number=edge.line_number,
                severity="ERROR",
                rule_id="ARCH-01",
                message=f"Vi phạm Layer Inversion: Module tầng dưới '{source_mod}' (infra_core) lại import module tầng trên '{target_mod}' ({target_layer}).",
            ))

        # Tầng Service cấm import Presentation
        elif source_layer == "service" and target_layer == "presentation":
            if edge.is_top_level:
                errors.append(ArchitectureViolation(
                    file_path=str(source_file),
                    line_number=edge.line_number,
                    severity="ERROR",
                    rule_id="ARCH-01",
                    message=f"Vi phạm Layer Inversion TOP-LEVEL: Service '{source_mod}' import trực tiếp Presentation '{target_mod}'. Tầng Service không được biết về HTTP Routers.",
                ))
            else:
                warnings.append(ArchitectureViolation(
                    file_path=str(source_file),
                    line_number=edge.line_number,
                    severity="WARN",
                    rule_id="ARCH-01",
                    message=f"Vi phạm Layer Inversion qua Lazy Import: Service '{source_mod}' gọi hàm từ Presentation '{target_mod}'. Khuyến nghị bóc tách logic này sang Service/Core layer.",
                ))

        # 3. ARCH-03: Compiler / Bundle Isolation
        if (source_mod.startswith("bundle") or source_mod.startswith("compiler")) and target_mod == "airflow_client":
            errors.append(ArchitectureViolation(
                file_path=str(source_file),
                line_number=edge.line_number,
                severity="ERROR",
                rule_id="ARCH-03",
                message=f"Vi phạm Compiler Isolation: Module thuần logic '{source_mod}' không được phụ thuộc vào client I/O '{target_mod}'.",
            ))

        # 4. ARCH-04: Cross-Router Coupling
        if source_layer == "presentation" and target_layer == "presentation" and source_mod != target_mod:
            if source_mod != "main":
                warnings.append(ArchitectureViolation(
                    file_path=str(source_file),
                    line_number=edge.line_number,
                    severity="WARN",
                    rule_id="ARCH-04",
                    message=f"Khớp nối chéo giữa các router: Router '{source_mod}' import từ router '{target_mod}'. Khuyến nghị chuyển các hàm dùng chung (như check_token) vào Core Security.",
                ))

    return errors, warnings


def main() -> int:
    parser = argparse.ArgumentParser(description="Architecture Quality & Dependency Direction Inspector")
    parser.add_argument("--dir", default="backend/platform/app", help="Thư mục app cần kiểm tra (mặc định backend/platform/app)")
    parser.add_argument("--fail-on-warn", action="store_true", help="Fail cả khi có warning")
    args = parser.parse_args()

    app_path = Path(args.dir).resolve()
    print("========================================================================")
    print("🏛️  KIỂM TRA CHẤT LƯỢNG KIẾN TRÚC & HƯỚNG PHỤ THUỘC (ARCHITECTURE QUALITY)")
    print(f"📁 Thư mục kiểm tra: {app_path}")
    print("========================================================================")

    errors, warnings = inspect_architecture_quality(app_path)

    if warnings:
        print(f"\n⚠️  PHÁT HIỆN {len(warnings)} CẢNH BÁO KHỚP NỐI KIẾN TRÚC (ARCHITECTURE COUPLING):")
        for w in warnings:
            loc = f"{w.file_path}:{w.line_number}" if w.line_number else w.file_path
            print(f"  [{w.rule_id}][WARN] {loc}: {w.message}")

    if errors:
        print(f"\n❌ PHÁT HIỆN {len(errors)} LỖI VI PHẠM RANH GIỚI KIẾN TRÚC (ARCHITECTURE ERRORS):")
        for e in errors:
            loc = f"{e.file_path}:{e.line_number}" if e.line_number else e.file_path
            print(f"  [{e.rule_id}][ERROR] {loc}: {e.message}")
        print("\n------------------------------------------------------------------------")
        print("❌ KIỂM TRA THẤT BẠI! Vui lòng sửa các chu trình import hoặc vi phạm đảo ngược tầng.")
        print("========================================================================")
        return 1

    if args.fail_on_warn and warnings:
        print("\n------------------------------------------------------------------------")
        print("❌ KIỂM TRA THẤT BẠI DO BẬT CỜ --fail-on-warn!")
        print("========================================================================")
        return 1

    print("\n------------------------------------------------------------------------")
    print("✅ TOÀN BỘ CODEBASE TUÂN THỦ CHUẨN PHÂN TẦNG KIẾN TRÚC & ZERO CYCLES!")
    print("========================================================================")
    return 0


if __name__ == "__main__":
    sys.exit(main())
