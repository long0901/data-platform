# Security checklist (Phase 1)

Đã làm (Plan A):
- [x] Secrets ngoài repo: `.env` gitignored, `.env.example` là mẫu
- [x] Image pin version: pgvector/pgvector:0.8.6-pg18-trixie (PostgreSQL 18), apache/airflow:3.3.1-python3.13; monitoring/BI pins are in docker-compose.yml (mock sources excluded)
- [x] Postgres bind 127.0.0.1 (dev); không publish port trong prod
- [x] Container non-root (airflow=UID 50000, postgres user)
- [x] Roles least-privilege: airflow_user/dlt_user/dbt_user/bi_user
- [x] Backup pg_dump hàng ngày (cron) + script test restore (thủ công)
- [x] Dependency/vulnerability scan (Trivy CRITICAL gate) trong CI
- [x] Worker image bất biến theo tag, rollback bằng đổi tag
- [x] Worker chạy non-root (Airflow UID 50000)

Còn nợ trước go-live (mục 6, 11 của tài liệu kiến trúc):
- [ ] TLS cho Airflow API server + Power BI gateway
- [ ] Secrets qua Airflow Secrets Backend (thay env plaintext)
- [ ] RBAC chi tiết Airflow, audit logging (FAB)
- [ ] Image pin theo digest (bổ sung sau khi registry production được chọn)
- [ ] OS patching định kỳ VM + test restore backup tự động
- [ ] Airflow UI đổi user controller, disable default admin account

---

# Declarative Data Platform (Task 1–14)

Checklist này đè lên Phase 1: platform (FastAPI control plane + Next.js UI, Task 1–14)
chạy TRÊN CÙNG stack Phase 1, dùng lại role/network/backup ở trên, và thêm bề mặt
riêng (bundle upload, Airflow REST proxy, compiled DAG). Danh sách dưới đây được viết
lại từ `.superpowers/sdd/2026-08-13-declarative-data-platform/task-14-addendum.md`
(14 mục A–N, thu thập trong lúc build task 1–13/15–18) — **không đánh dấu "đã làm" cho
mục nào addendum liệt là còn mở**; một danh sách rủi ro trung thực có giá trị hơn một
danh sách trông sạch.

Đã làm:
- [x] Control plane (FastAPI) KHÔNG chạy dlt/dbt — mọi thực thi thật đi qua Airflow
      REST v2 (JWT), control plane chỉ compile text và gọi API
- [x] Secrets KHÔNG vào bundle: connection reference theo TÊN
      (`PLATFORM_CONNECTION_NAMES`); giá trị thật (`PLATFORM_CONN_<TÊN>` = SQLAlchemy
      URL) chỉ tồn tại ở env `airflow-worker`, control plane chỉ biết tên hợp lệ
- [x] Export = bundle source (không compiled, không secret) — roundtrip import cho
      NO-CHANGE, đã kiểm chứng qua seed bundle (Task 13)
- [x] Platform API bảo vệ bằng `PLATFORM_API_TOKEN` (header `X-API-Token`, so sánh bằng
      `hmac.compare_digest` — không `==`, tránh timing attack); apply là bề mặt có hậu
      quả thật nếu API mở
- [x] Apply = `plan_id` đã duyệt (không nhận zip trực tiếp ở `/api/apply`, tránh TOCTOU)
      + file lock (`fcntl.flock`, apply/rollback không giẫm nhau) + version bất biến
      (`workspace/versions/<apply_id>/`) + rollback không qua git (`activate_version()`
      atomic symlink swap qua `os.replace`)
- [x] Zip-slip / path traversal backstop khi giải nén bundle (`store.create_version`:
      mọi entry resolve rồi kiểm `is_relative_to(bundle_root)`, không chỉ heuristic
      `startswith(".")`)
- [x] Tên tự do dùng làm Python identifier/module path khi sinh DAG (`dag_id`,
      `pipeline`, từng entry `dlt_sources`) chặn qua `require_valid_name` TRƯỚC khi nhúng
      vào code sinh ra — chống code injection qua tên
- [x] Roles theo tầng (kế thừa Phase 1): `dlt_user` (raw), `dbt_user`
      (staging/dwh/mart), `bi_user` (mart read-only)
- [x] Container non-root: `platform-api` (uid 10001, root-then-drop qua `gosu` sau khi
      chown bind-mount workspace), `platform-web` (uid 1001 `nextjs`), `airflow-worker`
      (uid 50000, kế thừa Phase 1)
- [x] **(Task 14 §A)** Hai chỗ lộ thông tin nội bộ ra client đã sửa cùng 1 quy ước: log
      chi tiết server-side, trả message chung cho client. Trước đây: proxy Next.js
      (`frontend/src/app/api/[...path]/route.ts`) trả nguyên `PLATFORM_API_URL` đã
      resolve (vd `http://platform-api:8000/api/health`) trong body lỗi 502; và
      `_map_airflow_error` (`backend/platform/app/api.py`) trả nguyên repr của
      `requests.exceptions.RequestException` (có thể chứa host/URL nội bộ) vào
      `detail`. Cả hai chỉ thật sự nguy hiểm khi UI/API vượt ra khỏi mạng tin cậy — đã
      sửa trước khi điều đó xảy ra.
