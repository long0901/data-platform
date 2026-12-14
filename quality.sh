#!/usr/bin/env bash
set -Eeuo pipefail

repo_root="$(git rev-parse --show-toplevel)"
log_dir="$repo_root/.quality/artifacts"
log_file="$log_dir/quality.log"
mkdir -p "$log_dir"

if [[ "${1:-}" == "--clean" ]]; then
    python3 -u "$repo_root/.quality/gate.py" clean
    exit 0
fi

set +e
python3 -u "$repo_root/.quality/gate.py" run \
  --commit HEAD \
  --working-tree \
  --auto-runtime \
  --reuse-runtime \
  --phases all \
  "$@"
status=$?
set -e

if (( status == 0 )); then
    printf '\nQuality gate passed. Summary log: %s\n' "$log_file"
else
    printf '\nQuality gate FAILED (exit %d). Diagnostic log: %s\n' "$status" "$log_file" >&2
fi
exit "$status"

