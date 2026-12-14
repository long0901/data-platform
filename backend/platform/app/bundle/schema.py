"""Bundle schema — kind/version/metadata/spec (theo bitex_refactor / K8s-style)."""

from __future__ import annotations

import os
from typing import Any, Literal

import yaml
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator


class DocMetadata(BaseModel):
    model_config = ConfigDict(extra="allow")
    name: str
    description: str | None = None
    title: str | None = None
    collection: str | None = None


class EntitySpec(BaseModel):
    model_config = ConfigDict(extra="allow")
    code: str
    connection: str


class SourceSpec(BaseModel):
    # extra="allow": key thừa không làm fail; secrets KHÔNG được phép trong bundle
    # (connection reference theo tên — Task 3), validator sẽ warning nếu thấy key nhạy cảm
    model_config = ConfigDict(extra="allow")

    source_type: Literal["sql", "filesystem", "database", "navision", "mysql", "postgres", "python"] = "sql"
    connection: str | None = None  # tên connection trong registry; optional khi có entities hoặc filesystem/python
    table: str | None = None  # bắt buộc cho sql-family
    source_schema: str | None = None  # schema/owner phía nguồn (vd dbo cho Navision)
    entities: list[EntitySpec] | None = None  # backward-compat cho multi-entity
    entity_code: str | None = None  # mã định danh nguồn (vd: HN, HCM, STORE_01)
    entity_column: str | None = "_entity_code"  # tên cột gắn mã nguồn (mặc định _entity_code)
    # Excel ĐÃ BỎ: dlt không có reader excel, bản cũ tự viết transformer pandas/openpyxl.
    # Cần đọc xlsx thì dùng source_type: python (escape hatch).
    file_format: Literal["csv", "parquet", "jsonl"] | None = None  # cho filesystem source
    file_glob: str | None = None  # relative path dưới LANDING_DIR (vd: "sales/*.csv")
    encoding: str | None = None  # forward cho duckdb read_csv (chỉ dùng với csv)
    code_file: str | None = None  # path tới file .py trong bundle (cho python source)
    primary_key: str | list[str] | None = None
    incremental_key: str | None = None
    write_disposition: Literal["append", "replace", "merge"] = "merge"
    chunk_size: int = 10000
    # Backend đọc dữ liệu của sql_table. Mặc định dlt là "sqlalchemy" (mỗi dòng thành object
    # Python) — chậm 10-50x ở scale 300-700GB. "pyarrow" giữ dữ liệu ở dạng Arrow suốt đường
    # đi tới loader. Đặt lại "sqlalchemy" nếu cần add_map thao tác trên từng dict.
    backend: Literal["sqlalchemy", "pyarrow", "connectorx"] = "pyarrow"
    # File format trung gian khi load vào destination. Postgres nạp "csv" bằng COPY (nhanh hơn
    # nhiều so với mặc định insert_values = INSERT ... VALUES).
    loader_file_format: Literal["csv", "parquet", "jsonl", "insert_values"] = "csv"
    # Tên bảng đích trong schema raw, mặc định = table (hoặc name). Bắt buộc set khi nhiều nguồn
    # khác connection cùng tên bảng đổ chung vào raw — không set dest_table riêng sẽ ghi đè lẫn nhau.
    dest_table: str | None = None
    dest_tables: list[str] | None = None  # danh sách bảng raw đích cho custom python source
    columns_map: dict[str, str] | None = (
        None  # ánh xạ tên cột từ file sang destination table (vd: {"CustName": "customer_name"})
    )


class IndexSpec(BaseModel):
    model_config = ConfigDict(extra="allow")
    columns: list[str]
    unique: bool = False
    type: Literal["btree", "hash", "gin", "gist", "brin"] = "btree"


