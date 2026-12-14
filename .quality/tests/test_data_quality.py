import sys
import pathlib
import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
from data_quality import (
    VALID_GENERIC_TESTS,
    TEST_TYPO_MAP,
    validate_model_data_tests,
    inspect_repository_data_quality,
)


class TestValidateModelDataTests:
    """Test suite cho hàm validate_model_data_tests."""

    def test_valid_generic_tests_pass(self):
        tests_spec = {
            "order_id": ["not_null", "unique"],
            "status": [
                {"accepted_values": {"values": ["pending", "completed", "cancelled"]}}
            ],
            "customer_id": [
                {"relationships": {"to": "dim_customers", "field": "customer_id"}}
            ],
            "net_amount": [
                {"expression_is_true": {"expression": ">= 0"}}
            ],
        }
        errors, warnings, stats = validate_model_data_tests("stg_orders", "staging", tests_spec)
        assert errors == []
        assert stats["assertions"] == 5
        assert stats["columns_protected"] == 4
        assert stats["by_type"]["not_null"] == 1
        assert stats["by_type"]["unique"] == 1
        assert stats["by_type"]["accepted_values"] == 1
        assert stats["by_type"]["relationships"] == 1
        assert stats["by_type"]["expression_is_true"] == 1

    def test_valid_tests_with_arguments_wrapper(self):
        tests_spec = {
            "amount": [
                {"accepted_values": {"arguments": {"values": [10.0, 20.0]}}}
            ],
            "store_id": [
                {"relationships": {"arguments": {"to": "ref('dim_stores')", "field": "id"}}}
            ],
        }
        errors, warnings, stats = validate_model_data_tests("fct_orders", "dwh", tests_spec)
        assert errors == []
        assert stats["assertions"] == 2
        assert stats["by_type"]["accepted_values"] == 1
        assert stats["by_type"]["relationships"] == 1

    def test_typo_detection(self):
        tests_spec = {
            "order_id": ["unqiue", "not_nul"],
            "channel": [{"relationship": {"to": "dim_stores", "field": "id"}}],
            "status": [{"accepted_value": {"values": ["A", "B"]}}],
        }
        errors, warnings, stats = validate_model_data_tests("stg_orders", "staging", tests_spec)
        assert len(errors) == 4
        assert any("sai chính tả — gợi ý: 'unique'" in e for e in errors)
        assert any("sai chính tả — gợi ý: 'not_null'" in e for e in errors)
        assert any("sai chính tả — gợi ý: 'relationships'" in e for e in errors)
        assert any("sai chính tả — gợi ý: 'accepted_values'" in e for e in errors)

    def test_unsupported_test_name(self):
        tests_spec = {
            "order_id": ["completely_invented_test_name"],
        }
        errors, warnings, stats = validate_model_data_tests("stg_orders", "staging", tests_spec)
        assert len(errors) == 1
        assert "không thuộc allowlist" in errors[0]

    def test_malformed_structure_rejected(self):
        errors, warnings, stats = validate_model_data_tests("stg_orders", "staging", "invalid_string")
        assert len(errors) == 1
        assert "phải là dictionary mapping" in errors[0]

        errors, warnings, stats = validate_model_data_tests("stg_orders", "staging", {"id": "not_a_list"})
        assert len(errors) == 1
        assert "phải là một danh sách" in errors[0]

        errors, warnings, stats = validate_model_data_tests("stg_orders", "staging", {"id": [12345]})
        assert len(errors) == 1
        assert "phải là string hoặc dict" in errors[0]

        errors, warnings, stats = validate_model_data_tests("stg_orders", "staging", {"id": [{"t1": {}, "t2": {}}]})
        assert len(errors) == 1
        assert "phải có đúng 1 key" in errors[0]

    def test_accepted_values_validation(self):
        # Empty values
        errors, warnings, _ = validate_model_data_tests(
            "stg_orders", "staging", {"status": [{"accepted_values": {"values": []}}]}
        )
        assert any("danh sách không rỗng" in e for e in errors)

        # Missing values key
        errors, warnings, _ = validate_model_data_tests(
            "stg_orders", "staging", {"status": [{"accepted_values": {}}]}
        )
        assert any("danh sách không rỗng" in e for e in errors)

        # Duplicate values emits warning
        errors, warnings, _ = validate_model_data_tests(
            "stg_orders", "staging", {"status": [{"accepted_values": {"values": ["A", "B", "A"]}}]}
        )
        assert errors == []
        assert any("trùng lặp" in w for w in warnings)

    def test_relationships_validation(self):
        # Missing to
        errors, warnings, _ = validate_model_data_tests(
            "stg_orders", "staging", {"store_id": [{"relationships": {"field": "id"}}]}
        )
        assert any("yêu cầu argument 'to'" in e for e in errors)

        # Missing field
        errors, warnings, _ = validate_model_data_tests(
            "stg_orders", "staging", {"store_id": [{"relationships": {"to": "dim_stores"}}]}
        )
        assert any("yêu cầu argument 'field'" in e for e in errors)

    def test_expression_is_true_validation(self):
        errors, warnings, _ = validate_model_data_tests(
            "stg_orders", "staging", {"amount": [{"expression_is_true": {}}]}
        )
        assert any("yêu cầu argument 'expression'" in e for e in errors)

    def test_staging_missing_tests_warning(self):
        # None tests
        errors, warnings, _ = validate_model_data_tests("stg_orders", "staging", None)
        assert any("chưa khai báo 'tests:'" in w for w in warnings)

        # Empty tests
        errors, warnings, _ = validate_model_data_tests("stg_orders", "staging", {})
        assert any("Khai báo 'tests:' rỗng" in w for w in warnings)

        # Model with non-identifier tests emits warning about missing identifier test
        errors, warnings, _ = validate_model_data_tests(
            "stg_orders", "staging", {"channel": ["not_null"]}
        )
        assert any("chưa có test 'not_null' hoặc 'unique' trên bất kỳ khóa nhận diện" in w for w in warnings)

    def test_legal_entity_is_treated_as_identifier(self):
        errors, warnings, _ = validate_model_data_tests(
            "int_order_totals", "dwh", {"legal_entity": ["not_null"]}
        )
        assert errors == []
        assert not any("chưa có test 'not_null' hoặc 'unique'" in w for w in warnings)