- [x] **(Task 14 §C)** Mọi mở rộng biến shell trong `BashOperator` (`$TARGET_DIR`,
      `$AIRFLOW_CTX_DAG_ID`, `$AIRFLOW_CTX_DAG_RUN_ID`) được quote trong cả hai nơi sinh
      DAG (`backend/airflow/dags/daily_elt.py`,
      `backend/platform/app/compiler/dag_compiler.py`). Trước đây an toàn *may mắn* nhờ
      charset hiện tại của Airflow run_id (`:`, `+` không phải IFS/glob), không phải do
      thiết kế — một `run_id` tuỳ biến có khoảng trắng/glob sẽ vỡ.
- [x] **(Task 14 §G — rủi ro production thật, xem bằng chứng ở
      `task-14-report.md`)** dlt incremental state (cursor high-water-mark, ở
      `/home/airflow/.dlt/pipelines/*/state.json`) giờ persist qua named volume
      `dlt_state` mount tại `/home/airflow/.dlt` trên `airflow-worker`
      (`docker-compose.yml`). Trước đây thư mục này KHÔNG mount gì — sống trong
      writable layer container, bị xoá mỗi lần `docker compose up --build`/recreate,
      khiến lần chạy kế tiếp dlt coi là "first run" và re-ingest lại từ đầu. Ở quy mô
      300–700GB, đây là khác biệt giữa "deploy" và "full reload không chủ đích". Đã
      verify thực nghiệm: cursor (`last_value` incremental) sống sót qua 2 lần
      `docker compose up -d --force-recreate airflow-worker` liên tiếp.
- [x] **(Task 14 §H)** `backend/platform/docker-entrypoint.sh` không còn nuốt lỗi chown
      im lặng. Trước đây `chown -R … 2>/dev/null || true` nuốt MỌI lỗi (mount
      read-only, NFS root-squash, quota...) rồi vẫn exec uvicorn — triệu chứng đầu tiên
      là 1 write fail bí ẩn sâu trong `/api/apply`, không gì trong log nối nó về
      container start. Giờ chown thất bại thì entrypoint `exit 1` kèm thông báo rõ
      ràng, thay vì "khởi động thành công" rồi hỏng âm thầm lúc có request.
- [x] Repo hygiene: `backend/dbt/target/*.json` (build artifact dbt, đổi mỗi lần chạy
      dbt local) đã bỏ tracking (`git rm -r --cached`) — `.gitignore` đã có pattern
      đúng (`backend/dbt/target/` và `target/`) nhưng không có tác dụng với file ĐÃ
      tracked từ trước khi restructure.
- [x] **(dlt Secrets Hygiene & Password Rotation)**: File `backend/dlt/.dlt/secrets.toml`
      từng bị commit nhầm lên git history chứa mật khẩu `dlt123`. Đã tiến hành gỡ bỏ
      tracking (`git rm --cached`), sinh mật khẩu ngẫu nhiên mới và rotate trực tiếp qua
      `ALTER ROLE dlt_user` trong PostgreSQL. Lịch sử git cũ được chấp nhận mà không
      rewrite history; mật khẩu hiện tại trong `.env` và `secrets.toml` trên đĩa đã hoàn
      toàn mới và an toàn.
- [x] **(Postgres Catalog Security)**:
      * Role `platform_user` thừa hưởng `dlt_user` và `dbt_user`, được cấu hình `ALTER DEFAULT PRIVILEGES` để tự động grant SELECT cho `dbt_user` (trên schema raw) và `bi_user` (trên schema mart).
      * Ngăn chặn SQL injection qua định danh: validate regex `^[a-z_][a-z0-9_]{0,62}$` và dùng `psycopg2.sql.Identifier` cho toàn bộ schema/table/column.
      * Ngăn chặn SQL injection qua giá trị: dùng `psycopg2.sql.Placeholder` parameterized queries cho DML insert.
      * Chống xóa nhầm hệ thống: `PROTECTED_SCHEMAS` (`raw`, `raw_staging`, `staging`, `intermediate`, `dwh`, `mart`) và `FORBIDDEN_SCHEMAS` (`pg_catalog`, `information_schema`, `pg_toast`, prefix `pg_`) bị chặn xóa hoàn toàn tại tầng Python logic và API.
      * Chống query stacking khi tạo View: câu lệnh SQL bắt buộc bắt đầu bằng `SELECT` hoặc `WITH` và không được chứa dấu `;` bên trong.
      * Giới hạn thời gian truy vấn: kết nối catalog gán `statement_timeout = 10000ms` (10s) chống treo kết nối database.