class ModelSpec(BaseModel):
    model_config = ConfigDict(extra="allow")

    layer: Literal["staging", "dwh", "mart"]
    materialized: Literal["view", "table", "incremental", "ephemeral"] = "view"
    unique_key: str | list[str] | None = None
    incremental_strategy: Literal["merge", "delete+insert", "append"] | None = None
    on_schema_change: Literal["append_new_columns", "sync_all_columns", "fail", "ignore"] | None = None
    sql: str = ""
    sql_file: str | None = None  # thay cho sql inline — path tương đối trong bundle
    tests: dict[str, list] = Field(default_factory=dict)
    columns: dict[str, dict[str, Any] | str] = Field(default_factory=dict)
    description: str | None = None
    # Tags để DAG chọn transform theo domain qua dbt_selector (vd "tag:sales") —
    # dbt tự giải dependency, KHÔNG chọn tay từng model vào DAG.
    tags: list[str] = Field(default_factory=list)
    indexes: list[IndexSpec] = Field(default_factory=list)
    rls: bool = False

    @field_validator("layer", mode="before")
    @classmethod
    def _coerce_layer(cls, v: Any) -> str:
        if v in ("dimensions", "facts", "intermediate"):
            return "dwh"
        if v == "marts":
            return "mart"
        return str(v)


class NotifySpec(BaseModel):
    """Thông báo sau khi DAG chạy xong.

    Thay cho `notify_command` (chuỗi shell tự do nhúng thẳng vào BashOperator). URL ở đây
    là DỮ LIỆU truyền cho requests.post, không phải code chạy trong shell — nên không còn
    bề mặt RCE, và không cần allowlist regex để đoán xem chuỗi có nguy hiểm hay không.
    """

    model_config = ConfigDict(extra="forbid")

    type: Literal["none", "log", "webhook"] = "log"
    message: str | None = None  # dùng cho type=log
    url: str | None = None  # dùng cho type=webhook, bắt buộc https
    payload: dict[str, str] = Field(default_factory=dict)
    timeout_seconds: int = 10


class DagSpec(BaseModel):
    model_config = ConfigDict(extra="allow")

    dag_id: str | None = None  # mặc định metadata.name
    schedule: str = "@daily"
    start_date: str | None = None  # YYYY-MM-DD, mặc định 2026-01-01
    catchup: bool = False
    dlt_sources: list[str] = Field(default_factory=list)  # metadata.name của dlt_source
    # Mục tiêu refresh theo data product. Compiler tự đổi thành selector `+<model>`
    # để build model đó cùng toàn bộ upstream cần thiết; không dùng tag làm lịch chạy.
    refresh_targets: list[str] = Field(default_factory=list)
    # Selector tự do chỉ giữ để tương thích workspace cũ. Workspace mới phải dùng
    # refresh_targets hoặc dlt_sources (Auto Downstream), không dùng tag làm SLA.
    dbt_selector: str | None = None
    no_dbt: bool = False  # True = Ingestion-Only (bỏ task dbt_build/test)
    # DEPRECATED, giữ để tương thích bundle cũ. KHÔNG còn được chạy qua shell — chỉ chấp
    # nhận dạng `echo <text>` và phần <text> được in ra log. Dùng `notify` cho nhu cầu mới.
    notify_command: str = "echo 'refresh ok'"
    notify: NotifySpec | None = None

    # --- Tham số vận hành: trước đây hardcode trong dag_compiler nên không đổi được ---
    # Initial load 300-700GB chắc chắn vượt 2 giờ -> dag run bị đánh failed và task bị kill
    # giữa chừng. None = không giới hạn.
    dagrun_timeout_hours: int | None = 2
    # Load lớn fail ở phút thứ 100 mà retry 3 lần là 8 tiếng vô ích -> giảm cho bảng lớn.
    retries: int = 3
    retry_delay_minutes: int = 5
    max_active_runs: int = 1


class SystemSpec(BaseModel):
    model_config = ConfigDict(extra="allow")


class SeedSpec(BaseModel):
    model_config = ConfigDict(extra="allow")

    schema_name: Literal["dwh", "staging", "mart"] | None = "dwh"
    csv_content: str = ""
    csv_file: str | None = None
    columns: dict[str, dict[str, Any]] = Field(default_factory=dict)
    tests: dict[str, list] = Field(default_factory=dict)


class VectorIndexSpec(BaseModel):
    model_config = ConfigDict(extra="allow")
    method: Literal["hnsw", "ivfflat", "none"] = "hnsw"
    name: str | None = None
    options: dict[str, Any] = Field(default_factory=lambda: {"m": 16, "ef_construction": 64})


