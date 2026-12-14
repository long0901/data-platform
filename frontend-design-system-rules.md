# Bộ quy tắc chuẩn hoá Frontend cho Webapp (v2 — đầy đủ)

Mục tiêu: mọi page, mọi component đều "trông giống nhau", hành xử giống nhau. Muốn vậy, luật phải nằm **trong code** (token + component dùng chung + cơ chế ép buộc), không chỉ nằm trong đầu người dev hay trong 1 file Figma không ai đọc.

> Đã cập nhật theo WCAG 2.2 (bản hiện hành, không đổi ratio so với 2.1 nhưng thêm criteria mới về focus và target size — xem mục 4).

---

## 1. Design Tokens — 2 lớp: Primitive → Semantic

Sai lầm phổ biến: gộp thẳng `--color-primary: #2563EB`. Khi đổi brand color hoặc thêm dark mode sau này, phải sửa từng chỗ. Chuẩn là tách 2 lớp:

**Lớp 1 — Primitive (giá trị thô, không ai dùng trực tiếp trong component):**
```
--blue-50:  #EFF6FF
--blue-600: #2563EB
--blue-700: #1D4ED8
--red-600:  #DC2626
--red-700:  #B91C1C
--green-600:#16A34A
--amber-600:#D97706
--gray-50:  #F9FAFB
--gray-200: #E5E7EB
--gray-500: #6B7280
--gray-900: #111827
```

**Lớp 2 — Semantic (component chỉ được dùng lớp này):**
```
--color-bg:            var(--gray-50)
--color-surface:       #FFFFFF
--color-border:        var(--gray-200)
--color-text-primary:  var(--gray-900)
--color-text-secondary:var(--gray-500)
--color-text-disabled: #9CA3AF

--color-primary:       var(--blue-600)
--color-primary-hover: var(--blue-700)
--color-danger:        var(--red-600)
--color-danger-hover:  var(--red-700)
--color-success:       var(--green-600)
--color-warning:       var(--amber-600)
--color-focus-ring:    var(--blue-600)   /* xem mục 4.2 */
```
Rule cứng: **component code chỉ được reference biến semantic**, không bao giờ gọi thẳng `--blue-600` hay hex. Nhờ vậy sau này thêm dark mode chỉ cần đổi map ở lớp semantic, không đụng component nào.

### 1.1 Typography scale
```
--text-xs:   12px / 16px
--text-sm:   14px / 20px   ← mặc định: body, table, form
--text-base: 16px / 24px   ← nội dung chính
--text-lg:   18px / 28px
--text-xl:   20px / 28px
--text-2xl:  24px / 32px   ← page title
--text-3xl:  30px / 38px   ← hero/dashboard
```
Font-weight chỉ 3 mức: `400 / 500 / 600`. Font-family: 1 font chính cho UI (VD Inter), tối đa +1 font mono cho code/số liệu.

### 1.2 Spacing scale (bội số 4px)
```
4, 8, 12, 16, 20, 24, 32, 40, 48, 64
```

### 1.3 Border radius
```
--radius-sm: 6px    (input, badge)
--radius-md: 8px    (button, card nhỏ)
--radius-lg: 12px   (modal, card lớn)
--radius-full: 9999px (avatar, pill)
```

### 1.4 Shadow — 3 cấp
```
--shadow-sm  → hover nhẹ
--shadow-md  → dropdown, popover
--shadow-lg  → modal
```

### 1.5 Z-index scale (bắt buộc — thiếu cái này modal/dropdown/toast sẽ đè lộn xộn)
```
--z-dropdown:      1000
--z-sticky-header:  100
--z-drawer:        1100
--z-modal-overlay: 1200
--z-modal:         1300
--z-toast:         1400
--z-tooltip:       1500
```
Rule: **cấm dùng `z-index` số tự do** (VD `z-index: 999999`) trong component — chỉ dùng token trên.

### 1.6 Motion / transition scale
```
--duration-fast:   100ms   (hover, active state)
--duration-base:   150ms   (dropdown, tooltip)
--duration-slow:   200ms   (modal open/close, drawer)
--easing-standard: cubic-bezier(0.4, 0, 0.2, 1)
```
Rule: tôn trọng `prefers-reduced-motion: reduce` — tắt animation không thiết yếu khi user bật cờ này ở OS.

### 1.7 Icon system
- Kích thước cố định: `16px` (inline text), `20px` (button mặc định), `24px` (nav, header).
- 1 bộ icon duy nhất (VD Lucide/Heroicons), stroke-width cố định `1.5` hoặc `2` — không trộn 2 bộ icon khác style trong cùng app.

### 1.8 Breakpoints (bắt buộc — thiếu thì mỗi page tự responsive kiểu riêng)
```
sm:  640px
md:  768px
lg:  1024px
xl:  1280px
2xl: 1536px
```
Container layout chuẩn: Full-width fluid (padding ngang 16px mobile / 24px desktop). Toàn bộ layout dùng chung 1 component `<PageContainer>`, không tự set `max-width` tay mỗi page.

