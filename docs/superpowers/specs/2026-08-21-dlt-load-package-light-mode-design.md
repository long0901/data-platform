# Design Spec: Light Mode Styling for dlt Load Package Detail Modal

## Goal
Update the Native dlt Log viewer in `LoadPackageDetailModal.tsx` from dark background terminal styling to clean Light Mode styling consistent with Archetype's design system.

## Changes
1. **Modal Tab 3 ("Native dlt Log")**:
   - Replace dark styles `bg-slate-950 text-emerald-400 border-slate-800` with light styles `bg-surface-subtle border border-border text-text-primary`.
   - Ensure clean readability with `font-mono text-xs leading-relaxed overflow-x-auto max-h-[360px] whitespace-pre`.
   - Maintain the Copy Log button and header.

2. **Verification**:
   - Run Next.js build.
   - Rebuild/restart `platform-web` container.
   - Run automated browser test using Puppeteer to capture Tab 3 in Light Mode.
