# Tối Ưu Hóa UI & Logic Pipeline Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Khắc phục triệt để lỗi lệch múi giờ ở Tab Schedule, đồng bộ phản hồi tức thì cho thanh trạng thái Sidebar khi bấm Trigger Run hoặc Xóa Pipeline DAG (Single Source of Truth, không cần F5), bổ sung tìm kiếm thông minh và nhãn chu kỳ trực quan (`Schedule Badge`), xây dựng bộ giải mã và mô phỏng Cron chuẩn xác (`getNextCronRuns`) cho mọi cú pháp cron phức tạp, chuẩn hoá thẻ `Next Scheduled Run` (UTC trên, Local dưới), đồng thời gia cố cấu hình Docker Healthcheck của `platform-api` và giữ vững kiến trúc 2 chế độ nạp/làm mới chuẩn của `PipelineFormModal.tsx`.

**Architecture:**
- **Múi giờ Airflow UTC & Cron Simulation Engine:** Triển khai bộ phân tích và chiếu lịch cron 5 trường đầy đủ (`getNextCronRuns`, `parseCronField`), hỗ trợ chính xác các cú pháp nâng cao (danh sách giờ `0,6,12,18`, bước nhảy `*/N`, dải ngày `1-5`, preset `@hourly`, `@daily`...). Hiển thị song song cả mốc giờ UTC chuẩn Airflow và mốc giờ máy trạm Local (GMT+7).
- **Thẻ Next Scheduled Run Thống Nhất:** Loại bỏ hoàn toàn lỗi trùng lặp giờ (14:15 và 2:15 PM), chuẩn hoá cấu trúc đồng bộ với các thẻ chiếu lịch: Dòng chính hiển thị giờ UTC kèm badge đếm ngược (`in Xm`/`in Xh`), dòng phụ hiển thị giờ Local của máy trạm.
- **Xóa Pipeline Tức Thì (Instant Eviction & Single Source of Truth):** Danh sách pipeline trong Sidebar lấy `dagDocs` từ declarative bundle làm nguồn chân lý duy nhất. Khi xóa pipeline, UI thực hiện optimistic cache eviction lập tức (0ms latency), đồng thời gọi ngầm `DELETE /api/dags/{dag_id}` tới Airflow REST API để xóa metadata sạch sẽ.
- **Phản hồi tức thì khi Trigger (Optimistic Feedback):** Kích hoạt gọi `refetchRecentRuns()` và invalidate query cache `["runs", "recent"]` ngay khi API trigger trả về thành công, giải quyết triệt để độ trễ polling 8 giây ở thanh lịch sử chạy.
- **Smart Search & Schedule Badges:** Mở rộng bộ lọc `filteredItems` để so khớp cả `dagId`, `docName`, `schedule` và các `dlt_sources` đính kèm; bổ sung helper `formatScheduleBadge` hiển thị badge trực quan (`daily`, `15m`, `6h`, `hourly`, `manual`) trên từng pipeline item.
- **Docker Healthcheck Hardening:** Chuyển healthcheck từ `localhost` sang `127.0.0.1` để loại trừ rủi ro timeout do phân giải IPv6, nâng `start_period` lên 60s để thích ứng với độ trễ I/O của lệnh `chown`/`chmod` đệ quy trên ổ đĩa bind-mount WSL2.
- **Form Modal Standards:** Giữ đúng 2 chế độ khai báo chuẩn: `Ingest sources` (nạp RAW qua dlt, `no_dbt: true`) và `Refresh marts` (chạy dbt build qua `refresh_targets`).

**Tech Stack:** Next.js 16 (App Router), React 19, TanStack React Query v5, TailwindCSS, Lucide React, FastAPI, Airflow 3 SDK, Docker Compose.

---

## Global Constraints

- Tuân thủ quy tắc `AGENTS.md`: Trả lời bằng tiếng Việt; tên hàm/file/class giữ tiếng Anh (snake_case/camelCase); commit local sau mỗi task hoàn thành, không push; tự động kích hoạt kiểm thử trình duyệt CDP/Browser Automation chụp ảnh màn hình xác minh giao diện.
- Giữ nguyên các chức năng tương tác cốt lõi: trigger DAG, stop active run, pause/resume timetable, chỉnh sửa và apply YAML qua Plan/Apply engine.
- Tương thích 100% với Airflow 3 LocalExecutor và runtime dlt/dbt của nền tảng.

---

### Task 1: Bộ Giải Mã Cron Chuẩn Xác & Chiếu Lịch Trực Quan (`upcomingRuns` & `getNextCronRuns`)

**Files:**
- Modify: `frontend/src/app/pipelines/page.tsx`

**Interfaces:**
- Consumes: `scheduleVal` từ `PipelineScheduleTab`, múi giờ máy tính và chuẩn UTC.
- Produces: Mảng các lượt chạy dự kiến chính xác cho mọi cú pháp cron phức tạp (`utc`, `local`, `relative`).

