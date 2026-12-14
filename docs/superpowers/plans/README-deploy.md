# Vận hành & Triển khai Stack Duy nhất (Phase 1)

## 1. Khởi động & Deploy

Toàn bộ hệ thống (PostgreSQL, Redis, Airflow, Platform API, Platform Web) chạy chung trong 1 file `docker-compose.yml` duy nhất:

```bash
cp .env.example .env                       # điền secrets
cp platform-connections.env.example platform-connections.env  # nếu có connections ngoài
docker compose up -d --build               # build và chạy ngầm toàn bộ
docker compose ps                          # kiểm tra trạng thái healthy của các service
```

## 2. Quy trình Cập nhật & Rollback

- **Deploy code mới**:
  ```bash
  git pull
  docker compose up -d --build
  ```
- **Rollback code**:
  ```bash
  git revert <commit-loi>
  docker compose up -d --build
  ```
- **Rollback Declarative Bundle (không đụng code)**:
  ```bash
  curl -s -X POST -H "X-API-Token: $PLATFORM_API_TOKEN" \
       http://localhost:8010/api/rollback/<apply_id_cu>
  ```
  Hoặc truy cập trực tiếp Web UI tại [http://localhost:3010/workspace](http://localhost:3010/workspace) $\rightarrow$ Lịch sử Apply/Rollback $\rightarrow$ Rollback.

## 3. Khôi phục khi symlink `workspace/current` bị gián đoạn

```bash
ls -la workspace/versions/ | tail -5          # tìm apply_id gần nhất có manifest.json
ls workspace/versions/<apply_id>/manifest.json # xác nhận version hoàn chỉnh
ln -sfn "versions/<apply_id>" workspace/current
docker compose restart airflow-dag-processor
```

## 4. Backup định kỳ

- **Dữ liệu DWH & Metadata**: Chạy `bash scripts/backup_pg.sh` (sao lưu Postgres vào `backups/`).
- **Workspace Bundle**: Sao lưu thư mục `workspace/`:
  ```bash
  tar czf workspace-backup-$(date +%Y%m%d).tar.gz workspace/
  ```
- **dlt Cursor State**: Sao lưu named volume `archetype-dp_dlt_state`:
  ```bash
  docker run --rm -v archetype-dp_dlt_state:/src -v $(pwd):/dst alpine tar czf /dst/dlt-state-backup.tar.gz -C /src .
  ```
