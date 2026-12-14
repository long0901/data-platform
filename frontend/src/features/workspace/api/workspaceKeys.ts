export const workspaceKeys = {
  tree: () => ["workspace", "tree"] as const,
  file: (path: string | null) => ["workspace", "file", path] as const,
  history: () => ["workspace", "history"] as const,
};
