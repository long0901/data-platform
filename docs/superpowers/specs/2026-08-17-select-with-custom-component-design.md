# Design Spec: Reusable SelectWithCustom Component & Unified Form Fields

## 1. Context & Motivation

Để đồng bộ trải nghiệm người dùng trên toàn bộ nền tảng (cả ở modal tạo DAG Schedule lẫn modal tạo Ingestion Source dlt), hệ thống cần một component dùng chung chuẩn hóa: **`SelectWithCustom`**.

Component này cung cấp dropdown `<select>` chọn các giá trị có sẵn/gợi ý trong hệ thống kèm tùy chọn `Custom…` để mở ô `<Input>` nhập tự do khi cần giá trị mới.

---

## 2. Detailed Technical Design

### 2.1. New Component: `frontend/src/components/ui/SelectWithCustom.tsx`

```tsx
"use client";

import { useEffect, useId, useState } from "react";
import { Input } from "./Input";

export interface SelectOption {
  label: string;
  value: string;
}

export interface SelectWithCustomProps {
  value: string;
  onChange: (value: string) => void;
  options: (string | SelectOption)[];
  placeholder?: string;
  customPlaceholder?: string;
  customLabel?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  allowEmpty?: boolean;
}
```

**State & Behavior**:
- Chuẩn hóa danh sách `options` thành `{ label: string, value: string }[]`.
- `isCustomMode`: Xác định `true` khi `value` không khớp với bất kỳ option nào (hoặc người dùng đã chọn `__custom__`).
- Khi chọn option có sẵn trong `<select>` ➔ cập nhật `value` và chuyển `isCustomMode = false`.
- Khi chọn `__custom__` trong `<select>` ➔ chuyển `isCustomMode = true` và hiển thị ô `<Input>` bên dưới.

### 2.2. Áp dụng trong `PipelineFormModal.tsx`
Thay thế khối code `schedulePreset` & `customCron` thủ công bằng:
```tsx
<FormField label="Schedule" required>
  <SelectWithCustom
    value={schedule}
    onChange={setSchedule}
    options={SCHEDULE_PRESETS}
    customPlaceholder="e.g. 30 2 * * *"
    customLabel="Custom cron expression…"
    required
  />
</FormField>
```

### 2.3. Áp dụng trong `SourceFormModal.tsx`
Thay thế các ô nhập `destTable`, `table`, `sourceSchema`, `incrementalKey`, `primaryKey` bằng `SelectWithCustom` kèm danh sách gợi ý tương ứng.

---

## 3. Verification Plan

1. Build Frontend: `npm --prefix frontend run build` (0 type error).
2. Rebuild container `platform-web`.
3. Kiểm thử Playwright / CDP browser automation:
   - Tương tác với dropdown `SelectWithCustom` trên cả `SourceFormModal` và `PipelineFormModal`.
   - Chụp ảnh màn hình bằng chứng trực quan.
4. Chạy toàn bộ backend test suite: `pytest`.
