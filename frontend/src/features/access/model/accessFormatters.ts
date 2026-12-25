export function getAccessErrorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Unable to verify database access posture.";
}
