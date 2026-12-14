# Database Access Governance: 360° Identity Profile & Dynamic RLS Hub Design

**Date**: 2026-09-10  
**Status**: Draft for User Review  
**Domain**: PostgreSQL 18 Security, RBAC, Row-Level Security (RLS), Data Platform Web UI  

---

## 1. Executive Summary & Problem Statement

Trang quản trị bảo mật Database Access hiện tại (`/postgres/access`) gặp phải 3 điểm nghẽn lớn về trải nghiệm và tính thực tế trong vận hành:
1. **Trải nghiệm phân mảnh (Fragmented 3-Tab)**: Việc chia 3 tab (`Users & Roles`, `Permissions Matrix`, `RLS Entity Access`) khiến Admin mất 3-4 lần chuyển tab chỉ để kiểm tra hoặc cấp quyền cho một nhân sự mới.
2. **Tab Matrix chỉ mang tính trưng bày (Read-only Showcase)**: Hiển thị ma trận schema $\times$ role nhưng hoàn toàn không thể tương tác (không thể click để Grant/Revoke quyền trực tiếp).
3. **Tab RLS cứng nhắc & thiếu liên kết với dữ liệu thực**:
   - Chỉ cho phép cấp từng entity một cách thủ công.
   - Bỏ sót các trường nghiệp vụ có sẵn trong database (`valid_to`, `notes`).
   - Không cho biết chính sách RLS đang bảo vệ những bảng cụ thể nào trong 5 bảng `mart`.
   - Không hỗ trợ tạo nhanh Pháp nhân / Chi nhánh mới ngay khi cấp quyền (gây lỗi khi ERP chưa đồng bộ danh mục).

---

## 2. Thiết kế Kiến trúc Mới (Identity-Centric Architecture)

Thay vì dồn tất cả vào 1 trang 3 tab chật chội, hệ thống được tái cấu trúc thành mô hình chuẩn **Master - Detail**:

```
                               ┌──────────────────────────────────────────────┐
                               │  /postgres/access (Trang Chủ Danh Sách User) │
                               │  - Bảng User tinh gọn, lọc tìm kiếm          │
                               │  - Tag tóm tắt Layer (dwh, mart)             │
                               │  - Tag tóm tắt RLS Scope (2 Entities / All)  │
                               │  - [Tạo Người Dùng Mới] (Unified Flow)       │
                               │  - [Soi Ma trận Toàn hệ thống] (Audit Modal) │
                               └──────────────────────┬───────────────────────┘
                                                      │ Click vào User
                                                      ▼
                               ┌──────────────────────────────────────────────┐
                               │  /postgres/access/[username] (Trang Chi Tiết)│
                               │                                              │
                               │  [CARD 1] Header & Account Status            │
                               │  - Login status, valid_until, active session │
                               │                                              │
                               │  [CARD 2] Layer Permissions Matrix (User)    │
                               │  - Toggle trực tiếp quyền: USAGE, SELECT...  │
                               │                                              │
                               │  [CARD 3] Row-Level Security Entitlements    │
                               │  - Danh sách Pháp nhân kèm valid_to & notes  │
                               │  - Multi-Entity Select & Tạo mới tại chỗ     │
                               │  - Danh sách 5 bảng mart đang được bảo vệ    │
                               │                                              │
                               │  [CARD 4] Query Simulator                    │
                               │  - Mô phỏng truy vấn thực tế dưới quyền user │
                               └──────────────────────────────────────────────┘
```

---

## 3. Chi tiết Kỹ thuật & Luồng Dữ liệu

### 3.1. Database & Phân quyền Native PostgreSQL (Giữ nguyên 100% Core Tables)
Hệ thống tiếp tục khai thác các bảng native hiện có trong database `dwh`:
1. `dwh.dim_users`: Danh mục định danh người dùng.
2. `dwh.dim_entity`: Danh mục Pháp nhân / Chi nhánh (`entity_code`, `entity_name`, `is_active`).
3. `dwh.dim_user_entity_access`: Quan hệ phân quyền RLS (`user_id`, `entity_code`, `access_role`, `valid_to`, `notes`).
4. 5 bảng `mart` được bảo vệ tự động bằng policy `p_entity_isolation`:
   - `mart.mart_sales_target_attainment`
   - `mart.mart_product_performance`
   - `mart.mart_customer_retention`
   - `mart.mart_regional_sales`
   - `mart.mart_executive_daily_kpis`