class TestInspectRepositoryDataQuality:
    """Test suite cho hàm inspect_repository_data_quality."""

    def test_inspect_repository_clean(self, tmp_path):
        examples_dir = tmp_path / "examples" / "bundle" / "models"
        examples_dir.mkdir(parents=True)

        model_file = examples_dir / "stg_orders.yaml"
        model_file.write_text("""
kind: dbt_model
version: 1
metadata:
  name: stg_orders
spec:
  layer: staging
  sql: select order_id from raw
  tests:
    order_id:
      - not_null
      - unique
""", encoding="utf-8")

        is_success, errors, warnings, stats = inspect_repository_data_quality(tmp_path)
        assert is_success is True
        assert errors == []
        assert stats["models_scanned"] == 1
        assert stats["models_with_tests"] == 1
        assert stats["coverage_pct"] == 100.0
        assert stats["total_assertions"] == 2
        assert stats["columns_protected"] == 1

    def test_inspect_repository_with_errors(self, tmp_path):
        examples_dir = tmp_path / "examples" / "bundle" / "models"
        examples_dir.mkdir(parents=True)

        model_file = examples_dir / "stg_orders.yaml"
        model_file.write_text("""
kind: dbt_model
version: 1
metadata:
  name: stg_orders
spec:
  layer: staging
  sql: select order_id from raw
  tests:
    order_id:
      - unqiue
""", encoding="utf-8")

        is_success, errors, warnings, stats = inspect_repository_data_quality(tmp_path)
        assert is_success is False
        assert len(errors) == 1
        assert "sai chính tả" in errors[0]
