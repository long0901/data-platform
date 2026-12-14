# File Ingestion Run History Synchronization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Đồng bộ hoá và sửa triệt để luồng dữ liệu Run History trên trang `/dlt/files`, loại bỏ mock data và kết nối trực tiếp với DAG `adhoc_ingest` cũng như batch DAGs từ Airflow.

**Architecture:** 
1. Query DAG runs thực tế từ Airflow cho `adhoc_ingest` (`/api/dags/adhoc_ingest/runs?limit=50`) và batch DAG của source (nếu có).
2. Lọc và gộp chính xác các runs thuộc về từng file theo `conf.source`, `conf.table`, hoặc `conf.file`.
3. Xóa bỏ hoàn toàn mảng 5 chấm xanh lá giả lập (`mock status dots`) trên sidebar, chỉ hiển thị status dot thực từ các lần chạy đã ghi nhận.
4. Gộp `adhoc_ingest` vào danh sách `recentRuns` ở chân sidebar để người dùng thấy ngay trạng thái chạy của file khi trigger.

**Tech Stack:** Next.js 16 (React 19), TanStack Query (React Query v5), FastAPI Backend (Airflow REST API client), Tailwind CSS.

---

## Global Constraints

- Trả lời bằng tiếng Việt. Tên hàm, model, table giữ nguyên tiếng Anh (`snake_case`).
- Mọi thay đổi UI Frontend bắt buộc phải chạy kiểm thử trình duyệt thực tế (CDP / Playwright Automation) và chụp ảnh màn hình làm bằng chứng trước khi hoàn thành (theo quy tắc bắt buộc trong `AGENTS.md`).
- Commit local sau khi hoàn thành công việc. Không push git.

---

## Task 1: Bổ sung Data Fetching cho `adhoc_ingest` & Batch DAGs trong `/dlt/files`

**Files:**
- Modify: `frontend/src/app/dlt/files/page.tsx:15-35` (Import `apiGetDagRuns`)
- Modify: `frontend/src/app/dlt/files/page.tsx:124-140` (Thêm queries cho `adhoc_ingest` và batch DAG)

**Interfaces:**
- Consumes: `apiGetDagRuns(dagId: string, limit?: number)` từ `@/lib/api`
- Produces: `adhocRunsData`, `batchDagRunsData`, `refetchAdhocRuns`, `refetchBatchRuns`

- [ ] **Step 1: Import `apiGetDagRuns` vào `frontend/src/app/dlt/files/page.tsx`**
```ts
import {
  apiGet,
  apiGetDagRuns,
  apiGetFileImportLogs,
  ...
} from "@/lib/api";
```

- [ ] **Step 2: Thêm các hooks query `adhoc_ingest` và batch DAG**
```ts
  // 4a. Fetch DAG runs for adhoc_ingest (Nơi thực thi Live Run & Test Mock của file)
  const {
    data: adhocRunsData,
    isLoading: isAdhocRunsLoading,
    refetch: refetchAdhocRuns,
  } = useQuery({
    queryKey: ["airflow", "dag_runs", "adhoc_ingest"],
    queryFn: () => apiGetDagRuns("adhoc_ingest", 50),
    refetchInterval: 8000,
  });

  // 4b. Fetch Batch DAG runs nếu file đang chọn được cấu hình gán vào pipeline DAG cố định
  const {
    data: batchDagRunsData,
    isLoading: isBatchRunsLoading,
    refetch: refetchBatchRuns,
  } = useQuery({
    queryKey: ["airflow", "dag_runs", matchedSource?.dag_id],
    queryFn: () =>
      matchedSource?.dag_id ? apiGetDagRuns(matchedSource.dag_id, 50) : null,
    enabled: Boolean(matchedSource?.dag_id && matchedSource.dag_id !== "adhoc_ingest"),
    refetchInterval: 8000,
  });
```

