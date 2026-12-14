# Kích hoạt Dòng chảy Dữ liệu (Flowing Animated Edges) trên Pipeline Lineage Graph Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hiển thị hiệu ứng nét đứt chuyển động (`animated: true`) liên tục trên toàn bộ các quan hệ (edges) của Lineage Graph trên trang `/pipelines`, biểu thị trực quan dòng chảy dữ liệu từ Ingestion tới Transformation và Mart.

**Architecture:** Mở rộng component `LineageGraph` với thuộc tính tùy chọn `animateAllEdges?: boolean`. Khi bật, logic tính toán `flowEdges` kích hoạt `animated: true` và áp dụng stroke màu primary (`var(--color-primary)`) với nét đậm `2px` cho tất cả các quan hệ, đồng thời ưu tiên màu warning (`var(--color-warning)`) khi node nguồn đang chạy thực tế. Trên trang `pipelines/page.tsx`, truyền `animateAllEdges={true}` vào `<LineageGraph>`.

**Tech Stack:** Next.js 16, React 19, @xyflow/react (React Flow 12), TypeScript, Tailwind CSS, Playwright.

## Global Constraints

- Phải biên dịch TypeScript sạch sẽ (`npm run typecheck` trong `frontend/`).
- Bắt buộc kiểm thử Browser Automation với ảnh chụp màn hình bằng chứng trực quan theo quy định [AGENTS.md](file:///home/cthuy/archetype/architype/AGENTS.md).
- Commit local sau khi hoàn thành. Không push.

---

### Task 1: Bổ sung `animateAllEdges` vào `LineageGraph.tsx`

**Files:**
- Modify: `frontend/src/components/LineageGraph.tsx:49-65,191-210,365-400`

**Interfaces:**
- Consumes: `LineageGraphProps`
- Produces: `animateAllEdges?: boolean` prop hỗ trợ animated edge rendering cho toàn bộ đồ thị.

- [ ] **Step 1: Khai báo prop `animateAllEdges` trong `LineageGraphProps`**
Cập nhật `LineageGraphProps`:
```typescript
export interface LineageGraphProps {
  data: LineageData;
  selectedNodeId?: string | null;
  onSelectNode?: (id: string) => void;
  height?: number | string;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  nodeStatuses?: Record<string, NodeRunStatus>;
  activeRunTitle?: string;
  onOpenLogs?: () => void;
  onRunBuild?: () => void;
  runBuildLabel?: string;
  onRunTest?: () => void;
  runningAction?: string | null;
  animateAllEdges?: boolean;
}
```

- [ ] **Step 2: Cập nhật component `InnerLineageGraph` và `LineageGraph` nhận prop `animateAllEdges`**
Truyền prop từ wrapper `LineageGraph` sang `InnerLineageGraph`.

- [ ] **Step 3: Cập nhật logic tính toán `flowEdges` trong `useMemo`**
```typescript
    const edges: Edge[] = filteredEdges.map((e) => {
      const sourceShort = e.source.includes(".") ? e.source.split(".").pop() || e.source : e.source;
      const isConnectedEdge =
        isFocusActive && connectedEdgeKeys.has(`${e.source}->${e.target}`);
      const isSourceRunning =
        nodeStatuses?.[e.source] === "running" || nodeStatuses?.[sourceShort] === "running";
      const shouldAnimate =
        isConnectedEdge || Boolean(isSourceRunning) || Boolean(animateAllEdges);

      return {
        id: `${e.source}->${e.target}`,
        source: e.source,
        target: e.target,
        animated: shouldAnimate,
        style: {
          stroke: isConnectedEdge || (animateAllEdges && !isSourceRunning)
            ? "var(--color-primary)"
            : isSourceRunning
            ? "var(--color-warning)"
            : "var(--color-border)",
          strokeWidth: isConnectedEdge || animateAllEdges ? 2 : 1.5,
          opacity: isFocusActive && !isConnectedEdge ? 0.2 : 0.85,
        },
      };
    });
```
Và thêm `animateAllEdges` vào dependency array của `useMemo`.

- [ ] **Step 4: Kiểm tra TypeScript `npm run typecheck`**
Run: `npm run typecheck` trong `frontend/`
Expected: 0 errors.

- [ ] **Step 5: Commit local**
Run:
```bash
git add frontend/src/components/LineageGraph.tsx
git commit -m "feat(ui): add animateAllEdges prop to LineageGraph component"
```

---

### Task 2: Kích hoạt `animateAllEdges` trên trang `/pipelines`

**Files:**
- Modify: `frontend/src/app/pipelines/page.tsx:1145-1160`

**Interfaces:**
- Consumes: `<LineageGraph animateAllEdges={true} ... />`
- Produces: Pipeline Lineage Graph với tất cả các quan hệ hiển thị dòng chảy hoạt họa sống động.

- [ ] **Step 1: Truyền `animateAllEdges={true}` vào thẻ `<LineageGraph>` trong `pipelines/page.tsx`**
```tsx
            <LineageGraph
              data={pipelineLineageData}
              animateAllEdges={true}
              height={isLineageExpanded ? 520 : 340}
              isExpanded={isLineageExpanded}
              onToggleExpand={() => setIsLineageExpanded((prev) => !prev)}
              nodeStatuses={nodeStatuses}
              activeRunTitle={activeRunTitle}
              onRunBuild={handleTrigger}
              runBuildLabel="Trigger Pipeline"
              runningAction={runningAction}
            />
```

- [ ] **Step 2: Kiểm tra TypeScript và Build Frontend**
Run: `npm run typecheck` và `npm run build` trong `frontend/`
Expected: 0 errors, build thành công.

- [ ] **Step 3: Commit local**
Run:
```bash
git add frontend/src/app/pipelines/page.tsx
git commit -m "feat(pipelines): enable animateAllEdges on pipeline lineage graph"
```

---

### Task 3: Kiểm thử Trình duyệt Thực tế & Bằng chứng Trực quan (Browser Automation Verification)

**Files:**
- Test Tool: Playwright browser script / `browser_subagent`

- [ ] **Step 1: Mở trình duyệt và truy cập `http://localhost:3010/pipelines`**
- [ ] **Step 2: Chọn pipeline DAG (ví dụ pipeline có các nodes source -> staging -> mart)**
- [ ] **Step 3: Xác minh các đường nối giữa các nodes có class `.react-flow__edge-path` kèm animation nét đứt chuyển động**
- [ ] **Step 4: Chụp ảnh màn hình làm bằng chứng trực quan**
- [ ] **Step 5: Ghi nhận bằng chứng vào walkthrough.md**
