#!/usr/bin/env bash
#
# scripts/run-ui-verify.sh
#
# OS-level watchdog runner for Playwright & UI verification scripts.
# Enforces pre-flight zombie process cleanup and a hard timeout (default 60s)
# to prevent tasks from hanging indefinitely in Antigravity.
#

set -uo pipefail

TIMEOUT_LIMIT="${TIMEOUT_LIMIT:-60s}"
KILL_AFTER="${KILL_AFTER:-5s}"

SCRIPT_PATH="${1:-}"

if [[ -z "$SCRIPT_PATH" ]]; then
  echo "Usage: $0 <path_to_script.mjs> [args...]"
  exit 1
fi

echo "🛡️  [UI Watchdog] Starting Playwright execution guardrail..."
echo "🛡️  Target script: $SCRIPT_PATH"
echo "🛡️  OS Hard Timeout: $TIMEOUT_LIMIT (kill after $KILL_AFTER)"

# Pre-flight: Clean up lingering zombie chromium or playwright drivers
echo "🧹 [UI Watchdog] Running pre-flight cleanup for orphan Playwright / Chrome drivers..."
pkill -9 -f "chrome-linux64/chrome" 2>/dev/null || true
pkill -9 -f "run-driver" 2>/dev/null || true

# Execute with OS-level timeout
timeout --preserve-status --kill-after="$KILL_AFTER" "$TIMEOUT_LIMIT" node "$@"
EXIT_CODE=$?

if [[ $EXIT_CODE -eq 124 ]]; then
  echo ""
  echo "❌ [UI Watchdog TIMEOUT]: Script execution exceeded $TIMEOUT_LIMIT!"
  echo "⚠️  The OS-level watchdog terminated the process to prevent Antigravity from hanging indefinitely."
  echo "🧹 Cleaning up any dangling browser processes..."
  pkill -9 -f "chrome-linux64/chrome" 2>/dev/null || true
  pkill -9 -f "run-driver" 2>/dev/null || true
  exit 124
fi

if [[ $EXIT_CODE -eq 0 ]]; then
  echo "✅ [UI Watchdog] Script completed cleanly with exit code 0."
else
  echo "⚠️  [UI Watchdog] Script failed with exit code $EXIT_CODE."
fi

exit $EXIT_CODE