- [x] **Step 1: Xây dựng hàm phân tích trường Cron `parseCronField`**
  - Xử lý đầy đủ: wildcard `*`, bước nhảy `*/N`, dải số `A-B`, danh sách số phân tách bằng dấu phẩy `A,B,C` (ví dụ: `0,6,12,18`).
  - Hỗ trợ chuẩn hóa ngày trong tuần (dow 7 $\to$ 0 cho Sunday).

- [x] **Step 2: Xây dựng Cron Simulation Engine `getNextCronRuns`**
  - Hỗ trợ các preset chuẩn: `@hourly`, `@daily`, `@weekly`, `@monthly`, `@yearly`.
  - Duyệt thời gian theo phút/giờ/ngày/tháng theo múi giờ UTC, xử lý đúng điều kiện giao thoa ngày trong tháng (DOM) và ngày trong tuần (DOW).
  - Khắc phục triệt để lỗi bỏ sót các mốc giờ trong ngày khi cấu hình cron nhiều giờ (như `10 0,6,12,18 * * *`).

- [x] **Step 3: Cập nhật `upcomingRuns` và giao diện thẻ `Next 4 Projected Runs`**
  - Sử dụng `getNextCronRuns(scheduleVal, 4)` để chiếu chính xác 4 lần chạy tiếp theo.
  - Hiển thị 2 dòng thông tin:
    - Dòng trên: Mốc giờ UTC chuẩn Airflow + nhãn khoảng thời gian (`in 11m`, `in 4h`).
    - Dòng dưới: Mốc giờ Local máy trạm (`Local: YYYY-MM-DD HH:mm`).

- [x] **Step 4: Chuẩn hóa mô tả tiếng Anh trong `describeCronInEnglish`**
  - Định dạng hiển thị danh sách giờ phân tách bằng dấu phẩy: `Runs daily at 00:10, 06:10, 12:10, 18:10 UTC`.

---

### Task 2: Chuẩn Hóa Ô `Next Scheduled Run` (Khắc Phục Trùng Lặp Giờ)

**Files:**
- Modify: `frontend/src/app/pipelines/page.tsx`

**Interfaces:**
- Consumes: `selectedDag?.next_dagrun_run_after` từ Airflow REST API.
- Produces: Ô hiển thị lịch chạy tiếp theo đồng bộ 100% với các ô chiếu lịch bên dưới.

- [x] **Step 1: Loại bỏ logic format giờ Local trùng lặp**
  - Phân tích nguyên nhân: `formatDateTime` và `new Date().toLocaleString()` đều tự động chuyển sang giờ Local, gây trùng lặp (ví dụ: `14:15` và `2:15:00 PM`).
  - Tách bạch 2 biến định dạng rõ ràng: `nextRunUtcStr` (chuẩn UTC) và `nextRunLocalStr` (chuẩn Local).

- [x] **Step 2: Cập nhật cấu trúc hiển thị thẻ `Next Scheduled Run`**
  - Dòng trên (chính): Giờ **UTC** kèm badge đếm ngược: `YYYY-MM-DD HH:mm UTC [in Xm / in Xh]`.
  - Dòng dưới (phụ): Giờ **Local** máy tính: `Local: YYYY-MM-DD HH:mm`.

---

### Task 3: Xóa Pipeline Tức Thì Không Cần F5 & Tối Ưu Hóa Sidebar

**Files:**
- Modify: `backend/platform/app/airflow_client.py`
- Modify: `backend/platform/app/api.py`
- Modify: `frontend/src/lib/api.ts`
- Modify: `frontend/src/app/pipelines/page.tsx`

**Interfaces:**
- Consumes: `dags`, `dagDocs`, `deleteConfirm`, `deleteForceConfirm`.
- Produces: Thao tác xóa DAG biến mất ngay lập tức khỏi UI (0ms), đồng thời xóa sạch metadata trong Airflow DB.

- [x] **Step 1: Backend Client & API Endpoint Xóa DAG**
  - `airflow_client.py`: Bổ sung `delete_dag(dag_id: str)` gọi `DELETE /dags/{dag_id}` tới Airflow 3 REST API.
  - `api.py`: Bổ sung `@router.delete("/dags/{dag_id}")`, xác thực định dạng `NAME_RE`, bảo vệ các DAG tĩnh `STATIC_DAG_IDS`.

- [x] **Step 2: Frontend API Client**
  - `api.ts`: Bổ sung `apiDeleteAirflowDag(dagId: string)` gọi tới endpoint DELETE của backend.

