"""Data Quality Inspector — Kiểm tra tĩnh toàn diện chất lượng khai báo Data Tests cho Archetype Data Platform.

Tuân thủ nguyên tắc /ponytail-review:
- Thuần Python standard library và PyYAML (zero heavy dependencies, không cần Great Expectations/Soda).
- Kiểm tra tính hợp lệ của generic tests (not_null, unique, accepted_values, relationships, expression_is_true).
- Phát hiện lỗi chính tả (typos) trong khai báo tests.
- Xác thực required arguments (values, to, field, expression).
- Đo lường và đánh giá Data Quality Coverage (độ phủ test trên staging, dwh, mart và các khóa chính identifier).
"""
from __future__ import annotations

import argparse
import pathlib
import sys
from typing import Any

# Tập hợp generic tests tiêu chuẩn của dbt core & dbt_utils
VALID_GENERIC_TESTS = {
    "not_null",
    "unique",
    "accepted_values",
    "relationships",
    "expression_is_true",
    "dbt_utils.expression_is_true",
    "at_least_one",
    "not_constant",
    "equality",
    "mutually_exclusive_ranges",
    "sequential_values",
}

# Bản đồ phát hiện lỗi chính tả phổ biến (typos)
TEST_TYPO_MAP = {
    "unqiue": "unique",
    "uniq": "unique",
    "not_nul": "not_null",
    "notnull": "not_null",
    "non_null": "not_null",
    "accepted_value": "accepted_values",
    "accpeted_values": "accepted_values",
    "relationship": "relationships",
    "relation": "relationships",
}