- [ ] **Step 3: Build kiểm tra cú pháp TypeScript**
Run: `npm run build` trong `frontend/`
Expected: PASS không có lỗi TypeScript

---

## Task 2: Chuẩn hóa `fileExecutionRuns` & Loại bỏ Mock Data ở `fileRunsMap`

**Files:**
- Modify: `frontend/src/app/dlt/files/page.tsx:292-355`

**Interfaces:**
- Consumes: `adhocRunsData`, `batchDagRunsData`, `recentRunsData`, `catalogFiles`, `selectedFile`
- Produces: `fileExecutionRuns`, `fileRunsMap`, `combinedRecentRuns`

- [ ] **Step 1: Cập nhật hàm tính `fileExecutionRuns`**
Lọc gộp từ cả 3 nguồn (`adhocRunsData`, `batchDagRunsData`, `recentRunsData`) có dedup qua `dag_run_id`:
```ts
  const fileExecutionRuns = useMemo(() => {
    if (!selectedFile) return [];
    const runs: DagRunRecord[] = [];
    const seen = new Set<string>();
    const targetSource = matchedSource?.name || selectedFile.sourceName;
    const targetTable = selectedFile.destTable;

    // 1. Lọc từ adhoc_ingest (Live Run hoặc Test Run)
    (adhocRunsData?.dag_runs || []).forEach((r) => {
      const conf = ((r as any).conf || {}) as any;
      if (
        (targetSource && conf?.source === targetSource) ||
        (targetTable && conf?.table === targetTable) ||
        conf?.file === selectedFile.name ||
        conf?.source === selectedFile.name
      ) {
        if (!seen.has(r.dag_run_id)) {
          seen.add(r.dag_run_id);
          runs.push(r);
        }
      }
    });

    // 2. Lọc từ batch DAG riêng của source (nếu có)
    (batchDagRunsData?.dag_runs || []).forEach((r) => {
      if (!seen.has(r.dag_run_id)) {
        seen.add(r.dag_run_id);
        runs.push(r);
      }
    });

    // 3. Lọc từ recentRunsData
    (recentRunsData?.dag_runs || []).forEach((r) => {
      const conf = ((r as any).conf || {}) as any;
      if (
        (targetSource && conf?.source === targetSource) ||
        (targetTable && conf?.table === targetTable) ||
        conf?.file === selectedFile.name ||
        (matchedSource?.dag_id && r.dag_id === matchedSource.dag_id)
      ) {
        if (!seen.has(r.dag_run_id)) {
          seen.add(r.dag_run_id);
          runs.push(r);
        }
      }
    });

    // Sắp xếp thời gian mới nhất lên đầu
    runs.sort((a, b) => {
      const tA = new Date(a.start_date || a.logical_date || 0).getTime();
      const tB = new Date(b.start_date || b.logical_date || 0).getTime();
      return tB - tA;
    });

    if (expandedRunId && !runs.some((r) => r.dag_run_id === expandedRunId)) {
      const foundInRecent = (recentRunsData?.dag_runs || []).find((r) => r.dag_run_id === expandedRunId);
      const foundInAdhoc = (adhocRunsData?.dag_runs || []).find((r) => r.dag_run_id === expandedRunId);
      const match = foundInAdhoc || foundInRecent;
      if (match) {
        runs.unshift(match);
      }
    }

    return runs;
  }, [selectedFile, matchedSource, adhocRunsData, batchDagRunsData, recentRunsData, expandedRunId]);
```

