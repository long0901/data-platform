#!/bin/bash
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR" || exit 1

echo "Stopping Archetype Mock Data Sources..."
docker compose down

echo "Mock Data Sources stopped."
