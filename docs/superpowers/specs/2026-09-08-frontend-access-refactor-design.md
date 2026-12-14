# Frontend Access Refactor — Production Design

## 1. Mục tiêu và phạm vi

Refactor `/postgres/access` thành một control surface đáng tin cậy cho việc quản trị database access. Người vận hành phải trả lời được ba câu hỏi ngay trên page:

1. Hệ thống đang ở trạng thái an toàn hay có finding cần xử lý?
2. Identity/role nào đang tồn tại và credential/session nào cần chú ý?
3. Role đó có quyền ở layer nào và phạm vi entity/RLS ra sao?

Phạm vi gồm route page, ba tab Identities/Privileges/Entity scope, các dialog tạo user/grant/revoke, access API client/query ownership, loading/error/empty state, responsive và accessibility. Không mở rộng sang các page khác hoặc thay đổi mô hình phân quyền backend ngoài contract tối thiểu cần thiết để UI không hiển thị thông tin suy đoán.

## 2. Định hướng trải nghiệm

Tên gọi và cấu trúc giữ đúng mental model control-plane hiện tại, nhưng thứ tự ưu tiên thay đổi:

```text
Database Access
Access posture: Healthy | 0 critical | 1 expiring credential | 2 live sessions

[ Identities ] [ Layer privileges ] [ Entity scope ]
```

Header có một posture strip ngắn, cập nhật theo dữ liệu server và hiển thị `Last checked`. Nếu có critical finding, finding được ưu tiên hơn các count trang trí; nếu không có dữ liệu hoặc API lỗi thì không được gọi trạng thái là Healthy.

Ba tab có URL state ổn định (`?tab=identities|privileges|entity-scope`) để refresh, deep-link và back/forward giữ đúng context. Chỉ fetch dữ liệu của tab đang mở, ngoại trừ overview/posture dùng chung.

Visual direction là “Access Ledger”: nền trung tính, card/border tiết chế, typography phân cấp rõ, monospace chỉ dùng cho username/role/schema/entity code. Màu đỏ/cam chỉ dành cho risk/action; màu xanh không được dùng để che giấu trạng thái chưa load hoặc lỗi.

## 3. Data contract và source of truth

### 3.1 Overview contract

Frontend dùng một endpoint overview có dữ liệu do backend tính, không lặp lại allowlist role/layer trong React:

```ts
type AccessFindingSeverity = "critical" | "warning" | "info";

interface AccessPolicyFinding {
  id: string;
  severity: AccessFindingSeverity;
  principal: string;
  scope?: { schema?: string; entity_code?: string };
  title: string;
  detail: string;
  rule_id: string;
}

interface AccessOverview {
  generated_at: string;
  counts: {
    roles: number;
    active_roles: number;
    custom_roles: number;
    system_roles: number;
    live_sessions: number;
    expiring_credentials: number;
    critical_findings: number;
    warning_findings: number;
  };
  findings: AccessPolicyFinding[];
}
```

`generated_at` là timestamp server và được format bằng một utility thống nhất. Backend là source of truth cho policy finding, role system/protected, layer privilege và effective RLS scope. Frontend chỉ format, filter theo UI và submit intent.

### 3.2 Mutation contract

Các mutation phải trả về resource đã cập nhật hoặc trạng thái thành công có thể invalidate chính xác. Error response cần có `code`, `message` an toàn để hiển thị và `request_id` để support/debug. UI không được tự suy đoán thành công dựa vào HTTP 200 nếu payload không hợp lệ.

Tạo user phải dùng password sinh bằng CSPRNG ở server hoặc cơ chế credential reset one-time. Nếu API vẫn trả password một lần cho admin, response phải đánh dấu rõ `one_time: true`, không lưu vào query/cache/log và dialog phải có copy + warning + xác nhận đã lưu secret.

## 4. Kiến trúc frontend

Đưa ownership về feature boundary:

```text
frontend/src/features/access/
  api/
    accessApi.ts
    accessKeys.ts
  model/
    accessTypes.ts
    accessFormatters.ts
  components/
    AccessPosture.tsx
    AccessTabs.tsx
    IdentitiesPanel.tsx
    PrivilegesPanel.tsx
    EntityScopePanel.tsx
    CreateUserDialog.tsx
    GrantEntityDialog.tsx
    RevokeAccessDialog.tsx
  hooks/
    useAccessOverview.ts
    useAccessIdentities.ts
    useAccessPrivileges.ts
    useAccessEntityScope.ts
```

`app/postgres/access/page.tsx` chỉ chịu trách nhiệm đọc URL tab, bố trí page shell và nối feature components. Không đặt fetch, policy calculation, table column definition hoặc mutation business rule trong route file.

Query key dùng factory typed, ví dụ `accessKeys.overview()`, `accessKeys.identities(filters)`, để invalidate mutation không phụ thuộc string rời rạc. Mỗi query có `enabled` theo tab; overview có thể chạy ngay khi page mount. Không dùng một `Promise.all` làm cả page phụ thuộc vào tab không visible.

