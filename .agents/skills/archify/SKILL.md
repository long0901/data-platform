---
name: archify
description: Use when visualizing system architecture, Docker topology, API request/response sequences, data pipelines, ETL/ELT lineage, workflow runbooks, or state machine lifecycles as interactive standalone HTML diagrams.
---

# Archify

Biên dịch các bản vẽ kiến trúc và luồng dữ liệu từ định dạng **Typed JSON IR** thành các file **HTML/SVG standalone** có đầy đủ tính năng tương tác (Dark/Light theme, Zoom/Pan, Trace reach upstream/downstream, Path finding, Story player, Export Share Card 1200x630).

---

## Khi nào nên sử dụng (When to Use)

| Loại Diagram | Mục đích chính | Ví dụ áp dụng |
| :--- | :--- | :--- |
| **`architecture`** | Hệ thống, hạ tầng Docker, services, DB, network, roles | Toàn cảnh Docker Compose, Multi-DB isolation, VPC/Region |
| **`workflow`** | Quy trình CI/CD, phê duyệt (approval), runbook vận hành | Pipeline deployment, release delivery, approval gate |
| **`sequence`** | Trình tự gọi API request/response, auth, fallback | API Plan/Apply flow, OAuth2 JWT verify, cache miss query |
| **`dataflow`** | Dòng chảy dữ liệu ETL/ELT, lineage, data privacy (PII) | 4-layer dbt transformation, dlt ingestion raw vs raw_smoke |
| **`lifecycle`** | Máy trạng thái (State machine), retry, cancellation | Airflow DAG/Task states, bundle version lifecycle |

> **Khi KHÔNG dùng:** Sơ đồ vẽ tay tự do (freeform drawing), hình ảnh thiết kế UI mockup chi tiết, hoặc diagram đơn giản 1-2 node (nên dùng Mermaid/Markdown thông thường).

---

## Quick Reference (Lệnh CLI)

| Thao tác | Câu lệnh CLI |
| :--- | :--- |
| **Biên dịch xuất HTML** | `node .agents/skills/archify/bin/archify.mjs deliver <type> input.json output.html --quality showcase` |
| **Kiểm tra độ nét & layout** | `node .agents/skills/archify/bin/archify.mjs validate <type> input.json --quality showcase --json` |
| **Live Preview (Tự reload)** | `node .agents/skills/archify/bin/archify.mjs preview <type> input.json output.html` |
| **Gợi ý & Template nhanh** | `node .agents/skills/archify/bin/archify.mjs guide "Mô tả hệ thống cần vẽ"` |
| **Kiểm tra môi trường** | `node .agents/skills/archify/bin/archify.mjs doctor` |

---

## Quy trình Tác vụ Chuẩn (Authoring Recipe)

1. **Xác định loại diagram**: Chọn 1 trong 5 loại (`architecture`, `workflow`, `sequence`, `dataflow`, `lifecycle`).
2. **Khởi tạo file JSON**:
   - `schema_version`: `1` (hoặc `2` cho workflow).
   - `diagram_type`: Tên loại diagram.
   - `meta`: Ghi `title`, `output`, `quality_profile: "showcase"`, và ít nhất 2 `views` (chế độ lọc focus).
   - `cards`: 2-3 thẻ chú giải tóm tắt kiến trúc.
3. **Validate & Khắc phục lỗi Layout**:
   - Chạy lệnh `archify validate <type> input.json --quality showcase`.
   - Nếu có lỗi đè nhãn chữ (`layout/constraint`), áp dụng đúng gợi ý `labelDy` hoặc `labelAt` của compiler.
4. **Deliver HTML**:
   - Chạy `archify deliver <type> input.json output.html --quality showcase`.
   - Mở file `.html` trực tiếp trên trình duyệt để kiểm tra trực quan.

---

## Cấu trúc JSON IR Chuẩn cho 5 Loại Sơ Đồ

### 1. Architecture (`diagram_type: "architecture"`)
```json
{
  "schema_version": 1,
  "diagram_type": "architecture",
  "meta": {
    "title": "System Architecture",
    "output": "system.architecture.html",
    "quality_profile": "showcase",
    "views": [
      { "id": "main-flow", "label": "Main Flow", "focus": ["web", "api", "db"] }
    ]
  },
  "components": [
    { "id": "web", "type": "frontend", "label": "Web UI", "sublabel": "Next.js", "pos": [40, 200], "size": [140, 60] },
    { "id": "api", "type": "backend", "label": "API Server", "sublabel": "FastAPI", "pos": [260, 200], "size": [150, 64], "tag": ":8010" },
    { "id": "db", "type": "database", "label": "PostgreSQL", "sublabel": "DWH", "pos": [490, 200], "size": [140, 60] }
  ],
  "boundaries": [
    { "kind": "region", "label": "Docker Stack", "wraps": ["web", "api", "db"] }
  ],
  "connections": [
    { "id": "web-to-api", "from": "web", "to": "api", "label": "REST", "variant": "emphasis" },
    { "id": "api-to-db", "from": "api", "to": "db", "label": "SQL" }
  ],
  "cards": [
    { "dot": "cyan", "title": "Overview", "items": ["Frontend -> API -> Database stack"] }
  ]
}
```

