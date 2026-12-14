import csv
import hashlib
import io
import re
from typing import Dict, List, Optional, Set, Tuple
from app.schemas.contracts import (
    CsvImportRequest,
    CsvImportResponse,
    LeadScoringWeights,
    ProcessedLeadRow,
    ScoreFactor,
)

EMAIL_REGEX = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
FREE_EMAIL_DOMAINS = {"gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "aol.com"}
EXEC_TITLE_REGEX = re.compile(r"\b(vp|vice president|chief|ceo|cto|cfo|cro|director|head of|founder)\b", re.I)

# In-memory idempotency cache for batch retries
_IDEMPOTENCY_CACHE: Dict[str, CsvImportResponse] = {}


def normalize_email(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    cleaned = raw.strip().lower()
    return cleaned if EMAIL_REGEX.match(cleaned) else None


def normalize_phone(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    digits = re.sub(r"[^\d+]", "", raw.strip())
    return digits if len(re.sub(r"\D", "", digits)) >= 7 else None


def normalize_domain(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    d = raw.strip().lower()
    d = re.sub(r"^https?://", "", d)
    d = re.sub(r"^www\.", "", d).split("/")[0]
    return d if "." in d else None


def normalize_name(first: str, last: str) -> str:
    return re.sub(r"\s+", " ", f"{first} {last}".strip().lower())


def score_lead(
    norm_email: Optional[str],
    norm_phone: Optional[str],
    company_name: Optional[str],
    job_title: Optional[str],
    source: str,
    estimated_value: Optional[float],
    weights: LeadScoringWeights,
) -> Tuple[int, List[ScoreFactor]]:
    factors: List[ScoreFactor] = [
        ScoreFactor(factor="base", points=weights.base_score, reason="Base lead score")
    ]
    total = weights.base_score

    if norm_email:
        domain = norm_email.split("@")[-1]
        if domain not in FREE_EMAIL_DOMAINS:
            total += weights.business_email
            factors.append(ScoreFactor(factor="business_email", points=weights.business_email, reason=f"Corporate email domain ({domain})"))
        else:
            total += 5
            factors.append(ScoreFactor(factor="personal_email", points=5, reason="Personal email provided"))

    if norm_phone:
        total += weights.phone_present
        factors.append(ScoreFactor(factor="phone_present", points=weights.phone_present, reason="Valid phone number provided"))

    if company_name:
        total += weights.company_present
        factors.append(ScoreFactor(factor="company_present", points=weights.company_present, reason="Company name identified"))

    if job_title and EXEC_TITLE_REGEX.search(job_title):
        total += weights.executive_title
        factors.append(ScoreFactor(factor="executive_title", points=weights.executive_title, reason=f"Executive/decision-maker title ({job_title})"))

    if source.lower() in {"demo_request", "referral", "partner", "inbound_enterprise"}:
        total += weights.high_intent_source
        factors.append(ScoreFactor(factor="high_intent_source", points=weights.high_intent_source, reason=f"High-intent channel ({source})"))

    if estimated_value is not None and estimated_value >= 50000:
        total += weights.enterprise_value_bonus
        factors.append(ScoreFactor(factor="enterprise_value", points=weights.enterprise_value_bonus, reason="Estimated deal value >= $50,000"))

    return min(100, total), factors


def process_lead_csv(req: CsvImportRequest) -> CsvImportResponse:
    content_hash = hashlib.sha256(req.csv_text.encode("utf-8")).hexdigest()[:24]
    idem_key = req.idempotency_key or f"{req.organization_id}:{content_hash}"

    if idem_key in _IDEMPOTENCY_CACHE:
        cached = _IDEMPOTENCY_CACHE[idem_key].model_copy(deep=True)
        cached.idempotent_replay = True
        return cached

    text = req.csv_text.strip()
    if not text:
        raise ValueError("CSV input is empty.")

    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise ValueError("CSV header row is missing.")

    headers = {h.strip().lower() for h in reader.fieldnames if h}
    if not ({"first_name", "email"} & headers):
        raise ValueError("CSV must include at least 'first_name' or 'email' column.")

    seen_emails: Set[str] = {e.strip().lower() for e in req.existing_emails if e}
    seen_phones: Set[str] = {p for p in (normalize_phone(x) for x in req.existing_phones) if p}

    processed_rows: List[ProcessedLeadRow] = []
    valid_count = 0
    dup_count = 0
    err_count = 0

    for idx, raw_row in enumerate(reader, start=2):
        row = {(k or "").strip().lower(): (v or "").strip() for k, v in raw_row.items()}
        errors: List[str] = []

        first_name = row.get("first_name", "")
        last_name = row.get("last_name", "") or "Unknown"
        raw_email = row.get("email", "")
        raw_phone = row.get("phone", "")
        company_name = row.get("company_name") or row.get("company") or None
        raw_domain = row.get("company_domain") or row.get("domain") or None
        job_title = row.get("job_title") or row.get("title") or None
        source = row.get("source") or "csv_import"

        est_val: Optional[float] = None
        raw_val = row.get("estimated_value") or row.get("value") or ""
        if raw_val:
            try:
                est_val = float(raw_val)
                if est_val < 0:
                    errors.append("estimated_value cannot be negative")
            except ValueError:
                errors.append(f"Invalid numeric estimated_value: {raw_val}")

        if not first_name:
            errors.append("Missing required field: first_name")

        norm_email = normalize_email(raw_email) if raw_email else None
        if raw_email and not norm_email:
            errors.append(f"Malformed email address: {raw_email}")

        norm_phone = normalize_phone(raw_phone) if raw_phone else None
        if raw_phone and not norm_phone:
            errors.append(f"Invalid phone number: {raw_phone}")

        if errors:
            err_count += 1
            processed_rows.append(
                ProcessedLeadRow(
                    row_number=idx,
                    status="error",
                    first_name=first_name or None,
                    last_name=last_name,
                    email=raw_email or None,
                    phone=raw_phone or None,
                    errors=errors,
                )
            )
            continue

        # Duplicate detection
        dup_reason: Optional[str] = None
        if norm_email and norm_email in seen_emails:
            dup_reason = f"Duplicate email match: {norm_email}"
        elif norm_phone and norm_phone in seen_phones:
            dup_reason = f"Duplicate phone match: {norm_phone}"

        norm_name = normalize_name(first_name, last_name)
        norm_domain = normalize_domain(raw_domain or (norm_email.split("@")[-1] if norm_email else None))
        score, factors = score_lead(norm_email, norm_phone, company_name, job_title, source, est_val, req.weights)

        if dup_reason:
            dup_count += 1
            processed_rows.append(
                ProcessedLeadRow(
                    row_number=idx,
                    status="duplicate",
                    first_name=first_name,
                    last_name=last_name,
                    normalized_name=norm_name,
                    email=raw_email or None,
                    normalized_email=norm_email,
                    phone=raw_phone or None,
                    normalized_phone=norm_phone,
                    company_name=company_name,
                    normalized_domain=norm_domain,
                    job_title=job_title,
                    source=source,
                    estimated_value=est_val,
                    score=score,
                    score_factors=factors,
                    duplicate_reason=dup_reason,
                )
            )
            continue

        if norm_email:
            seen_emails.add(norm_email)
        if norm_phone:
            seen_phones.add(norm_phone)

        valid_count += 1
        processed_rows.append(
            ProcessedLeadRow(
                row_number=idx,
                status="valid",
                first_name=first_name,
                last_name=last_name,
                normalized_name=norm_name,
                email=raw_email or None,
                normalized_email=norm_email,
                phone=raw_phone or None,
                normalized_phone=norm_phone,
                company_name=company_name,
                normalized_domain=norm_domain,
                job_title=job_title,
                source=source,
                estimated_value=est_val,
                score=score,
                score_factors=factors,
            )
        )

    response = CsvImportResponse(
        organization_id=req.organization_id,
        file_name=req.file_name,
        idempotency_key=idem_key,
        idempotent_replay=False,
        total_rows=len(processed_rows),
        valid_rows=valid_count,
        duplicate_rows=dup_count,
        error_rows=err_count,
        rows=processed_rows,
    )
    _IDEMPOTENCY_CACHE[idem_key] = response
    return response