def validate_model_data_tests(
    model_name: str,
    layer: str,
    tests_spec: Any,
    file_path: str = "",
) -> tuple[list[str], list[str], dict[str, Any]]:
    """Kiểm tra tính hợp lệ và độ phủ của data tests khai báo trong một model."""
    errors: list[str] = []
    warnings: list[str] = []
    stats: dict[str, Any] = {
        "assertions": 0,
        "columns_protected": 0,
        "by_type": {},
        "has_tests": False,
    }

    prefix = f"{file_path} (Model '{model_name}')" if file_path else f"Model '{model_name}'"

    if tests_spec is None:
        if layer in ("staging", "dwh"):
            warnings.append(
                f"{prefix}: Model ở layer '{layer}' chưa khai báo 'tests:' — "
                f"khuyến nghị bổ sung kiểm tra chất lượng dữ liệu (not_null, unique)."
            )
        return errors, warnings, stats

    if not isinstance(tests_spec, dict):
        errors.append(
            f"{prefix}: Khai báo 'tests:' phải là dictionary mapping (tên_cột -> danh_sách_tests), "
            f"nhận được: {type(tests_spec).__name__}"
        )
        return errors, warnings, stats

    if not tests_spec:
        if layer in ("staging", "dwh"):
            warnings.append(
                f"{prefix}: Khai báo 'tests:' rỗng — "
                f"khuyến nghị bổ sung kiểm tra chất lượng dữ liệu (not_null, unique)."
            )
        return errors, warnings, stats

    stats["has_tests"] = True
    stats["columns_protected"] = len(tests_spec)

    has_identifier_test = False

    for col_name, test_list in tests_spec.items():
        if not isinstance(col_name, str) or not col_name.strip():
            errors.append(f"{prefix}: Tên cột trong 'tests:' không hợp lệ: '{col_name}'")
            continue

        is_identifier_col = (
            col_name in ("id", "code", "entity_code", "order_id", "customer_id", "store_id", "product_id")
            or col_name.endswith("_id")
            or col_name.endswith("_code")
            or col_name.endswith("_entity")
        )

        if not isinstance(test_list, list):
            errors.append(f"{prefix}: Tests cho cột '{col_name}' phải là một danh sách (list)")
            continue

        for t in test_list:
            stats["assertions"] += 1

            if isinstance(t, str):
                t_name = t.strip()
                t_args = None
            elif isinstance(t, dict):
                if len(t) != 1:
                    errors.append(
                        f"{prefix}: Test dạng dict trên cột '{col_name}' phải có đúng 1 key là tên test"
                    )
                    continue
                t_name, t_args = next(iter(t.items()))
                if not isinstance(t_args, dict):
                    errors.append(
                        f"{prefix}: Cấu hình test '{t_name}' trên cột '{col_name}' phải là dictionary"
                    )
                    continue
            else:
                errors.append(
                    f"{prefix}: Test entry trên cột '{col_name}' phải là string hoặc dict "
                    f"(nhận được: {type(t).__name__})"
                )
                continue

            # Kiểm tra typo
            if t_name in TEST_TYPO_MAP:
                correct_name = TEST_TYPO_MAP[t_name]
                errors.append(
                    f"{prefix}: Generic test '{t_name}' trên cột '{col_name}' có thể sai chính tả — "
                    f"gợi ý: '{correct_name}'"
                )
                t_name = correct_name  # Phân tích tiếp với tên đúng

            # Kiểm tra generic test name
            if t_name not in VALID_GENERIC_TESTS:
                errors.append(
                    f"{prefix}: Generic test '{t_name}' trên cột '{col_name}' không thuộc allowlist "
                    f"hoặc chưa được hỗ trợ"
                )
                continue

            stats["by_type"][t_name] = stats["by_type"].get(t_name, 0) + 1

            if is_identifier_col and t_name in ("not_null", "unique"):
                has_identifier_test = True

            # Hỗ trợ cả hai dạng: {values: [...]} hoặc {arguments: {values: [...]}}
            actual_args = (
                t_args.get("arguments")
                if (isinstance(t_args, dict) and "arguments" in t_args and isinstance(t_args["arguments"], dict))
                else t_args
            )

            # Kiểm tra required arguments
            if t_name == "accepted_values":
                if actual_args is None or not isinstance(actual_args, dict):
                    errors.append(
                        f"{prefix}: Test 'accepted_values' trên cột '{col_name}' yêu cầu cấu hình arguments dạng dict"
                    )
                else:
                    values = actual_args.get("values")
                    if not isinstance(values, list) or len(values) == 0:
                        errors.append(
                            f"{prefix}: Test 'accepted_values' trên cột '{col_name}' yêu cầu argument 'values' là danh sách không rỗng"
                        )
                    elif len(values) != len(set(values)):
                        warnings.append(
                            f"{prefix}: Test 'accepted_values' trên cột '{col_name}' chứa giá trị trùng lặp trong 'values'"
                        )

            elif t_name == "relationships":
                if actual_args is None or not isinstance(actual_args, dict):
                    errors.append(
                        f"{prefix}: Test 'relationships' trên cột '{col_name}' yêu cầu cấu hình arguments dạng dict"
                    )
                else:
                    to_model = actual_args.get("to")
                    field = actual_args.get("field")
                    if not to_model or not isinstance(to_model, str):
                        errors.append(
                            f"{prefix}: Test 'relationships' trên cột '{col_name}' yêu cầu argument 'to' (chuỗi tên model đích)"
                        )
                    if not field or not isinstance(field, str):
                        errors.append(
                            f"{prefix}: Test 'relationships' trên cột '{col_name}' yêu cầu argument 'field' (chuỗi tên cột đích)"
                        )

            elif t_name in ("expression_is_true", "dbt_utils.expression_is_true"):
                if actual_args is None or not isinstance(actual_args, dict):
                    errors.append(
                        f"{prefix}: Test '{t_name}' trên cột '{col_name}' yêu cầu argument 'expression'"
                    )
                else:
                    expr = actual_args.get("expression")
                    if not expr or not isinstance(expr, str):
                        errors.append(
                            f"{prefix}: Test '{t_name}' trên cột '{col_name}' yêu cầu argument 'expression' là chuỗi SQL biểu thức"
                        )

    # Cảnh báo nếu model staging/dwh có cột identifier nhưng không có test not_null/unique
    if layer in ("staging", "dwh") and not has_identifier_test:
        warnings.append(
            f"{prefix}: Model ở layer '{layer}' chưa có test 'not_null' hoặc 'unique' trên bất kỳ khóa nhận diện (identifier) nào."
        )

    return errors, warnings, stats


