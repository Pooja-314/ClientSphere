import crypto from 'crypto';
import { getDb } from '../db/client.js';
import { AuthUser } from '../middleware/auth.js';
import { computeDeterministicEmbedding } from '../db/seed.js';
import { stripIndirectInjectionFromChunk } from './security.js';

export function chunkText(text: string, maxWords = 120, overlap = 20): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return [text.trim()];
  const chunks: string[] = [];
  let i = 0;
  while (i < words.length) {
    chunks.push(words.slice(i, i + maxWords).join(' '));
    i += maxWords - overlap;
  }
  return chunks;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export async function ingestKnowledgeDocument(params: {
  organizationId: string;
  userId: string;
  title: string;
  sourceType: 'playbook' | 'case_study' | 'product_doc' | 'crm_record' | 'policy';
  sourceRef?: string;
  content: string;
  allowedRoles: string[];
  accessScope?: 'organization' | 'team' | 'admin_only';
}) {
  const db = await getDb();
  const contentHash = crypto.createHash('sha256').update(params.content).digest('hex');
  const chunks = chunkText(params.content);

  return db.transaction(async (tx) => {
    const docRes = await tx.query<{ id: string }>(
      `INSERT INTO knowledge_documents (
        organization_id, title, source_type, source_ref, content, content_hash, allowed_roles, access_scope, created_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9) RETURNING *`,
      [
        params.organizationId,
        params.title.trim(),
        params.sourceType,
        params.sourceRef || `doc://${Date.now()}`,
        params.content,
        contentHash,
        JSON.stringify(params.allowedRoles),
        params.accessScope || 'organization',
        params.userId,
      ]
    );
    const doc = docRes.rows[0];

    for (let idx = 0; idx < chunks.length; idx++) {
      const emb = computeDeterministicEmbedding(`${params.title} ${chunks[idx]}`);
      await tx.query(
        `INSERT INTO knowledge_chunks (organization_id, document_id, chunk_index, chunk_text, token_count, embedding, metadata)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb)`,
        [
          params.organizationId,
          doc.id,
          idx,
          chunks[idx],
          chunks[idx].split(/\s+/).length,
          JSON.stringify(emb),
          JSON.stringify({ title: params.title, source_ref: params.sourceRef || null }),
        ]
      );
    }

    await tx.query(
      `INSERT INTO embedding_metadata (organization_id, document_id, embedding_model, embedding_version, dimensions, chunk_count)
       VALUES ($1,$2,'deterministic-hash-32d','v1.0',32,$3)`,
      [params.organizationId, doc.id, chunks.length]
    );

    return { document: doc, chunkCount: chunks.length };
  });
}

export async function retrieveAuthorizedKnowledge(user: AuthUser, query: string, topK = 5) {
  const db = await getDb();
  const queryVec = computeDeterministicEmbedding(query);
  const queryTerms = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);

  // Strict tenant + role + non-deleted + non-revoked SQL filter BEFORE scoring
  const rows = await db.query<{
    chunk_id: string;
    document_id: string;
    title: string;
    source_type: string;
    source_ref: string | null;
    chunk_text: string;
    embedding: number[];
    allowed_roles: string[];
    access_scope: string;
  }>(
    `SELECT kc.id AS chunk_id, kd.id AS document_id, kd.title, kd.source_type, kd.source_ref,
            kc.chunk_text, kc.embedding, kd.allowed_roles, kd.access_scope
     FROM knowledge_chunks kc
     JOIN knowledge_documents kd ON kd.id = kc.document_id
     WHERE kc.organization_id = $1
       AND kd.organization_id = $1
       AND kd.deleted_at IS NULL
       AND kd.is_revoked = FALSE
       AND (kd.retention_until IS NULL OR kd.retention_until > NOW())`,
    [user.organizationId]
  );

  // Role authorization check
  const authorized = rows.rows.filter((r) => {
    if (r.access_scope === 'admin_only' && user.roleCode !== 'crm_admin') return false;
    const roles = Array.isArray(r.allowed_roles) ? r.allowed_roles : [];
    return user.roleCode === 'crm_admin' || roles.includes(user.roleCode);
  });

  const scored = authorized.map((r) => {
    const emb = Array.isArray(r.embedding) ? r.embedding : [];
    const vecSim = cosineSimilarity(queryVec, emb);
    const lowerText = `${r.title} ${r.chunk_text}`.toLowerCase();
    const keywordMatches = queryTerms.filter((t) => lowerText.includes(t)).length;
    const lexicalScore = queryTerms.length > 0 ? keywordMatches / queryTerms.length : 0;
    const combinedScore = Number((vecSim * 0.45 + lexicalScore * 0.55).toFixed(4));
    return {
      chunkId: r.chunk_id,
      documentId: r.document_id,
      title: r.title,
      sourceType: r.source_type,
      sourceRef: r.source_ref,
      snippet: stripIndirectInjectionFromChunk(r.chunk_text),
      score: combinedScore,
    };
  });

  return scored
    .filter((s) => s.score > 0.05)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}