### 3.2. Cơ chế Dynamic RLS & Tạo mới Tại chỗ (Creatable / JIT Provisioning)
Khi Admin gán một pháp nhân chưa tồn tại trong `dwh.dim_entity` (ví dụ chi nhánh mới mở):
```sql
-- Bước 1: Upsert an toàn vào dim_entity
INSERT INTO dwh.dim_entity (entity_code, entity_name, source_system)
VALUES (%s, %s, 'manual_admin')
ON CONFLICT (entity_code) DO NOTHING;

-- Bước 2: Gán quyền RLS vào dim_user_entity_access
INSERT INTO dwh.dim_user_entity_access (user_id, entity_code, access_role, valid_to, notes)
VALUES (%s, %s, %s, %s, %s)
ON CONFLICT (user_id, entity_code) 
DO UPDATE SET access_role = EXCLUDED.access_role, valid_to = EXCLUDED.valid_to, notes = EXCLUDED.notes;
```

### 3.3. Các API Endpoints mới / nâng cấp
1. `GET /api/access/users/{username}/profile`:
   Trả về dữ liệu tổng hợp cho trang detail:
   ```json
   {
     "role": { "name": "mai_anh", "can_login": true, "is_system": false, "valid_until": null },
     "layer_permissions": {
       "raw": { "has_usage": false, "can_select": false },
       "staging": { "has_usage": false, "can_select": false },
       "dwh": { "has_usage": true, "can_select": true },
       "mart": { "has_usage": true, "can_select": true }
     },
     "rls_mappings": [
       { "entity_code": "CORP_HQ", "entity_name": "Trụ sở chính", "access_role": "manager", "valid_to": null, "notes": "SEC-102" }
     ],
     "protected_tables": [
       { "schema": "mart", "table": "mart_sales_target_attainment", "policy": "p_entity_isolation" },
       ...
     ],
     "active_sessions": []
   }
   ```
2. `PUT /api/access/users/{username}/layer-privilege`:
   Cập nhật nhanh quyền layer của user bằng câu lệnh native `GRANT / REVOKE ... ON SCHEMA ... TO ...`.
3. `POST /api/access/users/provision-full`:
   Tạo tài khoản + cấp quyền schema + gán RLS trong 1 transaction duy nhất.

---

## 4. Frontend Component Breakdown

1. `src/app/postgres/access/page.tsx`:
   - Bảng danh sách Users trung tâm với các cột: Tên, Loại, Trạng thái, Quyền Layer tóm tắt, RLS Scope tóm tắt, Phiên hoạt động, Nút "Quản lý".
   - Nút `[Tạo Người Dùng Mới]` mở `CreateUserUnifiedModal`.
   - Nút `[Kiểm toán Ma trận Toàn Hệ thống]` mở `SystemMatrixAuditModal`.
2. `src/app/postgres/access/[username]/page.tsx`:
   - Trang chi tiết 360° hồ sơ user.
   - Breadcrumb quay lại `/postgres/access`.
   - Section 1: Thẻ thông tin tài khoản & ngắt phiên kết nối nếu có rò rỉ.
   - Section 2: Ma trận quyền Layer (với toggle bật/tắt trực tiếp `GRANT`/`REVOKE`).
   - Section 3: Bảng RLS Scopes (Multi-Entity Select, ô nhập tạo mới entity nếu chưa có, bảng hiển thị 5 tables mart được bảo vệ).
   - Section 4: Mô phỏng truy vấn (Test Query Simulator) cho phép xem 3 dòng kết quả sau lọc RLS.

---

## 5. Kế hoạch Kiểm thử & Bằng chứng Trực quan (MANDATORY GATE)

1. **Pytest Backend**:
   - Kiểm tra API profile `/api/access/users/{username}/profile`.
   - Kiểm tra API toggle layer privilege.
   - Kiểm tra API tạo user trọn gói `provision-full` với JIT entity creation.
2. **Playwright E2E UI Verification**:
   - Chạy kịch bản người dùng thật trên browser:
     * Xem bảng Users ở trang chủ `/postgres/access`.
     * Click vào user $\to$ Điều hướng tới `/postgres/access/[username]`.
     * Toggle quyền layer và xác nhận lưu thành công.
     * Cấp thêm pháp nhân mới (bao gồm cả pháp nhân tự gõ chưa có sẵn) và xác nhận bảng RLS cập nhật.
     * Mở modal kiểm toán ma trận toàn hệ thống.
   - Chụp ảnh màn hình làm bằng chứng trực quan lưu vào thư mục artifacts.
