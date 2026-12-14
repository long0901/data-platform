# dbt PostgreSQL Indexes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bổ sung tính năng định nghĩa PostgreSQL Indexes trực tiếp từ Declarative Model Spec (UI và YAML bundle) vào cấu hình model dbt (`dbt-postgres`), tự động sinh lệnh `CREATE INDEX` khi build các bảng `dimensions`, `facts`, `marts`.

**Architecture:** Mở rộng `ModelSpec` với trường `indexes: list[IndexSpec]`. `dbt_compiler.py` render khối `indexes` vào `config` của file `<model>.yml`. `validator.py` kiểm tra tính hợp lệ và cảnh báo nếu gắn index vào `view`. `ModelFormModal.tsx` trên Frontend cung cấp giao diện trực quan để người dùng thêm/bớt index khi tạo model.

**Tech Stack:** Python 3.11+, Pydantic v2, dbt-core 1.11.x, dbt-postgres 1.11.0, Next.js 14, TypeScript, TailwindCSS.

## Global Constraints
- Tuân thủ nguyên tắc 80/20: `indexes` là tùy chọn (`default_factory=list`), không làm ảnh hưởng các model hiện có (100% backward compatibility).
- Chỉ cho phép index types được PostgreSQL hỗ trợ: `btree`, `hash`, `gin`, `gist`, `brin` (mặc định `btree`).
- Tên model và tên cột phải tuân thủ regex `SAFE_NAME_RE`.

---

### Task 1: Schema & Compiler Support for Model Indexes

**Files:**
- Modify: `backend/platform/app/bundle/schema.py:55-66`
- Modify: `backend/platform/app/bundle/model_edit.py:15-33`
- Modify: `backend/platform/app/compiler/dbt_compiler.py:20-35`
- Test: `backend/platform/tests/test_model_indexes.py`

- [ ] **Step 1: Write failing tests for ModelSpec schema & dbt compiler with indexes**

```python
# backend/platform/tests/test_model_indexes.py
import pytest
from app.bundle.schema import ModelSpec, IndexSpec
from app.compiler.dbt_compiler import compile_dbt_model
import yaml

def test_model_spec_indexes_schema():
    spec = ModelSpec(
        layer="facts",
        sql="select 1 as id, '2026-08-19' as updated_at",
        indexes=[
            IndexSpec(columns=["updated_at"]),
            IndexSpec(columns=["id"], unique=True, type="btree"),
        ],
    )
    assert len(spec.indexes) == 2
    assert spec.indexes[0].columns == ["updated_at"]
    assert spec.indexes[1].unique is True

def test_compile_dbt_model_with_indexes():
    spec = ModelSpec(
        layer="facts",
        sql="select 1 as id, '2026-08-19' as updated_at",
        indexes=[
            IndexSpec(columns=["updated_at"]),
            IndexSpec(columns=["id"], unique=True),
        ],
    )
    sql_out, yml_out = compile_dbt_model(spec, "fact_test")
    parsed_yml = yaml.safe_load(yml_out)
    model_cfg = parsed_yml["models"][0]["config"]
    assert "indexes" in model_cfg
    assert len(model_cfg["indexes"]) == 2
    assert model_cfg["indexes"][0] == {"columns": ["updated_at"], "type": "btree", "unique": False}
    assert model_cfg["indexes"][1] == {"columns": ["id"], "type": "btree", "unique": True}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest backend/platform/tests/test_model_indexes.py -v`

- [ ] **Step 3: Implement IndexSpec and update compiler**

Cập nhật `backend/platform/app/bundle/schema.py`:
```python
class IndexSpec(BaseModel):
    model_config = ConfigDict(extra="allow")
    columns: list[str]
    unique: bool = False
    type: Literal["btree", "hash", "gin", "gist", "brin"] = "btree"

class ModelSpec(BaseModel):
    ...
    indexes: list[IndexSpec] = Field(default_factory=list)
```

Cập nhật `backend/platform/app/compiler/dbt_compiler.py`:
```python
if spec.indexes:
    config["indexes"] = [idx.model_dump(exclude_none=True) for idx in spec.indexes]
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pytest backend/platform/tests/test_model_indexes.py -v`

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/bundle/schema.py backend/platform/app/compiler/dbt_compiler.py backend/platform/app/bundle/model_edit.py backend/platform/tests/test_model_indexes.py
git commit -m "feat(dbt): add PostgreSQL indexes support to ModelSpec and dbt_compiler"
```

---

### Task 2: Validator Rules & Warnings for Model Indexes

**Files:**
- Modify: `backend/platform/app/bundle/validator.py`
- Test: `backend/platform/tests/test_model_indexes.py`

- [ ] **Step 1: Write test for validator warnings and errors on indexes**

```python
# Thêm vào test_model_indexes.py
from app.bundle.validator import validate_workspace, collect_workspace_warnings
from app.bundle.schema import WorkspaceDoc, DocMetadata

def test_validator_rejects_empty_index_columns():
    doc = WorkspaceDoc(
        kind="dbt_model",
        version=1,
        metadata=DocMetadata(name="fact_invalid"),
        spec={
            "layer": "facts",
            "sql": "select 1 as id",
            "indexes": [{"columns": []}],
        },
    )
    errors = validate_workspace([doc])
    assert any("columns" in err.lower() for err in errors)

def test_validator_warns_on_view_layer_with_indexes():
    doc = WorkspaceDoc(
        kind="dbt_model",
        version=1,
        metadata=DocMetadata(name="stg_warning"),
        spec={
            "layer": "staging",
            "sql": "select 1 as id",
            "indexes": [{"columns": ["id"]}],
        },
    )
    warnings = collect_workspace_warnings([doc])
    assert any("staging" in w.lower() or "view" in w.lower() for w in warnings)
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest backend/platform/tests/test_model_indexes.py -v`

- [ ] **Step 3: Implement validator logic in `bundle/validator.py`**

- [ ] **Step 4: Run test to verify it passes**

Run: `pytest backend/platform/tests/test_model_indexes.py -v`

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/bundle/validator.py backend/platform/tests/test_model_indexes.py
git commit -m "feat(validator): add index column validation and view layer warnings"
```

---

### Task 3: Frontend ModelFormModal UI Support for Indexes

**Files:**
- Modify: `frontend/src/components/ui/ModelFormModal.tsx`
- Modify: `frontend/src/lib/api.ts`

- [ ] **Step 1: Update frontend type definitions in `api.ts`**
- [ ] **Step 2: Add Index configuration UI to `ModelFormModal.tsx`**
  - Hiển thị phần "Indexes (Query Optimization)" khi chọn layer `dimensions`, `facts`, `marts`.
  - Cho phép nhập danh sách cột (phân tách dấu phẩy hoặc tag chip).
  - Checkbox `Unique` và dropdown chọn Index type (`btree` mặc định).
- [ ] **Step 3: Verify TypeScript build**

Run: `cd frontend && npx tsc --noEmit`

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/ui/ModelFormModal.tsx frontend/src/lib/api.ts
git commit -m "feat(ui): add PostgreSQL indexes configuration to ModelFormModal"
```
