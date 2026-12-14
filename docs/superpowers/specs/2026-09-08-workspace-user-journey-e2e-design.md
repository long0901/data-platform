# Workspace User-Journey E2E Design

## Mục tiêu

Đưa Workspace tới mức có thể kiểm chứng bằng browser như một người dùng thật: duyệt bundle, mở và sửa file, tạo Plan, Apply, xem History, Rollback, và kiểm tra các trạng thái lỗi an toàn. Tất cả thao tác mutation phải chạy trong workspace cô lập, không được thay đổi active workspace của môi trường đang chạy.

## Phạm vi

- Sửa taxonomy hiển thị: `data/` là **Data files**, độc lập với `seeds/` và `CONFIG & OTHERS`.
- Thêm browser E2E cho hành trình Workspace, bao phủ navigation, editor, Plan/Apply/History/Rollback và các guard.
- Thiết lập runtime E2E cô lập với `PLATFORM_WORKSPACE_DIR` tạm, API token riêng và port riêng.
- Giữ nguyên contract bundle: dbt seed chỉ là `kind: dbt_seed` hoặc file trong `seeds/`; CSV trong `data/` là asset nạp bằng filesystem ingestion.

Không nằm trong phạm vi:

- Đổi `data/sales_targets.csv` thành dbt seed.
- Thay đổi active bundle hiện tại hoặc data warehouse production.
- Thêm workflow engine, state manager hay phân quyền mới.
- E2E chạy DAG dlt/dbt thật; Workspace chỉ xác nhận control-plane Plan/Apply/Rollback và UI contract. Pipeline execution vẫn thuộc suite backend/integration riêng.

## Bằng chứng về taxonomy hiện tại

`data/sales_targets.csv` được `ingestion/filesystem_sales_targets.yaml` dùng làm file đầu vào cho DLT và nạp vào `raw.sales_targets`. Nó không có `dbt_seed` metadata và không được dbt compiler xử lý như seed. Ngược lại, schema/validator chỉ nhận dbt seed từ resource `kind: dbt_seed` hoặc CSV trong `seeds/`.

Do đó cấu trúc chuẩn là:

```text
data/                         # asset input cho filesystem ingestion / demo
  sales_targets.csv
seeds/                        # dbt seed declarative
  countries.yaml
  countries.csv               # nếu seed dùng csv_file
```

UI phải phản ánh ý nghĩa này: `Data files` không phải `Seeds`, và không được gộp với config.

## Thiết kế UI và API

### Workspace tree

Backend trả file `data/**` với `kind: data_file` và thêm `data_files` vào `stats`. `WorkspaceFileKind` phía frontend mở rộng bằng `data_file`.

Sidebar có nhóm `DATA FILES` sau `SEEDS`. `CONFIG & OTHERS` chỉ còn các file không thuộc một domain bundle đã biết, như `system.yaml`, `README.md`. Search phải vẫn trả file đúng nhóm; icon cho `data_file` dùng spreadsheet icon khi CSV và file text icon khi định dạng khác.

Không đổi đường dẫn file, nội dung hoặc compiler behavior.

### Runtime E2E isolation

Một Docker Compose override dành riêng cho E2E tạo `platform-api-e2e` và `platform-web-e2e`:

- bind ports localhost riêng, không đụng 8010/3010;
- API dùng `PLATFORM_WORKSPACE_DIR` trong named/temporary volume E2E;
- API token E2E độc lập;
- không mount `./workspace`, không gọi demo seeder, không trigger Airflow;
- lifecycle test tự dựng services, chờ health, chạy browser, rồi dừng và xóa volume E2E.

Bundle fixture E2E gồm tối thiểu: `system.yaml`, một `data/example.csv`, một `seeds/regions.yaml` + `seeds/regions.csv`, một source, một model và một dag. Nó hợp lệ với validator nhưng không cần kết nối runtime bên ngoài để Plan/Apply/Rollback.

### Browser journey

Playwright chạy Chromium với viewport desktop, di chuột, click và gõ có delay. Mỗi mutation chỉ dùng API/UI của isolated stack.

Các case bắt buộc:

1. Upload fixture ZIP, Generate Plan và kiểm tra semantic diff + runtime-file card.
2. Apply plan, kiểm tra file tree, counters (`Seeds=2` file entries, `Data files=1`) và History entry.
3. Mở YAML và CSV; kiểm tra URL `tab`/`file`, editor load và copy action.
4. Sửa YAML; chuyển tab/file; kiểm tra draft guard `Keep editing` và `Discard changes`.
5. Save & Plan; Apply thay đổi; kiểm tra editor trở lại clean và history tăng thêm entry.
6. Mở History, tìm apply ID, Rollback apply gần nhất và xác nhận active version quay về version trước đó.
7. Kiểm tra lỗi input an toàn: non-ZIP upload bị từ chối; Apply button disabled khi không có plan hợp lệ.

Mỗi case có assertion URL, accessibility text/state và screenshot. Không dùng screenshot làm assertion duy nhất.

## Error handling

- Harness luôn cleanup E2E containers/volume qua `trap`, kể cả browser assertion fail.
- Nếu healthcheck không lên trong timeout, in compose logs và fail; không fallback sang service production.
- Test không bấm rollback/apply vào `localhost:3010`; trước khi browser start, harness assert target URL có E2E port và API health response báo workspace E2E marker.
- Browser trace/screenshot chỉ lưu vào `artifacts/e2e/workspace/<timestamp>/`, được gitignore.

## Kiểm thử

### Unit/API

- `workspace_tree` phân loại `data/**` thành `data_file`, đếm `data_files`, còn CSV ngoài `seeds/` không phải `dbt_seed`.
- UI grouping tách `data_file` khỏi `seeds` và `other`.
- Navigation helper và existing dirty-draft unit tests tiếp tục pass.

### Browser E2E

- Một script `npm run test:e2e:workspace` điều phối Compose E2E và Playwright.
- Script chờ health, chạy hành trình đầy đủ, lưu screenshot/trace, cleanup stack.
- CI/local run không yêu cầu Airflow, dbt hay external database credentials.

## Tiêu chí hoàn thành

- `data/sales_targets.csv` hiển thị trong `DATA FILES`, không hiện trong `SEEDS` hay `CONFIG & OTHERS`.
- Browser E2E hoàn thành toàn bộ flow Plan → Apply → edit/save → Apply → History → Rollback trên stack cô lập.
- Active workspace hiện hữu không đổi trước/sau test; artifact chứng minh bằng API marker và active apply ID của production stack không bị test sử dụng.
- Backend targeted tests, frontend typecheck/lint/unit/build và browser E2E pass.
