# Hướng Dẫn Quản Trị Tài Nguyên Hai Tầng Cho Observability Stack

Tài liệu hướng dẫn quản trị tài nguyên linh hoạt cho bộ ba **Prometheus, Loki, Grafana và Alloy**, tách biệt rõ giữa giới hạn từng container và trần máy ảo WSL2.

---

## 1. Mô Hình Quản Trị Hai Tầng (Two-Tier Architecture)

```text
┌────────────────────────────────────────────────────────────────────────┐
│ TẦNG 2: WSL2 VM CEILING (Chỉ áp dụng máy Windows / WSL2)               │
│ File: %UserProfile%\.wslconfig                                         │
│ Ví dụ: memory=8GB, processors=4                                        │
│ -> Trần cứng bảo vệ máy tính chủ Windows không bị tràn RAM.            │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│ TẦNG 1: DOCKER SERVICE LIMITS (Áp dụng theo từng server/máy)           │
│ File: .env.monitoring (tạo từ monitoring.env.example)                   │
│ Quota: PROMETHEUS_MEM_LIMIT=512m, LOKI_MEM_LIMIT=384m, etc.           │
│ -> Điều chỉnh giới hạn mềm/cứng cho từng container mà không sửa code.  │
└────────────────────────────────────────────────────────────────────────┘
```

> [!NOTE]
> Trên Linux Server thật (Production Ubuntu/Debian), chỉ cần cấu hình **Tầng 1** qua `.env.monitoring`. Tầng 2 chỉ dành riêng cho môi trường phát triển trên Windows/WSL2.

---

## 2. Hướng Dẫn Tầng 1: Cấu Hình Quota Container Bằng `.env.monitoring`

### Bước 1: Sao chép file cấu hình mẫu
```bash
cp monitoring.env.example .env.monitoring
```

### Bước 2: Tinh chỉnh theo dung lượng RAM của máy chủ

#### A. Cấu hình Dev Laptop / WSL2 (RAM 8 GB – 16 GB) — Tổng monitoring ~1.0 GB:
```dotenv
PROMETHEUS_MEM_LIMIT=512m
PROMETHEUS_CPUS=0.50
LOKI_MEM_LIMIT=384m
LOKI_CPUS=0.35
GRAFANA_MEM_LIMIT=256m
ALLOY_MEM_LIMIT=128m
```

#### B. Cấu hình Production Server (RAM 32 GB trở lên):
```dotenv
PROMETHEUS_MEM_LIMIT=2048m
PROMETHEUS_CPUS=1.00
LOKI_MEM_LIMIT=1536m
LOKI_CPUS=1.00
GRAFANA_MEM_LIMIT=512m
ALLOY_MEM_LIMIT=256m
```

### Bước 3: Khởi động stack kèm file quota
```bash
# Khởi động lần đầu
docker compose --env-file .env.monitoring --profile monitoring up -d

# Áp dụng ngay lập tức khi thay đổi thông số RAM
docker compose --env-file .env.monitoring --profile monitoring up -d --force-recreate
```

### Bước 4: Kiểm tra quota thực tế đang áp dụng
```bash
docker stats --no-stream archetype-dp-prometheus archetype-dp-loki archetype-dp-grafana archetype-dp-alloy
```

---

## 3. Hướng Dẫn Tầng 2: Cấu Hình Trần Cho WSL2 (Chỉ Máy Windows)

Trên Windows, mở PowerShell hoặc Notepad để chỉnh sửa file:
`C:\Users\<Tên_User>\.wslconfig`

```ini
[wsl2]
# Giới hạn tối đa 8GB RAM hoặc 50% RAM máy thật
memory=8GB

# Giới hạn số core CPU cho Linux VM
processors=4

# Thu hồi RAM khi Linux không sử dụng
autoMemoryReclaim=gradual

# Dung lượng swap
swap=4GB
```

Khởi động lại WSL2 trên Windows PowerShell để áp dụng:
```powershell
wsl --shutdown
```
