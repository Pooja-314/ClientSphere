import pytest
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health_and_readiness():
    h = client.get("/health")
    assert h.status_code == 200
    assert h.json()["status"] == "ok"

    r = client.get("/ready")
    assert r.status_code == 200
    assert r.json()["status"] == "ready"


def test_csv_lead_processing_normalization_dedup_scoring_and_idempotency():
    csv_text = "\n".join(
        [
            "first_name,last_name,email,phone,company_name,job_title,source,estimated_value",
            "Elena,Rostova,ELENA.ROSTOVA@aethercloud.io,+1 (415) 555-0301,AetherCloud,VP of Engineering,demo_request,185000",
            "Elena,Rostova,elena.rostova@aethercloud.io,+1-415-555-0301,AetherCloud,VP of Engineering,event,185000",
            ",InvalidRow,not-an-email,123,BadCo,Analyst,website,-10",
        ]
    )
    payload = {
        "organization_id": "org-acme",
        "file_name": "leads.csv",
        "csv_text": csv_text,
        "idempotency_key": "pytest-csv-001",
    }
    res = client.post("/api/v1/leads/process-csv", json=payload)
    assert res.status_code == 200
    data = res.json()
    assert data["total_rows"] == 3
    assert data["valid_rows"] == 1
    assert data["duplicate_rows"] == 1
    assert data["error_rows"] == 1
    assert data["idempotent_replay"] is False
    valid_row = [r for r in data["rows"] if r["status"] == "valid"][0]
    assert valid_row["normalized_email"] == "elena.rostova@aethercloud.io"
    assert valid_row["score"] >= 80
    assert len(valid_row["score_factors"]) >= 4

    # Idempotent retry
    replay = client.post("/api/v1/leads/process-csv", json=payload)
    assert replay.status_code == 200
    assert replay.json()["idempotent_replay"] is True


def test_csv_empty_and_missing_headers():
    res = client.post(
        "/api/v1/leads/process-csv",
        json={"organization_id": "org-acme", "csv_text": "", "idempotency_key": "empty-1"},
    )
    assert res.status_code == 400


def test_sales_intelligence_formulas_and_edge_cases():
    payload = {
        "organization_id": "org-acme",
        "avg_sales_cycle_days": 30,
        "historical_realization_factor": 0.90,
        "opportunities": [
            {"id": "1", "name": "Deal A", "amount": 200000, "probability": 80, "status": "open", "stage_code": "negotiation", "age_days": 20, "activities_count": 5, "has_executive_sponsor": True},
            {"id": "2", "name": "Deal B", "amount": 100000, "probability": 50, "status": "open", "stage_code": "proposal", "age_days": 65, "activities_count": 1, "has_executive_sponsor": False},
            {"id": "3", "name": "Won Deal", "amount": 300000, "probability": 100, "status": "won", "stage_code": "closed_won", "age_days": 25},
            {"id": "4", "name": "Lost Deal", "amount": 100000, "probability": 0, "status": "lost", "stage_code": "closed_lost", "age_days": 40},
        ],
        "stages": [
            {"stage_code": "qualification", "stage_name": "Qualification", "entered_count": 10, "advanced_count": 6, "total_value": 500000, "default_probability": 15},
        ],
    }
    res = client.post("/api/v1/intelligence/analyze", json=payload)
    assert res.status_code == 200
    data = res.json()

    # Actual won = 300,000; Weighted open = 200k*0.8 + 100k*0.5 = 210,000; Predicted open = 210k*0.9 = 189,000
    assert data["revenue_summary"]["actual_closed_revenue"] == 300000.0
    assert data["revenue_summary"]["weighted_pipeline_value"] == 210000.0
    assert data["revenue_summary"]["predicted_open_revenue"] == 189000.0
    assert data["revenue_summary"]["predicted_total_revenue"] == 489000.0

    # Win rate = 1 / (1 + 1) = 0.5; Avg deal = 300,000; Open opps = 2; Velocity/day = (2 * 300000 * 0.5) / 30 = 10,000
    assert data["velocity"]["win_rate"] == 0.5
    assert data["velocity"]["sales_velocity_per_day"] == 10000.0
    assert data["pipeline_conversion"][0]["conversion_rate"] == 0.6


def test_ai_knowledge_pipeline_chunking_and_idempotency():
    content = " ".join([f"enterprise_word_{i}" for i in range(150)])
    payload = {
        "organization_id": "org-acme",
        "document_id": "doc-1",
        "title": "Enterprise Playbook",
        "content": content,
        "chunk_size_words": 60,
        "overlap_words": 10,
        "idempotency_key": "pipe-001",
    }
    res = client.post("/api/v1/ai/pipeline/ingest", json=payload)
    assert res.status_code == 200
    data = res.json()
    assert data["chunk_count"] >= 3
    assert len(data["chunks"][0]["embedding"]) == 32
    assert data["idempotent_replay"] is False

    replay = client.post("/api/v1/ai/pipeline/ingest", json=payload)
    assert replay.status_code == 200
    assert replay.json()["idempotent_replay"] is True
