#!/bin/bash
set -e

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

echo "=========================================="
echo "Starting Archetype Mock Data Sources..."
echo "=========================================="

# Ensure network exists if main compose isn't up
if ! docker network inspect archetype-dp_airflow-net >/dev/null 2>&1; then
    echo "Creating docker network archetype-dp_airflow-net..."
    docker network create archetype-dp_airflow-net
fi

# Ensure .env file exists
if [ ! -f .env ]; then
    echo "Creating mock_sources/.env from .env.example..."
    cp .env.example .env
fi

docker compose up -d

echo "Waiting for mock database containers to become healthy..."
docker compose ps

echo ""
echo "Mock Databases are running:"
echo "  - MySQL:      localhost:3306  (DB: analytics, User: dataplatform / 123456)"
echo "  - MS SQL:     localhost:1433  (DB: analytics, User: sa / Archetype123!)"
echo "  - PostgreSQL: localhost:25432 (DB: dwh, User: platform_user / platform)"
echo "=========================================="