## 5. Trạng thái và hành vi lỗi

Mỗi panel phải có bốn trạng thái explicit: loading skeleton, error với message + Retry, empty state có hướng dẫn, success. Spinner vô hạn là không hợp lệ.

Mutation có pending state theo row/action, disable double-submit, toast success/error dùng shared feedback primitive. Sau mutation chỉ invalidate các query liên quan; không reload toàn page. Refresh thủ công hiển thị thời điểm kiểm tra mới nhất và giữ data cũ trong lúc revalidate nếu thư viện query hỗ trợ.

Nếu overview lỗi nhưng tab data còn dùng được, posture hiển thị `Unable to verify` và dẫn tới Retry; tuyệt đối không fallback thành Healthy. Nếu authorization bị từ chối, UI hiển thị state không có quyền thay vì empty state.

## 6. Thiết kế từng surface

### Identities

Giữ role/user list nhưng thêm posture strip và grouping rõ: system/protected role, active custom role, disabled/locked, credential/session warning. Action icon bắt buộc có accessible name, confirmation copy nói rõ tác động, và error giữ nguyên row state để retry.

Column definitions nhận handler qua dependency ổn định hoặc được tạo trong component đúng lifecycle; không để `useMemo([])` capture handler/props thay đổi.

### Layer privileges

Desktop dùng matrix có first column sticky, header layer sticky và legend rõ `read/write/execute/none`. Security finding là dữ liệu từ overview/backend; không hardcode role name hoặc schema allowlist trong component.

Mobile chuyển thành role card + layer selector/accordion, không bắt người dùng đoán horizontal overflow. Nếu vẫn cần scroll cho dữ liệu lớn, phải có affordance và giữ identity column nhìn thấy.

### Entity scope / RLS

Danh sách grant hiển thị principal, entity, access role, granted by, granted at và trạng thái effective. Grant flow phải preview “user sẽ truy cập dữ liệu nào”, chỉ cho chọn role được backend cho phép, và yêu cầu justification nếu policy yêu cầu.

Revoke confirmation định danh đầy đủ tuple `principal + entity + access role`, không chỉ username. Revoke mutation dùng resource identifier ổn định; sau thành công invalidate mapping và overview để posture/count cập nhật.

## 7. Security, accessibility và responsive

- Không dùng `Math.random()` để sinh credential hoặc secret.
- Không ghi password/token vào URL, React Query cache, console hoặc analytics.
- Dialog dùng semantic dialog, labelled title/description, focus trap, focus return và Escape; không rải `autoFocus` gây giật focus.
- Mọi icon-only button có accessible name; form field có label/error association; tab có keyboard navigation và active state đúng.
- Touch target tối thiểu theo design-system hiện tại; action destructive không chỉ phân biệt bằng màu.
- Kiểm tra viewport desktop và mobile thực tế; không chấp nhận clipping header, modal vượt viewport hoặc matrix không thể thao tác.

## 8. Test và release gate

### Unit/integration

- API/query key mapping và response validation.
- Overview posture cho healthy, warning, critical, unavailable.
- Mutation invalidate đúng query, pending/double-submit và error mapping.
- Form validation, one-time credential display/copy, revoke tuple confirmation.
- Accessible name của action buttons và dialog semantics.

### Browser/E2E

Playwright chạy trên build production-like, với fixture riêng cho create user, grant và revoke. Flow tối thiểu: load page, chuyển tab bằng URL, retry lỗi, tạo user, copy one-time credential, grant entity, revoke đúng mapping, kiểm tra mobile layout và screenshot evidence.

Release gate gồm typecheck, lint không có error mới, unit/integration, production build, browser interaction thực tế, screenshot desktop/mobile và Docker image rebuilt để tránh chạy artifact cũ.

## 9. Migration order và non-goals

Thứ tự thực hiện:

1. Chốt contract/security và thêm test backend/frontend cho các invariant.
2. Tách feature ownership, API client, query keys và tab-scoped fetching.
3. Chuẩn hóa loading/error/empty/success và posture.
4. Refactor matrix/RLS/dialog flows.
5. Hoàn thiện responsive/a11y, browser evidence và release verification.

Không nằm trong scope: redesign toàn bộ design system, thay đổi quyền mặc định của database ngoài policy contract, thêm audit-log product mới, hoặc refactor các page Postgres khác.

## 10. Tiêu chí nghiệm thu

Access chỉ được xem là production-ready khi:

- Không còn policy/security decision quan trọng hardcode trong FE.
- Không có loading vô hạn hoặc lỗi bị hiển thị như empty/healthy.
- Create/grant/revoke có contract rõ, pending/error/revalidation đúng và không lộ secret.
- Desktop/mobile thao tác được bằng chuột, bàn phím và screen-reader semantics cơ bản.
- Test và browser evidence bao phủ happy path + failure path; build/deploy runtime đúng artifact hiện tại.
