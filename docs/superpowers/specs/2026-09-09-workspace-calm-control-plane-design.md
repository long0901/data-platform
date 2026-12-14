# Workspace Calm Control Plane Design

## Mục tiêu

Biến trang Workspace thành một control plane yên tĩnh, rõ trạng thái và an toàn khi thay đổi bundle declarative. Người dùng phải nhận ra ngay mình đang ở đâu, đang chỉnh gì và bước tiếp theo có an toàn để thực hiện hay không.

Trang không trở thành dashboard analytics, wizard nhiều bước hay IDE mới. Scope chỉ gồm navigator bundle, overview/plan/apply và history; editor giữ vai trò hiện tại.

## Người dùng và công việc chính

Đối tượng là data engineer hoặc platform operator quản lý một declarative bundle. Ba công việc chính:

1. Duyệt hoặc chỉnh một file trong bundle.
2. Upload bundle, xem chính xác thay đổi và apply có xác nhận.
3. Kiểm tra lịch sử hoặc rollback một version đã apply.

## Nguyên tắc giao diện

- Một vùng chỉ có một hành động chính tại một thời điểm.
- Nhãn mô tả việc người dùng làm, không lộ chi tiết implementation. Ví dụ `Review changes`, không phải `Zipper Diff`.
- Đường đi apply luôn tuần tự: chọn ZIP -> review -> apply -> audit record.
- Số liệu chỉ xuất hiện khi hỗ trợ quyết định. Không dùng dashboard card cho dữ liệu không thể hành động.
- Giữ ngôn ngữ English technical UI nhất quán; demo banner được xử lý như environment context, không trộn copy tiếng Việt.
- Không thêm animation trang trí; chỉ dùng loading/focus/confirmation feedback cần thiết.

## Information architecture

```text
Workspace Studio                         Active version · Export
├── Bundle navigator
│   ├── Overview
│   ├── Non-empty file groups
│   │   ├── Pipelines
│   │   ├── Ingestion
│   │   ├── Transformation
│   │   ├── Seeds
│   │   ├── Data files
│   │   ├── Vectors / Dashboards (when present)
│   │   └── Other resources (when present)
│   └── Search
└── Work surface
    ├── Overview: upload, plan review, apply
    ├── File: editor, discard, save and plan
    └── History: audit log and rollback
```

Sidebar chỉ render group có dữ liệu. `Seeds` và `Data files` là hai group riêng: seed là bảng lookup dbt, data file là runtime input; không có nhóm `Config` cho CSV runtime.

## Header và navigation

Tiêu đề cố định là `Workspace Studio`. Khi mở file, tên file chỉ nằm ở breadcrumb và editor header. Header chứa active apply version và Export; demo state chỉ là compact environment badge cạnh title, không phải banner chiếm toàn chiều ngang.

Hai tabs còn lại:

- `Overview & plan` khi không chọn file, `Editor: <filename>` khi chọn file.
- `History & rollback`.

URL vẫn là source of truth cho tab và selected file. Sidebar search lọc file nhưng không thay đổi cấu trúc nhóm gốc khi query rỗng.

## Overview: progressive plan and apply flow

Overview gồm tối đa ba block theo thứ tự:

1. **Bundle summary**: một dòng compact, ví dụ `3 sources · 12 models · 2 seeds · 1 data file · 4 DAGs`; chỉ hiển thị loại có count lớn hơn 0. Đây thay thế sáu stat cards.
2. **Upload bundle**: dropzone ZIP, tên/size file đã chọn và một CTA duy nhất `Review changes`. Khi chưa có file, CTA disabled nhưng mô tả rõ cần chọn ZIP.
3. **Plan review**: chỉ render sau khi plan thành công. Hiển thị summary action counts, warnings/errors, resource changes và runtime file changes trong một bảng/list thống nhất. CTA nổi bật là `Apply <n> changes`; plan ID hiển thị thành metadata có Copy, không nằm trong CTA.

Error giữ người dùng ở đúng step và giải thích cách khôi phục. Warning không chặn apply trừ khi backend trả lỗi validation. Khi apply thành công, refresh tree/history, thông báo version mới và đóng trạng thái plan cũ.

## File editor

Editor header hiển thị path, type, size, trạng thái `Unsaved` khi có thay đổi, và các action theo mức độ:

- `Copy` là secondary.
- `Discard changes` là tertiary và chỉ enabled khi dirty.
- `Review & apply changes` là primary và chỉ enabled khi dirty.

Chiều cao editor phụ thuộc viewport (`min-height` có giới hạn dưới), không dùng `600px` cố định. Chuyển tab/file khi dirty luôn dùng confirm dialog hiện có.

## History và rollback

History giữ bảng audit hiện có, nhưng heading/copy dùng vocabulary nhất quán. Active version có badge rõ; rollback luôn là destructive secondary action, bắt buộc confirm và chỉ khả dụng khi backend cho phép. Search chỉ lọc history client-side từ dữ liệu đã tải, không ngụ ý search toàn hệ thống.

## Accessibility và responsive

- Upload surface là native label/button có thể focus và mở file picker bằng keyboard; drag-and-drop chỉ là enhancement.
- Icon-only actions có `aria-label`; tooltip không là nguồn thông tin duy nhất.
- Tất cả state color có text/icon đi kèm; focus ring rõ; reduced motion tôn trọng setting hệ thống.
- Desktop dùng tree panel cố định. Ở viewport hẹp, navigator chuyển thành drawer, work surface chiếm toàn bộ chiều rộng và action bar wrap theo thứ tự primary cuối cùng.

## Thành phần và boundaries

`frontend/src/app/workspace/page.tsx` không tiếp tục tự render toàn bộ sidebar/overview/review. Tách theo trách nhiệm:

- `WorkspaceNavigator`: search, non-empty groups, selected state và refresh.
- `WorkspaceOverview`: summary, upload selection và action chuyển sang plan.
- `WorkspacePlanReview`: warnings/errors, unified change list, action apply.
- `WorkspaceEditorHeader`: metadata/editor actions; Monaco vẫn được giữ tại page hoặc một editor panel nhỏ nếu cần.
- Pure model helper định nghĩa nav group metadata để tránh tám block JSX lặp lại.

Không đổi backend API contract trừ khi một thông tin UI nêu trên chưa có trong `workspace/tree` hoặc `plan` response; trường hợp đó phải thêm tối thiểu và có contract test.

## Acceptance criteria

1. Overview không còn six-card dashboard; có compact summary chỉ gồm resource type không rỗng.
2. User không thấy action Apply trước khi một plan hợp lệ tồn tại.
3. Plan review dùng `Review changes`, cho thấy resource và runtime file changes, warning/error, và CTA `Apply <n> changes`.
4. Sidebar không hiển thị empty groups; `Seeds` và `Data files` vẫn riêng biệt.
5. Tên Workspace không mất khi mở file; editor không dùng height cố định 600px.
6. Upload và icon-only action dùng semantic accessible controls; layout usable ở mobile/tablet.
7. URL navigation, dirty draft guard, plan/apply/rollback flow và browser E2E hiện có tiếp tục pass; test bổ sung cover empty-group suppression và progressive CTA.
