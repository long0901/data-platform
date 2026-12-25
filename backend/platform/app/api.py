"""Root `/api` router aggregator — mounts all domain routers under shared `check_token` dependency."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app.core.security import check_token
from app.routers.access_router import router as access_router
from app.routers.connections_router import router as connections_router
from app.routers.dbt_router import router as dbt_router
from app.routers.health_router import router as health_router
from app.routers.landing_router import router as landing_router
from app.routers.pg_catalog_router import router as pg_catalog_router
from app.routers.pipelines_router import router as pipelines_router
from app.routers.workspace_router import router as workspace_router

router = APIRouter(prefix="/api", dependencies=[Depends(check_token)])

router.include_router(health_router)
router.include_router(workspace_router)
router.include_router(dbt_router)
router.include_router(pipelines_router)
router.include_router(connections_router)
router.include_router(pg_catalog_router)
router.include_router(landing_router)
router.include_router(access_router)