Còn nợ / rủi ro chấp nhận có chủ đích — đọc kỹ trước khi coi platform sẵn sàng
production:
- [ ] **(Task 14 §D — không "sửa" được ở task này, là bản chất tính năng)**
      `dag.notify_command` trong bundle được nhúng NGUYÊN VĂN vào `BashOperator`. Bất kỳ
      ai upload + apply được 1 bundle sẽ chạy được shell tuỳ ý dưới quyền user worker
      (uid 50000). `PLATFORM_API_TOKEN` hiện là rào chắn DUY NHẤT đứng trước khả năng
      này — không có allowlist lệnh hay sandbox nào khác. Chỉ chấp nhận triển khai khi
      MỌI bundle apply được đều đến từ người vận hành đã qua review/tin cậy. Allowlist
      lệnh hoặc notify config có cấu trúc (thay vì shell tự do) là việc của Phase 2.
- [ ] TLS cho `platform-api`/`platform-web` — hiện là HTTP thuần, chỉ chấp nhận được vì
      bind trong VM/mạng nội bộ chưa public (kiến trúc §11 yêu cầu TLS trước go-live,
      cùng yêu cầu với Airflow API server ở Phase 1 phía trên)
- [ ] RBAC người dùng Web UI (admin/engineer/viewer) — Phase 2; hiện
      `PLATFORM_API_TOKEN` là all-or-nothing, không phân quyền theo route
- [ ] **(Task 14 §B)** Unbounded disk growth trên worker:
      `/tmp/dbt-target/$AIRFLOW_CTX_DAG_ID/$AIRFLOW_CTX_DAG_RUN_ID` tạo mới mỗi run,
      không gì xoá — đánh đổi có chủ đích khi path theo run-id thay path cố định để hết
      race giữa 2 `dbt build`/`test` chạy đồng thời (Task 6). Không urgent per-run (mỗi
      thư mục nhỏ) nhưng cộng dồn vô hạn trên worker sống lâu. Chưa fix ở task này —
      xem mục vận hành trong runbook.
- [x] **(Task 14 §I — Đã giải quyết bằng `platform-connections.env`)** Đã xóa bỏ khai báo
      thủ công từng biến `PLATFORM_CONN_<TÊN>` trong file Docker Compose. Worker giờ tự
      động nạp file `platform-connections.env` qua `env_file` (`required: false`), giúp loại
      bỏ hoàn toàn nguy cơ cấu hình bị trôi (drift) giữa validator và worker.
- [ ] **(Task 14 §J)** Bundle schema chưa biểu diễn được dbt test dạng standalone SQL
      (`ModelSpec.tests` chỉ hỗ trợ test cấp cột) — seed bundle tái tạo được 11/12 test
      của pipeline gốc (thiếu `tests/assert_positive_amount.sql`). Đây là giới hạn
      compiler/schema, không phải lỗi migration, nhưng nghĩa là platform CHƯA đạt full
      fidelity với dự án dbt hiện có — cần biết trước khi coi bundle là "nguồn sự thật"
      thay repo gốc.
- [ ] **(Task 14 §L)** `frontend/src/components/ui/Modal.tsx` (dùng chung, gồm cả
      `ConfirmDangerDialog` gate pause/trigger DAG) chưa có focus trap — `Esc` vẫn hoạt
      động qua global keydown listener nhưng `Tab` không bị nhốt trong dialog. Nợ
      accessibility trên component dùng chung, không phải lỗ hổng bảo mật, không thuộc
      riêng 1 trang nào để sửa lẻ ở task này.
- [ ] Apply chưa có bước xoá tài nguyên (`declarative_sync`): `plan_diff` phát hiện
      ORPHAN (có trong workspace, không còn trong bundle mới) nhưng apply engine chưa
      có hành động xoá tương ứng — orphan chỉ đơn giản ngừng được compile vào `build/`
      mới, resource cũ (vd file bundle cũ) không bị dọn khỏi `versions/` cho tới khi GC
      theo `keep` window loại bỏ cả version đó.
- [ ] `.git` ~305MB, cảnh báo unreachable loose objects (di sản 15k file
      `frontend/node_modules` từng bị commit rồi untrack) — cần `git gc --prune=now`
      MỘT LẦN khi không có agent nào đang làm việc trên cây; KHÔNG chạy trong task này
      (quyết định của con người, xem runbook)
- [ ] Branch protection GitHub: CI job `frontend-lint-build` gate đúng (error-severity
      rules, không `continue-on-error`) nhưng liệu 1 check đỏ có THỰC SỰ chặn merge phụ
      thuộc cấu hình required-status-check trên GitHub, không thấy được từ trong repo —
      cần con người xác nhận
- [ ] `frontend/Dockerfile`: user `nextjs` không join group `nodejs`
      (`adduser --system` thiếu `-G`) — group vô nghĩa (vestigial). Vô hại hôm nay vì mọi
      file đã `--chown=nextjs:nodejs` trực tiếp lúc `COPY`; ghi nhận, không sửa (rebuild
      image chỉ để đổi 1 flag không mang lại lợi ích bảo mật nào ở đây).
