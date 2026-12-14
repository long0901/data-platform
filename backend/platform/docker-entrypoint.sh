#!/bin/sh
# Non-root runtime (Architecture §11).  The bind-mounted workspace must already be
# writable by uid 10001; refusing an unsafe mount is preferable to starting and
# failing later on the first plan/apply request.
set -e

WORKSPACE_DIR="${PLATFORM_WORKSPACE_DIR:-/opt/platform/workspace}"
mkdir -p "$WORKSPACE_DIR"
# A root invocation remains supported for administrative images, but the normal
# platform image is non-root and therefore skips ownership mutation entirely.
if [ "$(id -u)" -eq 0 ]; then
    chown -R platform:platform "$WORKSPACE_DIR"
fi

# $WORKSPACE_DIR/runs = nơi dbt ghi --target-path của từng dag run: airflow-worker
# (uid 50000, gid 0) GHI, platform-api (uid platform) ĐỌC run_results.json từ đó
# (xem dag_compiler.make_dbt_callable và api.dag_run_dbt_results).
# Trước đây target-path nằm ở /tmp trên worker nên API không đọc được, phải bắt task in
# marker "DBT_RESULTS:" ra stdout rồi kéo toàn bộ log về quét ngược.
# KHÔNG dùng chmod 777: đặt group = root (đúng gid của worker) + setgid để mọi thư mục
# con thừa kế group, đủ cho 2 container ghi/đọc mà không mở quyền cho mọi user.
# Phải chạy SAU chown -R ở trên, nếu không sẽ bị ghi đè lại thành platform:platform.
# Phải chạy SAU `chown -R platform:platform` ở trên và phải ĐỆ QUY: lệnh chown đó chạy
# mỗi lần container start và sẽ set lại group của runs/<dag_id>/ thành platform, khiến
# tiến trình chạy task (uid khác, gid 0) rơi vào quyền "other" (r-x) và mất quyền ghi.
# Triệu chứng nếu quên: dbt_build fail sau ~0.1s với
#   PermissionError: [Errno 13] .../workspace/runs/<dag_id>/<run_id>
RUNS_DIR="$WORKSPACE_DIR/runs"
mkdir -p "$RUNS_DIR"
if [ "$(id -u)" -eq 0 ]; then
    chown -R platform:root "$RUNS_DIR"
    find "$RUNS_DIR" -type d -exec chmod 2775 {} +
    find "$RUNS_DIR" -type f -exec chmod 664 {} +
elif [ ! -w "$WORKSPACE_DIR" ] || [ ! -w "$RUNS_DIR" ]; then
    echo "FATAL: non-root platform user cannot write '$WORKSPACE_DIR' or '$RUNS_DIR'." >&2
    echo "       Fix bind-mount ownership/permissions on the host." >&2
    exit 1
fi

LANDING_DIR="${PLATFORM_LANDING_DIR:-/opt/landing}"
mkdir -p "$LANDING_DIR"
if [ "$(id -u)" -eq 0 ]; then
    chmod 777 "$LANDING_DIR"
elif [ ! -w "$LANDING_DIR" ]; then
    echo "FATAL: non-root platform user cannot write '$LANDING_DIR'." >&2
    exit 1
fi

exec "$@"