class VectorSyncSpec(BaseModel):
    model_config = ConfigDict(extra="allow")
    strategy: Literal["manual", "incremental", "full", "pending", "changed"] = "incremental"
    cursor_column: str | None = "updated_at"
    content_hash_column: str | None = "embedding_content_hash"
    batch_size: int = 100


class VectorAccessSpec(BaseModel):
    model_config = ConfigDict(extra="allow")
    rls_mode: Literal["inherit_relation", "public", "custom"] = "inherit_relation"
    filter_columns: list[str] = Field(default_factory=list)


class VectorProfileSpec(BaseModel):
    model_config = ConfigDict(extra="allow")

    mode: Literal["inline", "sidecar"] = "inline"
    relation: str  # e.g. "mart.mart_regional_sales" or "dwh.dim_customers"
    primary_key: str = "id"
    embedding_column: str = "embedding"
    vector_type: Literal["vector", "halfvec"] = "vector"
    content_columns: list[str] = Field(default_factory=list)
    result_columns: list[str] = Field(default_factory=list)
    provider: str = "openai_compatible"
    embedding_model: str = "text-embedding-3-small"
    dimensions: int = 1536
    distance_metric: Literal["cosine", "l2", "ip"] = "cosine"
    index: VectorIndexSpec = Field(default_factory=VectorIndexSpec)
    sync: VectorSyncSpec = Field(default_factory=VectorSyncSpec)
    access: VectorAccessSpec = Field(default_factory=VectorAccessSpec)


class DashboardCardSpec(BaseModel):
    model_config = ConfigDict(extra="allow", protected_namespaces=())

    name: str
    display: Literal[
        "scalar",
        "smartscalar",
        "bar",
        "line",
        "pie",
        "row",
        "gauge",
        "table",
        "area",
        "combo",
        "funnel",
        "map",
        "pivot",
    ] = "table"
    query: str | None = None
    model_ref: str | None = None
    grid: dict[str, int] = Field(default_factory=dict)
    viz_settings: dict[str, Any] = Field(default_factory=dict)
    visualization_settings: dict[str, Any] = Field(default_factory=dict)
    tab_id: Any | None = None
    description: str | None = None
    col: int | None = None
    row: int | None = None
    size_x: int | None = None
    size_y: int | None = None
    series: list[Any] = Field(default_factory=list)
    parameter_mappings: list[Any] = Field(default_factory=list)


