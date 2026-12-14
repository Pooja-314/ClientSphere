import logging
import time
import uuid
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from app.schemas.contracts import AnalyticsRequest, CsvImportRequest, KnowledgeIngestRequest
from app.services.lead_processor import process_lead_csv
from app.services.sales_intelligence import compute_sales_intelligence
from app.services.ai_data_pipeline import run_knowledge_pipeline

logging.basicConfig(level=logging.INFO, format='{"ts":"%(asctime)s","level":"%(levelname)s","msg":"%(message)s"}')
logger = logging.getLogger("clientsphere.intelligence")

app = FastAPI(
    title="ClientSphere Lead Processing & Sales Intelligence Service",
    version="1.0.0",
    description="Python FastAPI service for CSV lead ingestion, deduplication, explainable scoring, sales analytics, baseline forecasting, and AI knowledge pipeline.",
)


@app.middleware("http")
async def correlation_and_timing(request: Request, call_next):
    corr_id = request.headers.get("x-correlation-id") or str(uuid.uuid4())
    start = time.perf_counter()
    response = await call_next(request)
    elapsed_ms = round((time.perf_counter() - start) * 1000, 2)
    response.headers["X-Correlation-Id"] = corr_id
    response.headers["X-Process-Time-Ms"] = str(elapsed_ms)
    return response


@app.get("/health")
async def health():
    return {"status": "ok", "service": "clientsphere-intelligence"}


@app.get("/ready")
async def ready():
    return {"status": "ready", "service": "clientsphere-intelligence"}


@app.post("/api/v1/leads/process-csv")
async def api_process_csv(req: CsvImportRequest):
    try:
        return process_lead_csv(req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/v1/intelligence/analyze")
async def api_analyze_sales(req: AnalyticsRequest):
    return compute_sales_intelligence(req)


@app.post("/api/v1/ai/pipeline/ingest")
async def api_ingest_knowledge(req: KnowledgeIngestRequest):
    try:
        return run_knowledge_pipeline(req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.exception_handler(Exception)
async def safe_error_handler(_request: Request, exc: Exception):
    logger.error("Unhandled intelligence error: %s", type(exc).__name__)
    return JSONResponse(status_code=500, content={"error": "Internal intelligence service error"})
