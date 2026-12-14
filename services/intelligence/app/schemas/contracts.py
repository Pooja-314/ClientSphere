from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class LeadScoringWeights(BaseModel):
    base_score: int = Field(default=10, ge=0, le=50)
    business_email: int = Field(default=18, ge=0, le=40)
    phone_present: int = Field(default=10, ge=0, le=30)
    company_present: int = Field(default=12, ge=0, le=30)
    executive_title: int = Field(default=20, ge=0, le=40)
    high_intent_source: int = Field(default=15, ge=0, le=30)
    enterprise_value_bonus: int = Field(default=15, ge=0, le=30)


class CsvImportRequest(BaseModel):
    organization_id: str
    file_name: str = "leads.csv"
    csv_text: str
    idempotency_key: Optional[str] = None
    existing_emails: List[str] = Field(default_factory=list)
    existing_phones: List[str] = Field(default_factory=list)
    weights: LeadScoringWeights = Field(default_factory=LeadScoringWeights)


class ScoreFactor(BaseModel):
    factor: str
    points: int
    reason: str


class ProcessedLeadRow(BaseModel):
    row_number: int
    status: str  # valid | duplicate | error
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    normalized_name: Optional[str] = None
    email: Optional[str] = None
    normalized_email: Optional[str] = None
    phone: Optional[str] = None
    normalized_phone: Optional[str] = None
    company_name: Optional[str] = None
    normalized_domain: Optional[str] = None
    job_title: Optional[str] = None
    source: str = "csv_import"
    estimated_value: Optional[float] = None
    score: int = 0
    score_factors: List[ScoreFactor] = Field(default_factory=list)
    duplicate_reason: Optional[str] = None
    errors: List[str] = Field(default_factory=list)


class CsvImportResponse(BaseModel):
    organization_id: str
    file_name: str
    idempotency_key: str
    idempotent_replay: bool = False
    total_rows: int
    valid_rows: int
    duplicate_rows: int
    error_rows: int
    rows: List[ProcessedLeadRow]


class StageMetricInput(BaseModel):
    stage_code: str
    stage_name: str
    entered_count: int = Field(ge=0)
    advanced_count: int = Field(ge=0)
    total_value: float = Field(ge=0)
    default_probability: float = Field(ge=0, le=100)


class OpportunityInput(BaseModel):
    id: str
    name: str
    amount: float = Field(ge=0)
    probability: float = Field(ge=0, le=100)
    status: str  # open | won | lost
    stage_code: str
    age_days: int = Field(default=15, ge=0)
    activities_count: int = Field(default=2, ge=0)
    has_executive_sponsor: bool = False
    owner_name: Optional[str] = None


class AnalyticsRequest(BaseModel):
    organization_id: str
    opportunities: List[OpportunityInput]
    stages: List[StageMetricInput] = Field(default_factory=list)
    avg_sales_cycle_days: float = Field(default=30.0, gt=0)
    historical_realization_factor: float = Field(default=0.92, gt=0, le=1.5)


class KnowledgeIngestRequest(BaseModel):
    organization_id: str
    document_id: str
    title: str
    content: str
    chunk_size_words: int = Field(default=100, ge=20, le=500)
    overlap_words: int = Field(default=15, ge=0, le=100)
    idempotency_key: Optional[str] = None