class DashboardTabSpec(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: str | None = None
    name: str
    title: str | None = None
    position: int | None = None
    cards: list[DashboardCardSpec] = Field(default_factory=list)


class CuratedModelSpec(BaseModel):
    model_config = ConfigDict(extra="allow")

    name: str
    ref: str | None = None
    query: str | None = None
    description: str | None = None
    pinned: bool = True
    position: int | None = None


class DashboardFilterSpec(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: str | None = None
    name: str
    slug: str | None = None
    type: str = "string/="


class MetabaseCollectionSpec(BaseModel):
    model_config = ConfigDict(extra="allow")
    title: str | None = None
    description: str | None = None
    color: str | None = "#509EE3"
    pinned: bool = True


class MetabaseModelSpec(BaseModel):
    model_config = ConfigDict(extra="allow")
    title: str | None = None
    ref: str | None = None
    query: str | None = None
    description: str | None = None
    pinned: bool = True
    position: int | None = None


class MetabaseQuestionSpec(BaseModel):
    model_config = ConfigDict(extra="allow", protected_namespaces=())
    title: str | None = None
    display: Literal[
        "scalar",
        "smartscalar",
        "bar",
        "line",
        "pie",
        "row",
        "gauge",
        "table",
        "area",
        "combo",
        "funnel",
        "map",
        "pivot",
    ] = "table"
    model_ref: str | None = None
    query: str | None = None
    description: str | None = None
    viz_settings: dict[str, Any] = Field(default_factory=dict)
    visualization_settings: dict[str, Any] = Field(default_factory=dict)


class MetabaseDashcardSpec(BaseModel):
    model_config = ConfigDict(extra="allow")
    question_ref: str | None = None
    card_ref: str | None = None
    name: str | None = None
    display: str | None = None
    query: str | None = None
    grid: dict[str, int] = Field(default_factory=dict)
    viz_settings: dict[str, Any] = Field(default_factory=dict)
    col: int | None = None
    row: int | None = None
    size_x: int | None = None
    size_y: int | None = None


class MetabaseTabSpec(BaseModel):
    model_config = ConfigDict(extra="allow")
    id: str | None = None
    name: str
    title: str | None = None
    position: int | None = None
    cards: list[MetabaseDashcardSpec] = Field(default_factory=list)


class MetabaseDashboardSpec(BaseModel):
    model_config = ConfigDict(extra="allow")
    engine: Literal["metabase", "superset"] = "metabase"
    title: str | None = None
    description: str | None = None
    pinned: bool = True
    collection: str | None = None
    collection_position: int | None = 1
    tabs: list[MetabaseTabSpec] = Field(default_factory=list)
    filters: list[DashboardFilterSpec] = Field(default_factory=list)
    curated_models: list[CuratedModelSpec] = Field(default_factory=list)


BiCollectionSpec = MetabaseCollectionSpec
BiModelSpec = MetabaseModelSpec
BiQuestionSpec = MetabaseQuestionSpec


class BiDashboardSpec(BaseModel):
    model_config = ConfigDict(extra="allow")

    engine: Literal["metabase", "superset"] = "metabase"
    title: str | None = None
    description: str | None = None
    pinned: bool = True
    collection: str = "Phân Tích Bán Lẻ"
    collection_position: int | None = 1
    tabs: list[DashboardTabSpec] = Field(default_factory=list)
    curated_models: list[CuratedModelSpec] = Field(default_factory=list)
    filters: list[DashboardFilterSpec] = Field(default_factory=list)


class ResourceDoc(BaseModel):
    kind: Literal[
        "dlt_source",
        "dbt_model",
        "dbt_seed",
        "dag",
        "system",
        "vector_profile",
        "bi_dashboard",
        "metabase_collection",
        "metabase_model",
        "metabase_question",
        "metabase_dashboard",
        "bi_collection",
        "bi_model",
        "bi_question",
    ]
    version: int = 1
    metadata: DocMetadata
    spec: Any = Field(default_factory=dict)  # dict thô để diff hash; compiler parse typed
    path: str = ""


def parse_doc(raw: dict) -> ResourceDoc | None:
    """Parse dict YAML -> ResourceDoc; None nếu không hợp lệ (validator báo lỗi theo path)."""
    try:
        return ResourceDoc(**raw)
    except ValidationError:
        return None


def _strip_root_prefix(entries: dict[str, bytes]) -> dict[str, bytes]:
    """Nếu zip bọc 1 folder gốc (my_ws/system.yaml) — strip prefix chung.

    Điều kiện: system.yaml không ở root nhưng mọi entry cùng chung 1 folder đầu."""
    if any(p in ("system.yaml", "system.yml") for p in entries):
        return entries
    roots = {p.split("/", 1)[0] for p in entries if "/" in p}
    if len(roots) == 1 and all("/" in p for p in entries):
        root = roots.pop() + "/"
        return {p[len(root) :]: c for p, c in entries.items()}
    return entries


class WorkspaceDoc(BaseModel):
    system: SystemSpec | None = None
    resources: list[ResourceDoc] = Field(default_factory=list)
    parse_errors: list[str] = Field(default_factory=list)

    @classmethod
    def load_from_entries(cls, entries: dict[str, bytes]) -> WorkspaceDoc:
        entries = _strip_root_prefix(entries)
        system = None
        resources: list[ResourceDoc] = []
        parse_errors: list[str] = []
        for path, content in entries.items():
            if path.startswith(("__MACOSX/", ".")) or "/." in path:
                continue
            if not path.endswith((".yaml", ".yml")):
                continue
            try:
                raw = yaml.safe_load(content.decode("utf-8"))
            except (yaml.YAMLError, UnicodeDecodeError) as e:
                parse_errors.append(f"{path}: YAML không hợp lệ ({e.__class__.__name__})")
                continue
            if not isinstance(raw, dict):
                continue
            if path in ("system.yaml", "system.yml"):
                # Validate K8s-style structure: kind/version/metadata/spec
                if raw.get("kind") != "system":
                    parse_errors.append("system.yaml: kind phải là 'system'")
                    continue
                if "version" not in raw:
                    parse_errors.append("system.yaml: version không được khai báo")
                    continue
                if "metadata" not in raw:
                    parse_errors.append("system.yaml: metadata không được khai báo")
                    continue
                try:
                    system = SystemSpec(**raw.get("spec", {}) or {})
                except ValidationError:
                    parse_errors.append("system.yaml: spec không hợp lệ")
                continue
            doc = parse_doc(raw)
            if doc is None:
                parse_errors.append(f"{path}: sai schema kind/version/metadata/spec")
                continue
            if doc.kind == "dlt_source" and isinstance(doc.spec, dict):
                if doc.spec.get("source_type") == "python":
                    code_file = doc.spec.get("code_file")
                    if not isinstance(code_file, str) or not code_file:
                        parse_errors.append(f"{path}: python source missing code_file")
                    else:
                        norm_path = os.path.normpath(code_file).replace("\\", "/")
                        if (
                            not norm_path.endswith(".py")
                            or norm_path.startswith("../")
                            or norm_path.startswith("/")
                            or ".." in norm_path.split("/")
                        ):
                            parse_errors.append(f"{path}: code_file '{code_file}' không an toàn hoặc không phải .py")
                        elif norm_path not in entries:
                            parse_errors.append(f"{path}: không tìm thấy code_file '{code_file}' trong bundle")
                        else:
                            try:
                                entries[norm_path].decode("utf-8")
                            except UnicodeDecodeError:
                                parse_errors.append(f"{path}: code_file '{code_file}' không phải UTF-8 hợp lệ")
            elif doc.kind == "dbt_model" and isinstance(doc.spec, dict):
                sql_file = doc.spec.get("sql_file")
                if sql_file and not doc.spec.get("sql"):
                    norm_path = os.path.normpath(sql_file).replace("\\", "/")
                    if norm_path.startswith("../") or norm_path.startswith("/") or ".." in norm_path.split("/"):
                        parse_errors.append(f"{path}: sql_file '{sql_file}' không an toàn, thoát khỏi bundle")
                    elif norm_path not in entries:
                        parse_errors.append(f"{path}: không tìm thấy file '{sql_file}' trong bundle")
                    else:
                        try:
                            doc.spec["sql"] = entries[norm_path].decode("utf-8")
                        except UnicodeDecodeError:
                            parse_errors.append(f"{path}: file '{sql_file}' không phải UTF-8 hợp lệ")
            elif doc.kind == "dbt_seed" and isinstance(doc.spec, dict):
                csv_file = doc.spec.get("csv_file")
                if csv_file and not doc.spec.get("csv_content"):
                    norm_path = os.path.normpath(csv_file).replace("\\", "/")
                    if norm_path.startswith("../") or norm_path.startswith("/") or ".." in norm_path.split("/"):
                        parse_errors.append(f"{path}: csv_file '{csv_file}' không an toàn, thoát khỏi bundle")
                    elif norm_path not in entries:
                        parse_errors.append(f"{path}: không tìm thấy file '{csv_file}' trong bundle")
                    else:
                        try:
                            doc.spec["csv_content"] = entries[norm_path].decode("utf-8")
                        except UnicodeDecodeError:
                            parse_errors.append(f"{path}: file '{csv_file}' không phải UTF-8 hợp lệ")
            doc.path = path
            resources.append(doc)

        # Auto-pair standalone seeds/*.csv files that don't have a matching YAML yet
        seed_names = {r.metadata.name for r in resources if r.kind == "dbt_seed"}
        for p, content in entries.items():
            if p.startswith("seeds/") and p.endswith(".csv"):
                base_name = os.path.basename(p)[:-4]
                if base_name and base_name not in seed_names:
                    try:
                        csv_text = content.decode("utf-8")
                        auto_doc = ResourceDoc(
                            kind="dbt_seed",
                            version=1,
                            metadata=DocMetadata(name=base_name),
                            spec={"schema_name": "dwh", "csv_content": csv_text, "csv_file": p},
                            path=f"seeds/{base_name}.yaml",
                        )
                        resources.append(auto_doc)
                        seed_names.add(base_name)
                    except UnicodeDecodeError:
                        parse_errors.append(f"{p}: file CSV không phải UTF-8 hợp lệ")

        return cls(system=system, resources=resources, parse_errors=parse_errors)
