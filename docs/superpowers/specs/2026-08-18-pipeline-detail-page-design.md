# Thiết kế Kỹ thuật: Trang Chi tiết Pipeline Riêng (`/pipelines/[dag]`)

- **Ngày tạo**: 2026-08-18
- **Trạng thái**: Đã thống nhất thiết kế
- **Tác giả**: Antigravity & Team Archetype Data Platform

---

## 1. Bối cảnh & Mục tiêu

### 1.1. Bối cảnh
Trước đây, giao diện Quản lý Pipeline (`/pipelines`) hiển thị lịch sử thực thi và kết quả dbt bằng dạng hàng mở rộng (accordion / expandable row `DagRunsDetail`, `DbtRunResultsDetail`) và modal pop-up terminal overlay (`RunTerminal`). 

Thiết kế này có một số hạn chế:
1. Giao diện danh sách bị phân mảnh khi mở rộng dòng, khó quan sát toàn bộ các pipeline khác.
2. Không gian mở rộng trong bảng bị giới hạn chiều rộng, hạn chế việc đọc live terminal log và bảng kết quả per-model dbt.
3. Không đồng nhất về mặt UX với Ingestion Hub (`/dlt` $\rightarrow$ `/dlt/[source]`).

### 1.2. Mục tiêu
1. **Xây dựng trang chi tiết riêng biệt `/pipelines/[dag]`** (Next.js dynamic route):
   - Hiển thị đầy đủ thông tin pipeline DAG: Metadata quản lý bởi workspace, lịch trình chạy (Schedule/Cron), dải 4 chỉ số thống kê (`STATUS`, `SCHEDULE`, `NEXT RUN`, `SOURCES`).
   - Bảng **Pipeline Composition**: Thể hiện các DLT source được gom trong DAG, bảng RAW đích (`raw.<dest_table>`), số downstream dbt models, và badge chế độ chạy dbt (`dbt: <selector>`, `dbt: all models`, `dbt: ingestion only (no_dbt)`).
   - Bảng **Recent Execution Runs** (tối đa 10 runs gần nhất, auto-poll 10s khi có run active).
   - **Inline Terminal & dbt Models Results**: Xem trực tiếp log terminal live với task selector (`dlt_<source>`, `dbt_build`) và bảng kết quả chi tiết từng node dbt ngay bên dưới bảng runs.
   - Thanh công cụ hành động: *Trigger* (kèm live updates), *Pause/Resume*, *Edit*, *Delete* (có xác nhận chống xóa nhầm).
2. **Tinh giản trang danh sách `/pipelines`**:
   - Loại bỏ hoàn toàn cột chevron mở rộng dòng, bỏ các component accordion inline và modal terminal overlay.
   - Thêm nút **Detail** trên từng hàng để điều hướng sang `/pipelines/[dag_id]`.
   - Khi bấm **Trigger** từ trang danh sách $\rightarrow$ Sau khi xác nhận thành công, tự động điều hướng sang `/pipelines/[dag_id]` để xem live log.

---

## 2. Kiến trúc Giao diện & Frontend

### 2.1. File mới: `frontend/src/app/pipelines/[dag]/page.tsx`

#### A. Data Fetching & State
- **URL Param**: Sử dụng React `use(params)` để resolve `params.dag`, decode qua `decodeURIComponent(resolvedParams.dag)`.
- **Truy vấn song song qua `Promise.allSettled`**:
  1. `apiGet<{ dags: DagRecord[] }>("/api/dags")`: Danh sách DAG từ Airflow REST API.
  2. `apiGetDagDocs()`: Danh sách declarative DAG documents từ workspace store.
  3. `apiGetIngestionStatus()`: Metadata các source ingestion và destination RAW tables.
- **Mapping Dữ liệu**:
  - `dagRecord`: Bản ghi trong `dags` có `dag_id === dagId` (hoặc `null` nếu Airflow down / DAG chưa đăng ký).
  - `doc`: Document trong `dagDocs` có `(spec.dag_id || name) === dagId`.
  - `sourceOptions`: Mapping nguồn dữ liệu và xác định `dest_table`, `downstream_models`, `claimedBy`.
- **Xử lý Biên (Edge Cases & Fallbacks)**:
  - **404 Guard**: Nếu sau khi tải xong mà `!doc && !dagRecord` $\rightarrow$ Render khối thông báo "Pipeline DAG Not Found" kèm nút quay lại `/pipelines`.
  - **Airflow Degradation**: Nếu `/api/dags` lỗi nhưng `doc` tồn tại $\rightarrow$ Render banner màu vàng *"Cannot reach Airflow REST API..."*, tiếp tục hiển thị khối Composition và metadata từ doc; phần Runs hiển thị trạng thái kết nối tương ứng.

#### B. Bố cục Trang (Layout Structure)
1. **Breadcrumb & Action Bar**:
   - Back link `← Pipelines` (`/pipelines`).
   - Nút hành động:
     - `Trigger`: Mở dialog xác nhận, gọi `apiTriggerTestRun(dagId)` $\rightarrow$ Kích hoạt `reloadRunsToken` tải lại runs ngay lập tức.
     - `Pause / Resume`: Gọi `apiPauseDag(dagId, !dagRecord.is_paused)`.
     - `Edit`: Mở `PipelineFormModal` (khi có `doc`).
     - `Delete`: Mở `ConfirmDangerDialog` yêu cầu nhập đúng `dagId`. Xử lý lỗi 423 (Plan conflict) với Force Delete $\rightarrow$ Xóa thành công chuyển hướng về `/pipelines`.