- [x] **Step 3: Thiết lập `dagDocs` là Single Source of Truth cho danh sách Pipelines**
  - Chuyển `allDagItems` sang render trực tiếp từ `dagDocs` (thay vì phụ thuộc vào Airflow dag-processor quét file).
  - Khi pipeline bị xóa khỏi workspace bundle, item biến mất ngay lập tức khỏi Sidebar.

- [x] **Step 4: Optimistic Cache Eviction trong `handleDelete` & `deleteForceConfirm`**
  - Loại bỏ ngay pipeline bị xóa khỏi cache React Query `["workspace", "dags"]` và `["airflow", "dags"]`.
  - Gọi bất đồng bộ `apiDeleteAirflowDag(dagToDelete)` để dọn dẹp Airflow metadata DB mà không chặn UI.

- [x] **Step 5: Thêm Schedule Badges & Smart Search**
  - Bổ sung helper `formatScheduleBadge` hiển thị badge trực quan (`daily`, `15m`, `6h`, `hourly`, `manual`).
  - Mở rộng `filteredItems` tìm kiếm đồng thời theo `dagId`, `docName`, `schedule`, và danh sách `sources`.

- [x] **Step 6: Phản hồi tức thì khi Trigger Run (`handleTrigger`)**
  - Kích hoạt `refetchRecentRuns()` và invalidate `["runs", "recent"]` ngay khi API trigger trả về thành công.

- [x] **Step 7: Thanh kéo chỉnh độ rộng Sidebar (Resizable Sidebar)**
  - Bổ sung thanh kéo thả chuột ở mép phải của Sidebar với con trỏ `col-resize`, giới hạn từ 220px đến 600px.
  - Cho phép người dùng kéo giãn để xem trọn vẹn các tên Pipeline dài mà không bị che khuất (`truncate`).
  - Hỗ trợ nhấp đúp để khôi phục độ rộng mặc định (280px) và tự động lưu độ rộng ưa thích vào `localStorage`.

---

### Task 4: Gia Cố Container Platform-API & Docker Healthcheck

**Files:**
- Modify: `docker-compose.yml`

**Interfaces:**
- Consumes: Cấu hình healthcheck của Docker Compose.
- Produces: Service `platform-api` khởi động ổn định, không bị lỗi `unhealthy` do I/O latency trên WSL2 mount.

- [x] **Step 1: Khắc phục phân giải IPv6 trong Healthcheck Test**
  - Chuyển URL healthcheck từ `http://localhost:8000/api/health` sang `http://127.0.0.1:8000/api/health` để kết nối IPv4 trực tiếp, triệt tiêu nguy cơ timeout do phân giải IPv6 (`::1`).

- [x] **Step 2: Tăng thời gian ân hạn `start_period` và tham số Retry**
  - Tăng `start_period` từ `10s` lên `60s` để `docker-entrypoint.sh` có đủ thời gian chạy đệ quy `chown`/`chmod` trên thư mục bind-mount WSL2.
  - Tăng `timeout: 10s`, `retries: 15`, và tham số `timeout=5` trong Python urllib script.

---

### Task 5: Chuẩn Hóa Pipeline Form Modal Theo 2 Chế Độ Ban Đầu

**Files:**
- Modify: `frontend/src/components/ui/PipelineFormModal.tsx`

**Interfaces:**
- Consumes: `sources`, `fullLineage`, `initialData`.
- Produces: Form modal tạo/sửa pipeline DAG tuân thủ chặt chẽ 2 luồng: `Ingest sources` và `Refresh marts`.

- [x] **Step 1: Khôi phục kiểu dữ liệu `jobKind`**
  - Khóa chặt `jobKind: "ingest" | "refresh"` và khởi tạo dựa trên `initialRefreshTargets.length > 0`.

- [x] **Step 2: Chuẩn hoá giao diện chọn Job Type và form fields**
  - Hiển thị 2 nút lựa chọn: `Ingest sources` và `Refresh marts`.
  - Nếu `jobKind === "ingest"`: Hiển thị danh sách Ingestion Sources (bắt buộc chọn $\ge 1$ source, `no_dbt: true`).
  - Nếu `jobKind === "refresh"`: Hiển thị danh sách Mart Refresh Targets (bắt buộc chọn $\ge 1$ target).
  - Loại bỏ hoàn toàn các logic dư thừa liên quan đến tùy chọn Full ELT để tránh vi phạm cấu trúc declarative bundle đã chốt.

---

---

### Task 6: Tối Ưu Hóa Khả Năng Tự Phục Hồi & Chống Kẹt Task (Resilience & Fail-Fast)

**Files:**
- Modify: `backend/platform/app/compiler/dag_compiler.py`
- Modify: `backend/airflow/dags/adhoc_ingest.py`
- Modify: `backend/airflow/dags/adhoc_dbt.py`
- Modify: `backend/platform/tests/test_dag_compiler_targeted.py`

