#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

project=archetype-workspace-e2e
compose=(docker compose -p "$project" -f docker-compose.workspace-e2e.yml)
playwright_pid=""
production_snapshot_ready=""
production_apply_before=""
e2e_api_url="http://127.0.0.1:8110"
e2e_web_url="http://127.0.0.1:3110"
production_tree_url="http://127.0.0.1:3010/api/workspace/tree"
expected_e2e_marker="workspace-e2e"
e2e_api_token="${WORKSPACE_E2E_API_TOKEN:-$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')}"
export WORKSPACE_E2E_API_TOKEN="$e2e_api_token"

if [[ "$e2e_api_url" != "http://127.0.0.1:8110" || "$e2e_web_url" != "http://127.0.0.1:3110" ]]; then
  echo "Refusing unsafe Workspace E2E targets: web=$e2e_web_url api=$e2e_api_url" >&2
  exit 1
fi

read_production_active_apply_id() {
  curl --fail --silent --show-error --max-time 10 "$production_tree_url" |
    python3 -c 'import json, sys
data = json.load(sys.stdin)
value = data.get("active_apply_id")
if value is not None and not isinstance(value, str):
    raise SystemExit("active_apply_id must be a string or null")
print("__NONE__" if value is None else value)'
}

cleanup() {
  if [[ -n "$playwright_pid" ]] && kill -0 "$playwright_pid" 2>/dev/null; then
    kill -TERM -- "-$playwright_pid" 2>/dev/null || true
    wait "$playwright_pid" 2>/dev/null || true
  fi
  playwright_pid=""
  "${compose[@]}" down --volumes --remove-orphans || true
}

# The handler is invoked indirectly by the EXIT trap below.
# shellcheck disable=SC2329
on_exit() {
  status=$?
  trap - EXIT INT TERM
  cleanup

  if [[ -n "$production_snapshot_ready" ]]; then
    production_apply_after=""
    if ! production_apply_after="$(read_production_active_apply_id)"; then
      echo "Isolation guard failed: cannot read production active_apply_id after E2E" >&2
      status=1
    elif [[ "$production_apply_after" != "$production_apply_before" ]]; then
      echo "Isolation guard failed: production active_apply_id changed: before=$production_apply_before after=$production_apply_after" >&2
      status=1
    else
      echo "Isolation guard: production active_apply_id unchanged ($production_apply_after)"
    fi
  fi

  exit "$status"
}
trap on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

quality_mode="${WORKSPACE_E2E_QUALITY_MODE:-0}"
if [[ "$quality_mode" != "1" ]]; then
  if ! production_apply_before="$(read_production_active_apply_id)"; then
    echo "Isolation guard failed: cannot read production active_apply_id before E2E from $production_tree_url" >&2
    exit 1
  fi
  production_snapshot_ready=1
  echo "Isolation guard: production active_apply_id before E2E is $production_apply_before"
fi

cleanup
if [[ "${WORKSPACE_E2E_SKIP_BUILD:-}" == "1" ]]; then
  "${compose[@]}" up -d
else
  "${compose[@]}" up -d --build
fi

for ((attempt = 1; attempt <= 90; attempt++)); do
  if health_json="$(curl --fail --silent --show-error \
    --header "X-API-Token: $e2e_api_token" \
    "$e2e_api_url/api/health")"; then
    instance_marker="$(printf '%s' "$health_json" | python3 -c 'import json, sys; print(json.load(sys.stdin).get("instance_marker") or "")')"
    if [[ "$instance_marker" != "$expected_e2e_marker" ]]; then
      echo "Isolation guard failed: expected E2E marker '$expected_e2e_marker', got '${instance_marker:-<empty>}' from $e2e_api_url" >&2
      exit 1
    fi

    run_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
    export WORKSPACE_E2E_ARTIFACT_DIR="$repo_root/artifacts/e2e/workspace/${run_stamp}-$$"
    export WORKSPACE_E2E_WEB_URL="$e2e_web_url"
    mkdir -p "$WORKSPACE_E2E_ARTIFACT_DIR"
    echo "Workspace E2E artifacts: $WORKSPACE_E2E_ARTIFACT_DIR"

    # Single quotes defer $1/$@ expansion to the child shell.
    # shellcheck disable=SC2016
    setsid bash -c 'cd "$1"; shift; exec npx playwright test -c playwright.workspace.config.ts "$@"' \
      bash "$repo_root/frontend" "$@" &
    playwright_pid=$!
    if wait "$playwright_pid"; then
      status=0
    else
      status=$?
    fi
    playwright_pid=""
    exit "$status"
  fi
  sleep 1
done

"${compose[@]}" logs --no-color
echo "Timed out waiting for isolated E2E API health on http://127.0.0.1:8110/api/health" >&2
exit 1
