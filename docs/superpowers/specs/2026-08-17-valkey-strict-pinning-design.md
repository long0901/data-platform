# Design Spec: Strict Version Pinning for Valkey (valkey/valkey:8.1.9)

## 1. Context & Motivation

Theo quy định kiến trúc mục 7 trong `AGENTS.md`: *"không dùng wildcard, không tự nâng"*. Tag `valkey/valkey:8` là floating major tag, có thể trôi phiên bản khi chạy `docker compose pull` ở các môi trường khác nhau trong tương lai.

Spec này thiết lập việc ghim cứng phiên bản cụ thể đã được kiểm chứng thực tế trong container: **`valkey/valkey:8.1.9`**. Đồng thời giữ nguyên kiến trúc Celery Result Backend trên Valkey để đảm bảo hiệu năng tối ưu.

---

## 2. Detailed Technical Design

### 2.1. File `docker-compose.yml`
Cập nhật image của service `redis` sang tag chính xác:
```yaml
  redis:
    image: valkey/valkey:8.1.9
    <<: *default-logging
    command: ["sh", "-c", 'exec valkey-server --requirepass "$$REDIS_PASSWORD"']
    environment:
      REDIS_PASSWORD: ${REDIS_PASSWORD:?REDIS_PASSWORD required in .env}
    healthcheck:
      test: ["CMD-SHELL", 'VALKEYCLI_AUTH="$$REDIS_PASSWORD" valkey-cli ping | grep -q PONG || valkey-cli -a "$$REDIS_PASSWORD" ping | grep -q PONG']
      interval: 10s
      timeout: 5s
      retries: 10
    networks:
      - airflow-net
    restart: unless-stopped
```

### 2.2. File `AGENTS.md`
Cập nhật dòng version pin:
```markdown
`postgres:18`, `valkey:8.1.9` (BSD-3), `apache/airflow:3.3.0`, `dlt[postgres]==1.29.1`, `dbt-core==1.11.12`, `dbt-postgres==1.11.0`. Đổi dependency phải qua CI validate.
```

### 2.3. File `SECURITY.md`
Cập nhật checklist:
```markdown
- [x] Image pin version: postgres:18, valkey:8.1.9, apache/airflow:3.3.0
```

---

## 3. Verification Plan

1. Khởi động lại container: `docker compose up -d redis`.
2. Kiểm tra container image tag và trạng thái: `docker ps --filter "name=redis"`.
3. Xác nhận Celery worker vẫn kết nối bình thường: `docker exec archetype-dp-airflow-worker-1 airflow celery list-workers`.