### 2. Sequence (`diagram_type: "sequence"`)
```json
{
  "schema_version": 1,
  "diagram_type": "sequence",
  "meta": { "title": "API Request Sequence", "output": "api.sequence.html", "quality_profile": "showcase" },
  "participants": [
    { "id": "user", "type": "external", "label": "User", "sublabel": "Browser" },
    { "id": "api", "type": "backend", "label": "API", "sublabel": "FastAPI" },
    { "id": "db", "type": "database", "label": "Database", "sublabel": "Postgres" }
  ],
  "segments": [
    { "from": 150, "to": 320, "label": "Request Execution" }
  ],
  "messages": [
    { "id": "req", "from": "user", "to": "api", "y": 180, "label": "POST /api/query", "variant": "emphasis" },
    { "id": "query", "from": "api", "to": "db", "y": 220, "label": "SELECT * FROM mart", "variant": "default" },
    { "id": "data", "from": "db", "to": "api", "y": 260, "label": "Row results", "variant": "return" },
    { "id": "res", "from": "api", "to": "user", "y": 300, "label": "200 JSON Response", "variant": "return" }
  ],
  "activations": [
    { "participant": "api", "from": 180, "to": 300, "type": "backend" }
  ],
  "cards": [
    { "dot": "emerald", "title": "Happy Path", "items": ["Fast query response with return messages"] }
  ]
}
```

### 3. Data Flow (`diagram_type: "dataflow"`)
```json
{
  "schema_version": 1,
  "diagram_type": "dataflow",
  "meta": { "title": "Data Pipeline Lineage", "output": "pipeline.dataflow.html", "quality_profile": "showcase" },
  "nodes": [
    { "id": "source", "type": "source", "label": "External Source", "sublabel": "Postgres/Files", "pos": [40, 200], "size": [140, 60] },
    { "id": "raw", "type": "store", "label": "raw Schema", "sublabel": "dlt Ingest", "pos": [260, 200], "size": [140, 60] },
    { "id": "mart", "type": "store", "label": "mart Schema", "sublabel": "dbt Models", "pos": [480, 200], "size": [140, 60] }
  ],
  "flows": [
    { "id": "f1", "from": "source", "to": "raw", "label": "dlt load", "variant": "stream" },
    { "id": "f2", "from": "raw", "to": "mart", "label": "dbt build", "variant": "batch" }
  ],
  "cards": [
    { "dot": "blue", "title": "Lineage", "items": ["Source -> raw -> mart transformation"] }
  ]
}
```

### 4. Lifecycle (`diagram_type: "lifecycle"`)
```json
{
  "schema_version": 1,
  "diagram_type": "lifecycle",
  "meta": { "title": "Task State Machine", "output": "task.lifecycle.html", "quality_profile": "showcase" },
  "lanes": [
    { "id": "main", "label": "Primary Path" },
    { "id": "exceptions", "label": "Retry & Failures" }
  ],
  "states": [
    { "id": "queued", "type": "start", "label": "Queued", "lane": "main", "col": 0 },
    { "id": "running", "type": "active", "label": "Running", "lane": "main", "col": 1 },
    { "id": "success", "type": "success", "label": "Success", "lane": "main", "col": 2 },
    { "id": "retry", "type": "waiting", "label": "Retry Wait", "lane": "exceptions", "col": 0 },
    { "id": "failed", "type": "failure", "label": "Failed", "lane": "exceptions", "col": 1 }
  ],
  "transitions": [
    { "id": "q-to-r", "from": "queued", "to": "running" },
    { "id": "r-to-s", "from": "running", "to": "success", "variant": "emphasis" },
    { "id": "r-to-retry", "from": "running", "to": "retry", "variant": "security" },
    { "id": "retry-to-r", "from": "retry", "to": "running" },
    { "id": "retry-to-f", "from": "retry", "to": "failed", "variant": "security" }
  ],
  "cards": [
    { "dot": "emerald", "title": "State Flow", "items": ["Queued -> Running -> Success with retry loop"] }
  ]
}
```

---

## Các Lỗi Thường Gặp & Cách Khắc Phục (Troubleshooting)

| Lỗi phổ biến | Nguyên nhân | Cách khắc phục |
| :--- | :--- | :--- |
| `[schema/enum] type must be equal to allowed values` | Giá trị `type` của component sai enum | Dùng đúng: `frontend`, `backend`, `database`, `cloud`, `security`, `messagebus`, `external`. |
| `[schema/enum] kind must be equal to allowed values` | Giá trị `kind` của boundary sai enum | Dùng đúng: `region` hoặc `security-group`. |
| `[layout/constraint] Label overlaps component` | Nhãn chữ của mũi tên đè lên khối service | Thêm `labelDy: 30` (hoặc `-30`) vào connection tương ứng. |
| `[layout/constraint] Component overlap` | Tọa độ `pos: [x, y]` của 2 component quá sát nhau | Tăng khoảng cách x hoặc y tối thiểu $\ge 180\text{px}$. |
