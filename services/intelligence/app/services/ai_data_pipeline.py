import hashlib
import math
import re
from typing import Any, Dict, List
from app.schemas.contracts import KnowledgeIngestRequest

_PIPELINE_CACHE: Dict[str, Dict[str, Any]] = {}


def deterministic_embedding(text: str, dims: int = 32) -> List[float]:
    vec = [0.0] * dims
    tokens = [t for t in re.sub(r"[^a-z0-9\s]", " ", text.lower()).split() if len(t) > 2]
    for tok in tokens:
        digest = hashlib.sha256(tok.encode("utf-8")).digest()
        for i in range(dims):
            vec[i] += (digest[i % len(digest)] / 255.0) * 2.0 - 1.0
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [round(v / norm, 6) for v in vec]


def run_knowledge_pipeline(req: KnowledgeIngestRequest) -> Dict[str, Any]:
    cleaned = re.sub(r"\s+", " ", req.content).strip()
    if not cleaned:
        raise ValueError("Document content is empty after normalization.")

    content_hash = hashlib.sha256(cleaned.encode("utf-8")).hexdigest()
    idem_key = req.idempotency_key or f"{req.organization_id}:{req.document_id}:{content_hash[:16]}"
    if idem_key in _PIPELINE_CACHE:
        cached = dict(_PIPELINE_CACHE[idem_key])
        cached["idempotent_replay"] = True
        return cached

    words = cleaned.split(" ")
    chunks: List[Dict[str, Any]] = []
    step = max(1, req.chunk_size_words - req.overlap_words)
    idx = 0
    chunk_num = 0
    while idx < len(words):
        chunk_words = words[idx : idx + req.chunk_size_words]
        chunk_text = " ".join(chunk_words)
        chunks.append(
            {
                "chunk_index": chunk_num,
                "text": chunk_text,
                "token_count": len(chunk_words),
                "embedding_model": "deterministic-hash-32d",
                "embedding": deterministic_embedding(f"{req.title} {chunk_text}"),
            }
        )
        chunk_num += 1
        idx += step

    result = {
        "organization_id": req.organization_id,
        "document_id": req.document_id,
        "content_hash": content_hash,
        "idempotency_key": idem_key,
        "idempotent_replay": False,
        "chunk_count": len(chunks),
        "chunks": chunks,
    }
    _PIPELINE_CACHE[idem_key] = result
    return result