---

## 2. Component chuẩn dùng chung

### 2.1 Button — 4 variant, 3 size
| Variant | Dùng khi |
|---|---|
| `primary` | 1 action chính duy nhất trên page/section |
| `secondary` | action phụ (Cancel, Back) |
| `ghost` | action ít quan trọng, icon button |
| `danger` | Delete, Remove, Revoke |

| Size | Height | Dùng cho |
|---|---|---|
| `sm` | 32px | table row action, toolbar |
| `md` | 40px | form, mặc định |
| `lg` | 48px | landing page, CTA chính |

Rule cứng:
- Mỗi màn hình chỉ **1 nút `primary`**.
- Nút `danger` không đứng sát cạnh nút `primary/secondary` trong cùng nhóm — tách vùng hoặc đặt bên phải, tránh bấm nhầm.
- Icon-only button bắt buộc `aria-label` + tooltip.
- **Target size tối thiểu 24×24px** theo WCAG 2.5.8 (khuyến nghị thực tế: 40–44px cho vùng bấm chính trên mobile).

### 2.2 Input / Form
- Height = button height cùng size (để align).
- Label luôn ở trên, không dùng placeholder làm label.
- 4 trạng thái cố định: `default / focus / error / disabled`, dùng chung 1 component `<Input>`.
- Error message: `--color-danger`, `text-sm`, ngay dưới field, kèm icon cảnh báo (không chỉ dựa vào màu — xem mục 4.3).

### 2.3 Table
- Row height cố định 48–56px.
- Cột action cuối luôn icon `ghost`, thứ tự cố định: `View → Edit → Delete`.
- Empty / loading / error state dùng chung component, không tự vẽ mỗi page.

### 2.4 Modal / Dialog — spec cụ thể
```
Overlay: rgba(0,0,0,0.5), click ra ngoài KHÔNG tự đóng nếu form đang có dữ liệu chưa lưu
Max-width: 480px (form ngắn) / 640px (form dài) / 900px (nội dung phức tạp)
Vị trí nút: Cancel bên trái, action chính bên phải
Nút close (X): luôn ở góc trên phải
Đóng bằng: Esc, click overlay (nếu không có unsaved data), nút Cancel/X
Animation: fade + scale nhẹ, duration = --duration-slow
```

### 2.5 Toast / Notification — spec cụ thể
```
Vị trí: top-right (desktop), top-center (mobile)
Auto-dismiss: success/info = 4s, warning = 6s, error = không tự đóng (phải bấm tắt)
Tối đa hiển thị cùng lúc: 3, các toast dư xếp hàng chờ
z-index: --z-toast
```

### 2.6 Format số / ngày / tiền tệ — dùng 1 hàm chung, cấm tự format tay
```
Số:      Intl.NumberFormat('vi-VN')            → 1.000.000
Tiền tệ: Intl.NumberFormat('vi-VN', {style:'currency', currency:'VND'}) → 1.000.000 ₫
Ngày:    Intl.DateTimeFormat('vi-VN')           → 13/08/2026
Ngày giờ tương đối: dùng 1 lib chung (dayjs/date-fns) cho "2 giờ trước", không tự viết logic riêng từng page
```
Rule: tạo `lib/format.ts` chứa các hàm `formatCurrency() / formatDate() / formatNumber()`, toàn app import từ đây — cấm gọi `toLocaleString()` rải rác.

### 2.7 Microcopy / văn phong
- Sentence case cho label, button, tiêu đề (VD: "Xoá mục này", không viết `XÓA MỤC NÀY` hay `Xóa Mục Này`).
- Button hành động dùng động từ cụ thể: "Lưu thay đổi" thay vì "OK"/"Submit" chung chung.
- Thông báo lỗi luôn nói rõ **nguyên nhân + cách khắc phục**, không chỉ "Có lỗi xảy ra".

---

## 3. Action nguy hiểm (Delete/Revoke/Reset) — pattern bắt buộc

Dùng 1 component `<ConfirmDangerDialog>` chung, cấm tạo modal confirm riêng lẻ từng page.

| Mức | Hành vi | Cách confirm |
|---|---|---|
| Thấp (archive, deactivate — undo được) | Toast + nút "Undo" 5–10s | Không cần dialog |
| Trung bình (xoá 1 record, không undo) | Dialog: "Xoá **[Tên record]**?" + nút Delete đỏ | Click 2 lần (mở dialog → Delete) |
| Cao (xoá hàng loạt, xoá account, xoá resource production) | Dialog bắt gõ lại tên resource hoặc chữ `DELETE` mới enable nút | Nút disabled tới khi gõ đúng |