def inspect_repository_data_quality(repo_root: pathlib.Path) -> tuple[bool, list[str], list[str], dict[str, Any]]:
    """Quét toàn bộ models trong repository để thẩm định chất lượng Data Tests."""
    import yaml

    all_errors: list[str] = []
    all_warnings: list[str] = []
    stats: dict[str, Any] = {
        "models_scanned": 0,
        "models_with_tests": 0,
        "models_by_layer": {"staging": 0, "dwh": 0, "mart": 0, "other": 0},
        "models_tested_by_layer": {"staging": 0, "dwh": 0, "mart": 0, "other": 0},
        "total_assertions": 0,
        "columns_protected": 0,
        "assertions_by_type": {},
        "errors_count": 0,
        "warnings_count": 0,
    }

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
            if rel_parts & {"runs", "build", "versions", ".current_tmp", ".git", ".quality"}:
                continue

            try:
                content = yaml_path.read_text(encoding="utf-8")
                doc = yaml.safe_load(content)
            except Exception as e:
                all_errors.append(f"{yaml_path.relative_to(repo_root)}: Lỗi phân tích cú pháp YAML — {e}")
                continue

            if isinstance(doc, dict) and doc.get("kind") == "dbt_model":
                stats["models_scanned"] += 1
                meta = doc.get("metadata", {})
                spec = doc.get("spec", {})
                name = meta.get("name") or yaml_path.stem
                layer = spec.get("layer", "other")
                tests = spec.get("tests")

                layer_key = layer if layer in ("staging", "dwh", "mart") else "other"
                stats["models_by_layer"][layer_key] = stats["models_by_layer"].get(layer_key, 0) + 1

                rel_path = str(yaml_path.relative_to(repo_root))
                errs, warns, m_stats = validate_model_data_tests(name, layer, tests, file_path=rel_path)
                all_errors.extend(errs)
                all_warnings.extend(warns)

                if m_stats["has_tests"]:
                    stats["models_with_tests"] += 1
                    stats["models_tested_by_layer"][layer_key] = stats["models_tested_by_layer"].get(layer_key, 0) + 1

                stats["total_assertions"] += m_stats["assertions"]
                stats["columns_protected"] += m_stats["columns_protected"]

                for t_type, count in m_stats["by_type"].items():
                    stats["assertions_by_type"][t_type] = stats["assertions_by_type"].get(t_type, 0) + count

    total_models = stats["models_scanned"]
    coverage_pct = round((stats["models_with_tests"] / total_models * 100), 1) if total_models > 0 else 0.0
    stats["coverage_pct"] = coverage_pct
    stats["errors_count"] = len(all_errors)
    stats["warnings_count"] = len(all_warnings)

    is_success = len(all_errors) == 0
    return is_success, all_errors, all_warnings, stats


def main() -> int:
    parser = argparse.ArgumentParser(description="Archetype Data Quality Inspector")
    parser.add_argument("--root", default=".", help="Đường dẫn root repository")
    parser.add_argument("--strict", action="store_true", help="Coi warnings như errors")
    args = parser.parse_args()

    root_path = pathlib.Path(args.root).resolve()
    is_success, errors, warnings, stats = inspect_repository_data_quality(root_path)

    print("=" * 72)
    print("🛡️  ARCHETYPE DATA QUALITY INSPECTOR")
    print("=" * 72)
    print(f"📁 Root Scanned          : {root_path}")
    print(f"📊 Models Scanned        : {stats['models_scanned']}")
    print(f"✅ Models with Tests     : {stats['models_with_tests']} ({stats.get('coverage_pct', 0)}% coverage)")
    print(f"🛡️  Columns Protected     : {stats['columns_protected']}")
    print(f"🧪 Total Test Assertions : {stats['total_assertions']}")

    # Breakdown by test type
    if stats["assertions_by_type"]:
        breakdown = ", ".join(f"{k}: {v}" for k, v in sorted(stats["assertions_by_type"].items()))
        print(f"   ↳ Types Distribution : {breakdown}")

    # Breakdown by layer
    layer_summary = []
    for l_name in ("staging", "dwh", "mart"):
        scanned = stats["models_by_layer"].get(l_name, 0)
        tested = stats["models_tested_by_layer"].get(l_name, 0)
        layer_summary.append(f"{l_name}: {tested}/{scanned}")
    print(f"   ↳ By Layer (Tested)  : {', '.join(layer_summary)}")

    print(f"❌ Errors Detected       : {stats['errors_count']}")
    print(f"⚠️  Warnings Detected     : {stats['warnings_count']}")
    print("-" * 72)

    if warnings:
        print("⚠️  DATA QUALITY WARNINGS:")
        for w in warnings:
            print(f"   [WARN] {w}")
        print("-" * 72)

    if errors:
        print("❌ DATA QUALITY ERRORS:")
        for e in errors:
            print(f"   [FAIL] {e}")
        print("=" * 72)
        print("💥 DATA QUALITY CHECK FAILED")
        return 1

    if args.strict and warnings:
        print("=" * 72)
        print("💥 DATA QUALITY CHECK FAILED (strict mode treats warnings as errors)")
        return 1

    print("✅ ALL DATA QUALITY CHECKS PASSED!")
    print("=" * 72)
    return 0


if __name__ == "__main__":
    sys.exit(main())
