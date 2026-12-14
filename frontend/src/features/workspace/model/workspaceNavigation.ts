export type WorkspaceTab = "overview" | "history";

export type WorkspaceNavigationState = {
  tab: WorkspaceTab;
  file: string | null;
};

export function parseWorkspaceSearch(params: URLSearchParams): WorkspaceNavigationState {
  const tab = params.get("tab") === "history" ? "history" : "overview";
  const file = params.get("file");
  return { tab, file: file || null };
}

export function buildWorkspaceSearch(state: WorkspaceNavigationState): string {
  const params = new URLSearchParams({ tab: state.tab });
  if (state.file) params.set("file", state.file);
  return `?${params.toString()}`;
}

export function requiresDiscardConfirmation(content: string, originalContent: string, currentFile: string | null): boolean {
  return Boolean(currentFile && content !== originalContent);
}
