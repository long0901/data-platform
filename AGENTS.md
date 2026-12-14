# AGENTS.md

Trạng thái: **Phase 1 Hoàn thành & Production-Ready Control Plane** — Hệ thống đã có đầy đủ mã nguồn (FastAPI Backend 330+ tests, Next.js 16 Frontend UI, Airflow 3 Task SDK, dlt 1.30, dbt 1.11, Postgres 18). Nguồn chuẩn cấu trúc là declarative bundle trong `workspace/`.

## Ngôn ngữ & workflow

- **Trả lời bằng tiếng Việt.** Tên hàm/model/table giữ tiếng Anh (snake_case).
- **Commit local sau mỗi phần quan trọng hoàn thành** (dùng làm backup). **KHÔNG push** — push thủ công bởi người dùng. Không amend, không force.

## Kiến trúc Đã Hoàn thiện & Chốt Hạ

1. **Airflow 3 & Executor**:
   - **`LocalExecutor`** duy nhất (toàn bộ task chạy trực tiếp trong container `airflow-scheduler`).
   - Anchor `x-airflow-task-runtime` trong `docker-compose.yml` cung cấp mount và credentials cho task runtime.
   - **Batch Pipeline DAG**: `[dlt_sources] >> dbt_build >> refresh_notify (trigger_rule="all_done")`. Không có task `dbt_test` riêng (`dbt build` đã chạy test kèm theo mỗi model).
   - **Ad-hoc Static DAGs (`adhoc_ingest`, `adhoc_build`)**: Dùng cho Test Run (Smoke test 100 dòng vào `raw_smoke`), Run Now độc lập và Preview Model mà không cần source/model phải thuộc pipeline cố định. Khai báo `is_paused_upon_creation=False` để tránh kẹt queue.

2. **dlt Ingestion (v1.30.0+)**:
   - Nạp vào schema `raw` (production) hoặc `raw_smoke` (test run).
   - **Smoke Test Isolation**: Sử dụng `pipelines_dir` tạm riêng và tự dọn dẹp sau khi chạy để tránh ô nhiễm pending package.
   - Hỗ trợ Composite PK (`primary_key: "id, _legal_entity"`) và Incremental Cursor (`incremental_key`).
   - Form/Endpoint khoá chặt enum `csv`, `parquet`, `jsonl` (không dùng Excel trực tiếp để tránh type drift).

3. **dbt Transformation (v1.11+)**:
   - Biến đổi dữ liệu theo đúng 4 layer kiến trúc: `raw` $\to$ `staging` $\to$ `dwh` $\to$ `mart` (không dùng intermediate layer).
   - **Lineage Resolution**: Đọc quan hệ phụ thuộc downstream trực tiếp từ `manifest.json` của dbt (không dùng regex thô).
   - **Model Indexes**: Hỗ trợ khai báo PostgreSQL indexes (`btree`, `hash`, `brin`) trực tiếp trong `ModelSpec`.
   - **Model Preview**: Sử dụng `dbt show --limit 5` (TUYỆT ĐỐI KHÔNG dùng `dbt --empty` trên bảng `materialized: table` vì sẽ làm rỗng dữ liệu production).

4. **PostgreSQL 18**:
   - 1 instance, 2 DB: `dwh` (các schemas `raw`, `staging`, `dwh`, `mart`, kèm nội bộ `raw_staging`, `raw_smoke`) + `airflow` (metadata).
   - Phân quyền theo layer: `airflow_user` (chỉ db airflow), `dlt_user` (ghi raw), `dbt_user` (đọc raw, ghi staging/dwh/mart), `bi_user` (chỉ đọc mart).

5. **Declarative Bundle & Plan/Apply Engine**:
   - Mọi thay đổi source/model/dag đi qua `POST /api/plan` $\to$ Review Zipper Diff $\to$ `POST /api/apply` hoặc `POST /api/rollback/{apply_id}`.

## Version Pin (Chuẩn 100% - Không nâng tùy tiện)

`pgvector/pgvector:0.8.6-pg18-trixie` (PostgreSQL 18), `apache/airflow:3.3.1-python3.13`, `dlt[postgres]==1.30.0`, `dbt-core==1.11.12`, `dbt-postgres==1.11.0`. Đổi dependency phải qua CI validate.

## Môi trường (Windows + WSL)

- Workspace là path WSL truy cập từ Windows: `\\wsl.localhost\Ubuntu-24.04\home\cthuy\archetype\architype`.
- Mọi lệnh docker/compose/python/dbt chạy trong container hoặc môi trường Linux.
- Git remote: `git@github.com:Cao-Thanh-Huy/architype.git`, branch `dev`.

## Quy tắc Bắt buộc: Kiểm thử Web UI & Bằng chứng Trực quan (MANDATORY GATE)

- **Tự động kích hoạt sau mỗi thay đổi UI (Auto-trigger on UI changes)**: BẤT KỲ KHI NÀO có chỉnh sửa code Frontend/UI (trong `frontend/`), sau khi build xong **BẮT BUỘC PHẢI TỰ ĐỘNG** kích hoạt kiểm thử trình duyệt CDP / Browser Automation Playwright để tương tác thực tế và chụp ảnh màn hình trước khi báo hoàn thành. TUYỆT ĐỐI KHÔNG kết thúc lượt chỉ bằng lệnh `next build`/`npm build`.
- **Thao tác như người dùng thật (Real User Simulation)**: Mô phỏng chính xác hành vi người dùng thật (di chuyển chuột, click, gõ text với độ trễ tự nhiên).
- **Bằng chứng báo cáo trực quan (Visual Evidence)**: Mỗi lần kiểm thử giao diện, bắt buộc chụp ảnh màn hình kết quả và nhúng bằng chứng trực quan vào báo cáo.
- **Chống Treo Task Tuyệt đối (Anti-Hang Guardrail)**: Để ngăn Antigravity bị treo vĩnh viễn khi chạy task kiểm thử:
  1. *Fail-Fast Timeout*: Luôn set action timeout tối đa 5000ms (5s). Tuyệt đối KHÔNG dùng `waitUntil: "networkidle"` trên các trang có SSE/WebSocket (dùng `domcontentloaded` + `waitForSelector`).
  2. *Resilient Selector*: Dùng selector đa hình `:is(input, textarea)[placeholder*="..."]` hoặc helper `resolveInput()` từ `frontend/scripts/playwright-guardrail.mjs` để không bị kẹt khi DOM thay đổi giữa `<input>` và `<textarea>`.
  3. *Deterministic Cleanup*: Bắt buộc bọc bằng `withGuardedPage()` hoặc `try ... finally { await browser.close() }` để không để lại zombie Chromium/driver chiếm cổng.
  4. *OS Watchdog Runner*: Chạy script kiểm thử qua `bash frontend/scripts/run-ui-verify.sh <script.mjs>` (được bảo vệ bởi OS hard-timeout 60s và pre-flight cleanup).
  5. *Tuyệt Đối Không Spawn Server Ad-hoc Bằng Chaining `&& nohup ... &`*: Tuyệt đối không tự ý khởi động server Node/Next.js trên host bằng toán tử nối chuỗi `&& nohup ... &` (gây kẹt File Descriptors mở khiến Antigravity `run_command` bị treo vĩnh viễn). Sử dụng trực tiếp container production `archetype-dp-platform-web-1` (port 3010) đã chạy sẵn. Nếu bắt buộc phải chạy daemon ngầm, bắt buộc phải detach triệt để: `command >/dev/null 2>&1 </dev/null & disown`.