Spec dialog mức Cao:
```
Tiêu đề: "Xoá [resource_name]"
Nội dung: liệt kê hậu quả cụ thể (VD: "Xoá vĩnh viễn 42 record liên quan, không thể khôi phục")
Input: "Gõ '<tên chính xác>' để xác nhận"
Nút Delete: disabled mặc định, chỉ enable khi input khớp chính xác
Layout: Cancel trái, Delete (đỏ) phải
```

---

## 4. Accessibility — chuẩn WCAG 2.2 (bắt buộc, không phải "nice to have")

### 4.1 Contrast ratio (không đổi so với 2.1, vẫn là chuẩn hiện hành 2026)
- Text thường: tối thiểu **4.5:1**
- Text lớn (≥18pt hoặc ≥14pt bold, tức ~24px/18.6px): tối thiểu **3:1**
- UI component & icon có nghĩa (border input, icon button): tối thiểu **3:1**
- Kiểm tra bằng công cụ (WebAIM Contrast Checker) trên màu **đã render thật**, không chỉ trên file thiết kế.

### 4.2 Focus indicator (WCAG 2.2 — criteria mới 2.4.11 & 2.4.13, mức AA)
- Outline focus tối thiểu dày **2px CSS pixel**, contrast ≥3:1 so với màu nền xung quanh.
- Dùng `:focus-visible` (không phải `:focus`) để chỉ hiện ring khi điều hướng bằng bàn phím, không hiện khi click chuột.
- Focus indicator **không được bị che khuất hoàn toàn** bởi sticky header, banner, chat widget (2.4.11 Focus Not Obscured).
```css
:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}
```

### 4.3 Không dùng màu làm kênh thông tin duy nhất
- Lỗi form: kèm icon + text, không chỉ viền đỏ.
- Trạng thái (success/warning/error) trong badge/table: kèm icon hoặc label chữ, vì ~8% nam giới bị mù màu đỏ-xanh.

### 4.4 Target size (WCAG 2.2 — 2.5.8, mức AA)
- Vùng bấm tối thiểu **24×24px**; khuyến nghị thực tế cho nút chính/mobile: **40–44px**.

### 4.5 Keyboard-only test bắt buộc
- Toàn bộ flow chính (login, tạo record, xoá record) phải thao tác được 100% bằng bàn phím (Tab, Shift+Tab, Enter, Esc), không cần chuột.

---

## 5. Keyboard shortcuts — bảng chuẩn toàn app

| Phím | Hành động |
|---|---|
| `Cmd/Ctrl + K` | Command palette / Search |
| `Esc` | Đóng modal/drawer hiện tại |
| `Enter` | Submit form đang focus |
| `Cmd/Ctrl + S` | Save draft (nếu có) |
| `/` | Focus vào ô search chính |
| `?` | Mở bảng "Keyboard shortcuts" |
| `G` rồi `H` | Go to Home (pattern "go to") |

Rule: không bind trùng phím tắt trình duyệt (`Ctrl+W`, `Ctrl+T`...). Dùng 1 hook/provider chung (`useKeyboardShortcut`) để đăng ký phím tập trung, không xử lý `keydown` rải rác từng component.

---

## 6. Cách enforce thật sự

1. **Component library dùng chung** (`/components/ui`) — mọi page bắt buộc import từ đây.
2. **Lint chặn hardcode**: ESLint/stylelint cấm hex color, cấm arbitrary Tailwind value (`text-[13px]`, `z-[9999]`) ngoài whitelist token.
3. **Storybook**: mỗi component có story; thêm variant mới phải qua review, không tự thêm khi code page.
4. **Automated accessibility check**: chạy axe-core / Lighthouse CI trong pipeline, fail build nếu vi phạm contrast/focus/target-size.
5. **PR checklist bắt buộc**:
   - [ ] Dùng token (màu/size/spacing/z-index), không hardcode
   - [ ] Dùng component chung, không tạo bản sao
   - [ ] Action xoá/nguy hiểm dùng `<ConfirmDangerDialog>` đúng mức
   - [ ] Có đủ empty/loading/error state
   - [ ] Test được bằng keyboard (Tab, Esc, Enter)
   - [ ] Contrast đạt AA (check bằng tool)
   - [ ] Responsive đúng breakpoint chuẩn
6. **Design–Dev đồng bộ token**: Figma Tokens Studio (hoặc quy trình đồng bộ tay định kỳ) để token ở Figma và code luôn khớp.
7. **Visual regression test** (Chromatic/Percy) để tự động phát hiện khi ai đó sửa lệch UI so với chuẩn.

---

## 7. Gợi ý triển khai nhanh

- React: xây `/components/ui` theo hướng shadcn/ui (Radix + Tailwind) — có sẵn accessibility (focus trap, aria), dễ ép token vào.
- File `tokens.ts`/`tokens.css` là nguồn duy nhất cho mọi màu/size/z-index/breakpoint.
- Thứ tự ưu tiên build component: **Button → Input → Modal/Dialog → Table → Toast → ConfirmDangerDialog** — 6 component này quyết định ~90% cảm giác "nhất quán" của cả app.