- [ ] **Step 2: Cập nhật `fileRunsMap` và XÓA BỎ HOÀN TOÀN Mock Data 5 chấm xanh**
```ts
  const fileRunsMap = useMemo(() => {
    const map: Record<string, { id: string; state: string; date?: string; duration?: number | null }[]> = {};
    catalogFiles.forEach((file) => {
      const runsForThisFile: { id: string; state: string; date?: string; duration?: number | null }[] = [];
      const targetSource = file.sourceName;
      const targetTable = file.destTable;

      // 1. Duyệt qua adhoc runs
      (adhocRunsData?.dag_runs || []).forEach((r) => {
        const conf = ((r as any).conf || {}) as any;
        if (
          (targetSource && conf?.source === targetSource) ||
          (targetTable && conf?.table === targetTable) ||
          conf?.file === file.name ||
          conf?.source === file.name
        ) {
          runsForThisFile.push({
            id: r.dag_run_id,
            state: r.state,
            date: r.start_date || undefined,
            duration: r.duration,
          });
        }
      });

      // 2. Duyệt qua recent batch runs
      (recentRunsData?.dag_runs || []).forEach((r) => {
        const conf = ((r as any).conf || {}) as any;
        if (
          (targetSource && conf?.source === targetSource) ||
          (targetTable && conf?.table === targetTable) ||
          conf?.file === file.name
        ) {
          runsForThisFile.push({
            id: r.dag_run_id,
            state: r.state,
            date: r.start_date || undefined,
            duration: r.duration,
          });
        }
      });

      // CHỈ GÁN NẾU CÓ RUN THẬT - TUYỆT ĐỐI KHÔNG DÙNG MOCK DATA
      if (runsForThisFile.length > 0) {
        map[file.name] = runsForThisFile.slice(0, 8);
      }
    });
    return map;
  }, [catalogFiles, adhocRunsData, recentRunsData]);
```

- [ ] **Step 3: Gộp `combinedAllRuns` cho Sidebar Footer & Đồng bộ Actions Refetch**
Truyền `combinedAllRuns` vào `recentRuns` và `allRuns` của `IngestionSidebar`, cập nhật `refetchAdhocRuns()` trong `handleTriggerConfirm` và `onRefreshRuns`:
```ts
  const combinedAllRuns = useMemo(() => {
    const seen = new Set<string>();
    const list: DagRunRecord[] = [];
    (adhocRunsData?.dag_runs || []).forEach((r) => {
      if (!seen.has(r.dag_run_id)) {
        seen.add(r.dag_run_id);
        list.push(r);
      }
    });
    (recentRunsData?.dag_runs || []).forEach((r) => {
      if (!seen.has(r.dag_run_id)) {
        seen.add(r.dag_run_id);
        list.push(r);
      }
    });
    list.sort((a, b) => {
      const tA = new Date(a.start_date || a.logical_date || 0).getTime();
      const tB = new Date(b.start_date || b.logical_date || 0).getTime();
      return tB - tA;
    });
    return list;
  }, [adhocRunsData, recentRunsData]);
```

- [ ] **Step 4: Build và Restart container `platform-web`**
Run: `npm run build` trong `frontend/` và restart service `platform-web`.

---

## Task 3: Kiểm thử Tự động Playwright & Bằng chứng Trực quan (MANDATORY GATE)

**Files:**
- Create: `scratch/test_files_run_history.mjs`

- [ ] **Step 1: Viết kịch bản kiểm thử Playwright**
Truy cập `http://localhost:3010/dlt/files`, click chọn một file, mở tab "Execution & Logs", kiểm tra:
1. Header tab hiển thị số lượng run thực tế `Airflow Run History (X)`.
2. Kiểm tra nếu có lượt chạy thì hiển thị các dòng run ID thật và mở được Accordion RunSummaryInline.
3. Kiểm tra Sidebar không còn mock data 5 chấm cứng nếu file chưa từng chạy.
4. Chụp ảnh màn hình `files_run_history_synced.png` lưu vào artifacts directory.

- [ ] **Step 2: Thực thi kiểm thử trình duyệt và xác nhận bằng chứng trực quan**
Run: `node scratch/test_files_run_history.mjs`

- [ ] **Step 3: Git Commit Local**
Run: `git commit -m "fix(dlt/files): synchronize run history with adhoc_ingest and remove mock status dots"`
