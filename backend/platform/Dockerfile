# syntax=docker/dockerfile:1
# Control-plane API (FastAPI). Chứa dbt-core chỉ để static validation (dbt parse) và
# trích xuất lineage — pipeline ELT thực sự chỉ chạy trên Airflow worker.
FROM python:3.13.15-slim-bookworm AS platform-api

# Runtime chạy non-root bằng user cố định `platform`; không cần shell privilege drop.
RUN apt-get update \
    && apt-get upgrade -y \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# uid/gid cố định (không trùng uid 50000 của Airflow) — chỉ cần khác 0 (root); worker đọc
# file platform-api ghi ra qua "other" permission bits (mode mặc định 644/755 từ umask),
# không cần khớp uid/gid với worker.
RUN groupadd -g 10001 platform \
    && useradd -u 10001 -g platform -M -s /usr/sbin/nologin platform

WORKDIR /srv
COPY backend/platform/requirements.txt .
# Remove vulnerable packages shipped by the Python base image first. This emits
# whiteouts so scanners do not retain stale lower-layer metadata after upgrade.
RUN pip uninstall -y msgpack setuptools 2>/dev/null || true \
    && pip install --no-cache-dir -r requirements.txt \
    && rm -rf /usr/local/lib/python3.13/site-packages/pip \
              /usr/local/lib/python3.13/site-packages/pip-*.dist-info \
              /usr/local/bin/pip /usr/local/bin/pip3 /usr/local/bin/pip3.13

# Cấu hình dummy profiles.yml cho dbt parse static validation
RUN mkdir -p /opt/dbt-parse
COPY backend/dbt/profiles.yml.example /opt/dbt-parse/profiles.yml

COPY backend/platform/app ./app
COPY backend/platform/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh && chown -R platform:platform /srv /opt/dbt-parse
RUN mkdir -p /opt/platform/workspace /opt/landing \
    && chown -R platform:platform /opt/platform /opt/landing

EXPOSE 8000
USER platform
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