2. **Header Card**:
   - Icon `Network`, tên định danh `dagId`, `StatusBadge` (*Active* / *Paused* / *Unknown*).
   - Dòng phụ: Managed by workspace (`doc.name`) hoặc *"not managed by workspace"*, Timetable summary, Notify command (nếu có).
3. **KPI StatCards (4 Cards Grid)**:
   - `STATUS`: Active (success) / Paused (warning) / Unknown (default).
   - `SCHEDULE`: Timetable description / summary.
   - `NEXT RUN`: `formatDateTime(dagRecord.next_dagrun_run_after)`.
   - `SOURCES`: Số lượng dlt sources (`doc.spec.dlt_sources.length`).
4. **Pipeline Composition (`SectionTableCard`)**:
   - Header Toolbar: Badge chế độ dbt (`dbt: <selector>`, `dbt: all models`, `dbt: ingestion only (no_dbt)`).
   - Table columns:
     - `Source Name`: Link dẫn sang `/dlt/[source]` kèm icon cơ sở dữ liệu.
     - `Destination RAW Table`: `raw.<dest_table>`.
     - `Downstream Models`: Số lượng model dbt phụ thuộc.
5. **Recent Execution Runs & Live Terminal (`SectionTableCard`)**:
   - Tải 10 runs gần nhất qua `apiGetDagRuns(dagId, 10)`.
   - Bảng runs: Run ID, Run Type, Execution Date, Duration, StatusBadge, Action buttons (*dbt models*, *View Logs*).
   - **Inline dbt Model Results Panel**: Hiển thị bảng chi tiết các node dbt khi bấm *dbt models* (`apiGetDbtResults(dagId, runId)`).
   - **Inline Terminal Panel**: Hiển thị khung `RunTerminal` khi bấm *View Logs* với các tab task: `dlt_<source_1>`, `dlt_<source_2>`, ..., `dbt_build` (chỉ hiển thị khi `!spec.no_dbt`).

---

### 2.2. Tinh giản trang `frontend/src/app/pipelines/page.tsx`

- **Loại bỏ**:
  - State `expandedDagIds`, hàm `toggleExpand`.
  - Cột chevron ở `TableHeadCell` và `TableCell`.
  - Component nội tuyến `DagRunsDetail` và `DbtRunResultsDetail`.
  - State `terminalModal` và khối render Modal Terminal.
  - Các icon/import không còn sử dụng (`ChevronDown`, `ChevronRight`, `Terminal`, `Layers`, `RunTerminal`).
- **Cập nhật**:
  - Bổ sung nút **Detail** (Link dẫn đến `/pipelines/${encodeURIComponent(dag.dag_id)}`) vào cột Actions của từng dòng.
  - Cập nhật hàm `confirmTrigger`: Sau khi gọi `apiTriggerTestRun` thành công $\rightarrow$ Hiện Toast và gọi `router.push(/pipelines/${encodeURIComponent(dagId)})`.
  - Giữ nguyên các banner cảnh báo và các modal thao tác tạo/sửa/xóa nhanh trên list page.

---

## 3. Kế hoạch Kiểm thử & Xác thực (Verification Plan)

### 3.1. Static Code Analysis
- `npm run typecheck` (`npx tsc --noEmit`) $\rightarrow$ Không có lỗi kiểu TypeScript.
- `npm run lint` (`npx eslint . --quiet`) $\rightarrow$ Không có lỗi linting.

### 3.2. Kiểm thử Trình duyệt Trực quan (MANDATORY CDP Gate theo AGENTS.md)
Thực hiện tự động qua Browser Automation với các kịch bản thực tế:
1. **List Page**: Truy cập `/pipelines`, xác nhận bảng danh sách sạch sẽ, không còn chevron mở rộng dòng, mỗi hàng có nút *Detail*.
2. **Detail Page Navigation**: Nhấp vào nút *Detail* của một pipeline $\rightarrow$ Xác nhận điều hướng sang `/pipelines/[dag_id]`, hiển thị đầy đủ Header Card, 4 StatCards, Composition Table và Recent Runs.
3. **Source Linking**: Bấm vào link source trong bảng Composition $\rightarrow$ Chuyển hướng chính xác sang trang `/dlt/[source]`.
4. **Trigger Flow**:
   - Bấm Trigger từ trang `/pipelines` $\rightarrow$ Tự động chuyển hướng sang `/pipelines/[dag_id]`.
   - Bấm Trigger trực tiếp từ trang `/pipelines/[dag_id]` $\rightarrow$ Danh sách runs được cập nhật và live log terminal hiển thị.
5. **Live Terminal & dbt Results**:
   - Bấm *View Logs* trên một run $\rightarrow$ Khung `RunTerminal` mở inline với các tabs task tương ứng.
   - Bấm *dbt models* $\rightarrow$ Mở bảng chi tiết kết quả chạy per-model dbt.
6. **404 Not Found Handling**: Truy cập route không hợp lệ `/pipelines/non_existent_dag` $\rightarrow$ Xác nhận hiển thị thông báo lỗi thân thiện và nút quay về list.
7. **Bằng chứng Trực quan**: Chụp ảnh màn hình (Screenshots) của các bước trên và đính kèm vào báo cáo nghiệm thu.

---

## 4. Danh sách Tệp thay đổi

| Thao tác | Đường dẫn tệp | Mô tả |
| :--- | :--- | :--- |
| **MỚI** | `frontend/src/app/pipelines/[dag]/page.tsx` | Trang chi tiết Pipeline độc lập |
| **SỬA** | `frontend/src/app/pipelines/page.tsx` | Tinh giản trang danh sách, bỏ accordion, thêm nút Detail và redirect on trigger |
