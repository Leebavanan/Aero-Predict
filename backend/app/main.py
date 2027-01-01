"""FastAPI application for AeroPredict AI.

Run locally from the backend directory:
    python -m uvicorn app.main:app --reload --port 8000

API documentation is available at /api/docs. If a production frontend build
exists in ../frontend/dist, the same server also serves the single-page app.
"""
from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

from . import __version__
from .config import DISCLAIMER, FRONTEND_DIST_DIR, SENSOR_IDS
from .schemas import ScenarioRequest, TwinRunRequest
from .service import (
    AeroPredictService,
    ArtifactsUnavailableError,
    EngineNotFoundError,
    InvalidQueryError,
    parse_status_filter,
)

DESCRIPTION = (
    "Decision-support API for aircraft engine health monitoring, anomaly detection and "
    "Remaining Useful Life (RUL) estimation, trained on NASA C-MAPSS FD001."
)


def _build_router(service: AeroPredictService) -> APIRouter:
    router = APIRouter(prefix="/api", tags=["AeroPredict"])

    @router.get("/health", summary="Service and artifact health")
    def health() -> JSONResponse:
        payload, ready = service.health()
        return JSONResponse(status_code=200 if ready else 503, content=payload)

    @router.get("/overview", summary="Fleet overview, KPIs, alerts and engine summaries")
    def overview() -> dict[str, Any]:
        return service.overview()

    @router.get("/engines", summary="Search, filter, sort and page the fleet")
    def list_engines(
        search: str | None = Query(default=None, max_length=64, description="Engine ID, registration, base or status"),
        status: str | None = Query(default=None, description="Comma-separated statuses: critical,warning,monitor,healthy"),
        sort: Literal["priority", "rul", "health", "anomaly", "cycles", "engine", "registration"] = Query(default="priority"),
        order: Literal["asc", "desc"] = Query(default="desc"),
        page: int = Query(default=1, ge=1),
        page_size: int = Query(default=20, ge=1, le=100),
    ) -> dict[str, Any]:
        try:
            statuses = parse_status_filter(status)
            return service.list_engines(
                search=search,
                statuses=statuses,
                sort=sort,
                order=order,
                page=page,
                page_size=page_size,
            )
        except InvalidQueryError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @router.get("/engines/{engine_id}", summary="Engine detail, histories, drivers and recommendation")
    def get_engine(engine_id: str) -> dict[str, Any]:
        return service.get_engine(engine_id)

    @router.get("/maintenance", summary="Priority-ranked maintenance queue")
    def maintenance(
        status: str | None = Query(default=None, description="Comma-separated statuses"),
        max_rul: float | None = Query(default=None, ge=0, le=125, description="Only engines with predicted RUL at or below this value"),
        min_priority: float = Query(default=0.0, ge=0, le=100, description="Minimum priority index"),
        limit: int = Query(default=100, ge=1, le=100),
    ) -> dict[str, Any]:
        try:
            statuses = parse_status_filter(status)
            return service.maintenance_queue(
                statuses=statuses,
                max_rul=max_rul,
                min_priority=min_priority,
                limit=limit,
            )
        except InvalidQueryError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @router.get("/model", summary="Model evaluation, candidate comparison, importance and limitations")
    def model_insights() -> dict[str, Any]:
        return service.model_insights()

    @router.post("/scenario", summary="What-if sensitivity analysis using the saved RUL model")
    def scenario(payload: ScenarioRequest) -> dict[str, Any]:
        try:
            return service.scenario(
                engine_id=payload.engine_id,
                adjustments=payload.adjustments,
                window_cycles=payload.window_cycles,
            )
        except InvalidQueryError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @router.get("/twin/options", summary="Digital twin parameter limits, faults and metadata")
    def twin_options() -> dict[str, Any]:
        return service.twin_config()

    @router.post("/twin/run", summary="Run a data-driven, cycle-by-cycle digital twin simulation")
    def twin_run(payload: TwinRunRequest) -> dict[str, Any]:
        injection = payload.injection.model_dump() if payload.injection is not None else None
        try:
            return service.run_twin(
                engine_id=payload.engine_id,
                horizon_cycles=payload.horizon_cycles,
                degradation_rate=payload.degradation_rate,
                noise_scale=payload.noise_scale,
                injection=injection,
            )
        except InvalidQueryError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    return router


def create_app(service: AeroPredictService | None = None) -> FastAPI:
    svc = service or AeroPredictService()
    app = FastAPI(
        title="AeroPredict AI API",
        version=__version__,
        description=DESCRIPTION,
        docs_url="/api/docs",
        redoc_url="/api/redoc",
        openapi_url="/api/openapi.json",
    )
    app.state.service = svc

    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(EngineNotFoundError)
    async def engine_not_found_handler(_: Request, exc: EngineNotFoundError) -> JSONResponse:
        return JSONResponse(status_code=404, content={"detail": str(exc)})

    @app.exception_handler(ArtifactsUnavailableError)
    async def artifacts_unavailable_handler(_: Request, exc: ArtifactsUnavailableError) -> JSONResponse:
        return JSONResponse(status_code=503, content={"detail": str(exc)})

    @app.exception_handler(InvalidQueryError)
    async def invalid_query_handler(_: Request, exc: InvalidQueryError) -> JSONResponse:
        return JSONResponse(status_code=422, content={"detail": str(exc)})

    app.include_router(_build_router(svc))

    @app.get("/api", include_in_schema=False)
    @app.get("/api/{path:path}", include_in_schema=False)
    def api_not_found(path: str = "") -> JSONResponse:
        return JSONResponse(status_code=404, content={"detail": "API endpoint not found."})

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_frontend(full_path: str) -> FileResponse:
        dist = FRONTEND_DIST_DIR.resolve()
        index = dist / "index.html"
        if not index.is_file():
            raise HTTPException(
                status_code=404,
                detail="Frontend build not found. Build the frontend in ./frontend, or run the Vite dev server.",
            )
        requested = (dist / full_path).resolve()
        if requested.is_file() and (dist == requested or dist in requested.parents):
            return FileResponse(requested)
        return FileResponse(index)

    @app.get("/api-info", include_in_schema=False)
    def api_info() -> dict[str, Any]:
        return {
            "service": "AeroPredict AI API",
            "version": __version__,
            "sensors": SENSOR_IDS,
            "disclaimer": DISCLAIMER,
            "docs": "/api/docs",
        }

    return app


app = create_app()