**Interfaces:**
- Consumes: `DagSpec`, Airflow BaseOperator timeout & retry parameters.
- Produces: Các DAG biên dịch và static DAGs có cơ chế fail-fast và retry thông minh, không bao giờ kẹt slot worker.

- [x] **Step 1: Bổ sung `execution_timeout` ở cấp Task trong `dag_compiler.py`**
  - Task nạp `dlt_{s}`: Gán timeout tự động `timedelta(minutes=min(45, dagrun_timeout_hours * 60))` hoặc theo `dagrun_timeout_hours` (nếu không giới hạn thì `None`). Ngăn chặn triệt để tình trạng socket ngoại vi bị treo chiếm giữ slot scheduler.
  - Task biến đổi `dbt_build`: Gán timeout theo `dagrun_timeout_hours` để chống deadlock database.
  - Task thông báo `refresh_notify`: Gán `execution_timeout=timedelta(minutes=5)` để đảm bảo bước notify luôn kết thúc nhanh gọn.

- [x] **Step 2: Kích hoạt `retry_exponential_backoff` & `max_retry_delay`**
  - Cập nhật `DEFAULT_ARGS` trong các DAG biên dịch:
    - `"retry_exponential_backoff": True`
    - `"max_retry_delay": timedelta(minutes=30)`
  - Giúp các lần retry tự động giãn cách thông minh (ví dụ 5m $\to$ 10m $\to$ 20m), chống thundering herd khi database nguồn đang khởi động lại.

- [x] **Step 3: Cập nhật các Static DAGs (`adhoc_ingest.py` & `adhoc_dbt.py`)**
  - `adhoc_ingest.py`: Thêm `execution_timeout=timedelta(minutes=30)` cho `dlt_ingest` và `dbt_build`, kèm exponential retry backoff.
  - `adhoc_dbt.py`: Thêm `execution_timeout=timedelta(minutes=15)` cho `dbt_run`.

- [x] **Step 4: Unit Test Xác Minh**
  - Thêm test `test_task_execution_timeouts_and_backoff` trong `test_dag_compiler_targeted.py` để bảo đảm regression test 100%.

---

### Task 7: Kiểm Thử và Xác Minh Toàn Diện (Verification & Testing)

**Files:**
- Test Scenarios: Môi trường Web UI `http://localhost:3010/pipelines`.

- [x] **Step 1: Kiểm thử hiển thị Badge Chu kỳ và Nhóm Sidebar**
  - Xác minh `retail_ingest_oms_15m` có badge `15m`, các DAG daily có badge `daily`.
- [x] **Step 2: Kiểm thử Tìm kiếm thông minh**
  - Gõ `mssql` $\to$ lọc ra DAG chứa nguồn MSSQL; gõ `15m` $\to$ lọc ra các DAG chu kỳ 15 phút.
- [x] **Step 3: Kiểm thử Múi giờ và Cron Simulation Engine**
  - Nhập cron đa mốc giờ `10 0,6,12,18 * * *` $\to$ xác minh 4 thẻ chiếu lịch hiển thị đầy đủ các mốc `00:10`, `06:10`, `12:10`, `18:10 UTC`, không bị nhảy ngày hay bỏ sót.
  - Xác minh dòng mô tả: `Runs daily at 00:10, 06:10, 12:10, 18:10 UTC`.
- [x] **Step 4: Kiểm thử Ô Next Scheduled Run**
  - Xác minh hiển thị chuẩn: Ở trên là giờ UTC (`2026-09-08 07:45 UTC [in 11m]`), ở dưới là giờ Local (`Local: 2026-09-08 14:45`), không còn bị trùng lặp giờ.
- [x] **Step 5: Kiểm thử Xóa Pipeline Tức Thì (Instant Delete)**
  - Thực hiện xóa 1 Pipeline DAG $\to$ xác minh pipeline biến mất ngay lập tức khỏi Sidebar không cần F5.
- [x] **Step 6: Kiểm thử Modal Tạo Pipeline**
  - Mở `+ New` $\to$ xác minh có 2 chế độ `Ingest sources` và `Refresh marts`, hoạt động mượt mà và preview đúng Plan Diff.
- [x] **Step 7: Kiểm thử Phản hồi Trigger Run**
  - Bấm *Trigger Run* $\to$ kiểm tra danh sách Run History bên trái xuất hiện lượt chạy mới ngay lập tức.
- [x] **Step 8: Kiểm thử Khởi động Container & Healthcheck**
  - Kiểm tra `platform-api` khởi động và đạt trạng thái `(healthy)` mượt mà qua `127.0.0.1:8000/api/health`.
- [x] **Step 9: Kiểm thử Biên dịch Task Timeouts & Exponential Retry Backoff**
  - Xác minh các file DAG biên dịch và static DAGs có `execution_timeout` và `retry_exponential_backoff`.
