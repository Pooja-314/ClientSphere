import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { buildVisibilityClause, hasPermission, requireAuth, requirePermission } from '../../middleware/auth.js';
import { featureFlags } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import { detectPromptInjection, sanitizeOutputText } from '../../ai/security.js';
import { generateCompletion } from '../../ai/provider.js';
import { ingestKnowledgeDocument, retrieveAuthorizedKnowledge } from '../../ai/rag.js';
import { CRM_AGENT_TOOLS, decideAgentApproval, startFollowupAgentWorkflow } from '../../ai/agent.js';

export const aiRouter = Router();
aiRouter.use(requireAuth);

function ensureAiEnabled() {
  if (!featureFlags.aiAssistant) {
    throw new AppError(503, 'AI_DISABLED', 'AI features are currently disabled via feature flag. Core CRM remains operational.');
  }
}

// List MCP-compatible tool schemas
aiRouter.get('/tools', requirePermission('ai:use'), (_req, res) => {
  res.json({ data: CRM_AGENT_TOOLS });
});

// AI Sales Assistant & Natural Language CRM Search
aiRouter.post('/assistant', requirePermission('ai:use'), async (req, res, next) => {
  try {
    ensureAiEnabled();
    const body = z.object({
      question: z.string().min(2).max(2000),
      conversationId: z.string().uuid().optional(),
      contextEntityType: z.enum(['lead', 'contact', 'company', 'opportunity']).optional(),
      contextEntityId: z.string().uuid().optional(),
    }).parse(req.body);

    const sec = detectPromptInjection(body.question);
    if (!sec.safe) {
      return res.status(400).json({
        error: {
          code: 'PROMPT_INJECTION_REFUSED',
          message: sec.reason,
          correlationId: req.correlationId,
        },
        refused: true,
      });
    }

    const db = await getDb();
    const user = req.user!;
    const qLower = body.question.toLowerCase();

    // Create or reuse conversation
    let convId = body.conversationId;
    if (!convId) {
      const c = await db.query<{ id: string }>(
        `INSERT INTO ai_conversations (organization_id, user_id, title, context_entity_type, context_entity_id)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [user.organizationId, user.userId, body.question.slice(0, 80), body.contextEntityType || null, body.contextEntityId || null]
      );
      convId = c.rows[0].id;
    }

    await db.query(
      `INSERT INTO ai_messages (organization_id, conversation_id, role, content, correlation_id)
       VALUES ($1,$2,'user',$3,$4)`,
      [user.organizationId, convId, body.question, req.correlationId]
    );

    // Retrieve authorized CRM context via parameterized, permission-aware queries (NEVER raw SQL from LLM)
    const verifiedFacts: string[] = [];
    const recommendations: string[] = [];
    const citations: Array<{ type: string; id: string; label: string }> = [];

    // 1. High-value opportunities or opportunity summary (only if role has opportunities:read)
    if (
      hasPermission(user.roleCode, 'opportunities:read') &&
      (qLower.includes('opportunit') || qLower.includes('deal') || qLower.includes('pipeline') || qLower.includes('closing') || body.contextEntityType === 'opportunity')
    ) {
      const oppParams: unknown[] = [user.organizationId];
      const oppVis = buildVisibilityClause(user, 'o', oppParams, { allowOpportunityTeam: true, openToSupport: true });
      const opps = await db.query<{ id: string; name: string; amount: string; probability: number; stage_name: string; expected_close_date: string | null }>(
        `SELECT o.id, o.name, o.amount::text, o.probability, ps.name AS stage_name, o.expected_close_date
         FROM opportunities o JOIN pipeline_stages ps ON ps.id = o.stage_id
         WHERE o.organization_id = $1 AND o.deleted_at IS NULL AND ${oppVis}
         ORDER BY o.amount DESC LIMIT 5`,
        oppParams
      );
      for (const o of opps.rows) {
        verifiedFacts.push(`Opportunity "${o.name}" is in ${o.stage_name} for $${Number(o.amount).toLocaleString()} (${o.probability}% probability${o.expected_close_date ? `, close ${o.expected_close_date}` : ''}).`);
        citations.push({ type: 'opportunity', id: o.id, label: o.name });
      }
      if (opps.rows.length > 0) {
        recommendations.push('Prioritize executive sponsor alignment on deals in Negotiation stage to protect close dates.');
      }
    }

    // 2. Leads & follow-ups (only if role has leads:read)
    if (
      hasPermission(user.roleCode, 'leads:read') &&
      (qLower.includes('lead') || qLower.includes('follow') || qLower.includes('overdue') || body.contextEntityType === 'lead')
    ) {
      const leadParams: unknown[] = [user.organizationId];
      const leadVis = buildVisibilityClause(user, 'l', leadParams, { openToMarketing: true });
      const leads = await db.query<{ id: string; first_name: string; last_name: string; company_name: string | null; score: number; status: string }>(
        `SELECT l.id, l.first_name, l.last_name, l.company_name, l.score, l.status
         FROM leads l WHERE l.organization_id = $1 AND l.deleted_at IS NULL AND ${leadVis}
         ORDER BY l.score DESC LIMIT 5`,
        leadParams
      );
      for (const l of leads.rows) {
        verifiedFacts.push(`Lead ${l.first_name} ${l.last_name} (${l.company_name || 'Unknown Company'}) has score ${l.score}/100 and status "${l.status}".`);
        citations.push({ type: 'lead', id: l.id, label: `${l.first_name} ${l.last_name}` });
      }

      const overdue = await db.query<{ id: string; subject: string; priority: string }>(
        `SELECT id, subject, priority FROM activities
         WHERE organization_id = $1 AND (status = 'overdue' OR (status = 'pending' AND due_at < NOW()))
         ORDER BY due_at ASC LIMIT 5`,
        [user.organizationId]
      );
      for (const a of overdue.rows) {
        verifiedFacts.push(`Overdue activity: "${a.subject}" (priority: ${a.priority}).`);
        citations.push({ type: 'activity', id: a.id, label: a.subject });
      }
      if (leads.rows.length > 0) {
        recommendations.push('Schedule immediate outreach for qualified leads with score >= 75 and no active follow-up.');
      }
    }

    // 3. RAG Knowledge retrieval (tenant + role enforced)
    const ragHits = await retrieveAuthorizedKnowledge(user, body.question, 3);
    for (const hit of ragHits) {
      verifiedFacts.push(`[Knowledge: ${hit.title}] ${hit.snippet}`);
      citations.push({ type: 'knowledge_document', id: hit.documentId, label: hit.title });
    }

    if (recommendations.length === 0) {
      recommendations.push('Review the cited CRM records and verify next steps before taking customer-facing action.');
    }

    const llmRes = await generateCompletion({
      systemPrompt: 'You are ClientSphere AI Sales Assistant. Ground claims in verified CRM facts and distinguish recommendations.',
      userPrompt: body.question,
      structuredContext: { verifiedFacts, recommendations, citations },
    });

    const safeContent = sanitizeOutputText(llmRes.content);

    const saved = await db.query(
      `INSERT INTO ai_messages (
        organization_id, conversation_id, role, content, citations, verified_facts, recommendations,
        provider, model, prompt_version, latency_ms, prompt_tokens, completion_tokens, estimated_cost_usd, correlation_id
      ) VALUES ($1,$2,'assistant',$3,$4::jsonb,$5::jsonb,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [
        user.organizationId, convId, safeContent, JSON.stringify(llmRes.citations),
        JSON.stringify(llmRes.verifiedFacts), JSON.stringify(llmRes.recommendations),
        llmRes.provider, llmRes.model, llmRes.promptVersion, llmRes.latencyMs,
        llmRes.promptTokens, llmRes.completionTokens, llmRes.estimatedCostUsd, req.correlationId,
      ]
    );

    res.json({
      conversationId: convId,
      message: saved.rows[0],
      provider: llmRes.provider,
      model: llmRes.model,
      promptVersion: llmRes.promptVersion,
      correlationId: req.correlationId,
    });
  } catch (err) {
    next(err);
  }
});

// AI Sales Email Draft (never auto-sends; returns draft requiring explicit approval)
aiRouter.post('/email-draft', requirePermission('ai:use'), async (req, res, next) => {
  try {
    ensureAiEnabled();
    const body = z.object({
      recipientName: z.string().min(1).max(160),
      recipientEmail: z.string().email(),
      companyName: z.string().max(160).optional(),
      goal: z.string().min(3).max(500),
    }).parse(req.body);

    const sec = detectPromptInjection(body.goal);
    if (!sec.safe) throw new AppError(400, 'PROMPT_INJECTION_REFUSED', sec.reason || 'Unsafe email prompt.');

    const subject = `Next steps for ${body.companyName || body.recipientName} — ClientSphere`;
    const draftBody = [
      `Hi ${body.recipientName},`,
      '',
      `Following up regarding ${body.goal}. Based on our recent conversations${body.companyName ? ` with ${body.companyName}` : ''}, I would love to align on your timeline and share a tailored rollout plan.`,
      '',
      'Would you have 20 minutes this week for a brief review?',
      '',
      `Best regards,`,
      `${req.user!.firstName} ${req.user!.lastName}`,
    ].join('\n');

    res.json({
      data: {
        toEmail: body.recipientEmail,
        subject,
        bodyText: draftBody,
        status: 'draft_pending_approval',
        requiresHumanApproval: true,
        disclaimer: 'AI-generated draft. Review and explicitly approve before sending.',
      },
    });
  } catch (err) {
    next(err);
  }
});

// AI Opportunity Intelligence (resource-level visibility enforced)
aiRouter.get('/opportunities/:id/intelligence', requirePermission('opportunities:read'), async (req, res, next) => {
  try {
    ensureAiEnabled();
    const db = await getDb();
    const params: unknown[] = [req.params.id, req.user!.organizationId];
    const vis = buildVisibilityClause(req.user!, 'o', params, { allowOpportunityTeam: true, openToSupport: true });
    const oppRes = await db.query<Record<string, unknown>>(
      `SELECT o.*, ps.name AS stage_name, co.name AS company_name
       FROM opportunities o JOIN pipeline_stages ps ON ps.id = o.stage_id LEFT JOIN companies co ON co.id = o.company_id
       WHERE o.id = $1 AND o.organization_id = $2 AND o.deleted_at IS NULL AND ${vis}`,
      params
    );
    if (oppRes.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Opportunity not found or access denied.');
    const opp = oppRes.rows[0];

    const risks: string[] = [];
    const missingInfo: string[] = [];
    if (!opp.expected_close_date) missingInfo.push('Expected close date is not set.');
    if (!opp.primary_contact_id) missingInfo.push('Primary economic buyer contact is not linked.');
    if (!opp.competitor_info) missingInfo.push('Competitive landscape has not been documented.');
    if (Number(opp.amount) >= 100000 && Number(opp.probability) < 60) {
      risks.push('Large enterprise deal (>=$100k) with probability below 60% requires executive sponsor engagement.');
    }

    res.json({
      data: {
        opportunityId: opp.id,
        dealSummary: `${opp.name} (${opp.company_name || 'Account'}) is currently in ${opp.stage_name} valued at $${Number(opp.amount).toLocaleString()} with ${opp.probability}% win probability.`,
        riskIndicators: risks.length > 0 ? risks : ['No critical deal velocity risks detected.'],
        missingInformation: missingInfo,
        suggestedNextActions: [
          'Confirm mutual close plan and legal review timeline with primary stakeholder.',
          'Log recent discovery notes to improve forecast accuracy.',
        ],
        isAiGenerated: true,
      },
    });
  } catch (err) {
    next(err);
  }
});

// RAG Knowledge Endpoints
aiRouter.get('/knowledge', requirePermission('rag:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const r = await db.query(
      `SELECT id, title, source_type, source_ref, allowed_roles, access_scope, is_revoked, created_at
       FROM knowledge_documents
       WHERE organization_id = $1 AND deleted_at IS NULL
       ORDER BY created_at DESC`,
      [req.user!.organizationId]
    );
    const filtered = r.rows.filter((d) => {
      if (req.user!.roleCode === 'crm_admin') return true;
      if (d.access_scope === 'admin_only') return false;
      const roles = Array.isArray(d.allowed_roles) ? d.allowed_roles : [];
      return roles.includes(req.user!.roleCode);
    });
    res.json({ data: filtered });
  } catch (err) {
    next(err);
  }
});

aiRouter.post('/knowledge', requirePermission('rag:write'), async (req, res, next) => {
  try {
    const body = z.object({
      title: z.string().min(2).max(255),
      sourceType: z.enum(['playbook', 'case_study', 'product_doc', 'crm_record', 'policy']).default('playbook'),
      sourceRef: z.string().max(200).optional(),
      content: z.string().min(10).max(20000),
      allowedRoles: z.array(z.string()).default(['sales_rep', 'sales_manager', 'marketing_user', 'support_user', 'crm_admin']),
      accessScope: z.enum(['organization', 'team', 'admin_only']).default('organization'),
    }).parse(req.body);

    const resIngest = await ingestKnowledgeDocument({
      organizationId: req.user!.organizationId,
      userId: req.user!.userId,
      ...body,
    });
    res.status(201).json({ data: resIngest });
  } catch (err) {
    next(err);
  }
});

aiRouter.post('/knowledge/search', requirePermission('rag:read'), async (req, res, next) => {
  try {
    const { query, topK } = z.object({ query: z.string().min(2).max(500), topK: z.number().int().min(1).max(10).default(5) }).parse(req.body);
    const results = await retrieveAuthorizedKnowledge(req.user!, query, topK);
    res.json({ data: results });
  } catch (err) {
    next(err);
  }
});

aiRouter.delete('/knowledge/:id', requirePermission('rag:write'), async (req, res, next) => {
  try {
    const db = await getDb();
    await db.query(
      'UPDATE knowledge_documents SET deleted_at = NOW(), is_revoked = TRUE WHERE id = $1 AND organization_id = $2',
      [req.params.id, req.user!.organizationId]
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// Stateful Agentic Workflow Endpoints
aiRouter.post('/agents/followup-plan', requirePermission('ai:use'), async (req, res, next) => {
  try {
    ensureAiEnabled();
    const body = z.object({
      goal: z.string().min(3).max(1000).default('Prepare follow-ups for high-priority leads'),
      minScore: z.number().int().min(0).max(100).default(60),
    }).parse(req.body || {});

    const result = await startFollowupAgentWorkflow(req.user!, body.goal, req.correlationId, body.minScore);
    res.status(201).json({ data: result });
  } catch (err) {
    next(err);
  }
});

aiRouter.get('/agents/executions', requirePermission('ai:use'), async (req, res, next) => {
  try {
    const db = await getDb();
    const [execs, approvals] = await Promise.all([
      db.query('SELECT * FROM agent_executions WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 30', [req.user!.organizationId]),
      db.query('SELECT * FROM ai_approvals WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 50', [req.user!.organizationId]),
    ]);
    res.json({ executions: execs.rows, approvals: approvals.rows });
  } catch (err) {
    next(err);
  }
});

aiRouter.post('/agents/approvals/:id/decide', requirePermission('ai:approve'), async (req, res, next) => {
  try {
    const body = z.object({
      decision: z.enum(['approve', 'reject']),
      note: z.string().max(500).optional(),
    }).parse(req.body);
    const result = await decideAgentApproval(req.user!, req.params.id, body.decision, body.note, req.correlationId);
    res.json({ data: result });
  } catch (err) {
    next(err);
  }
});

// User feedback & correction on AI Assistant responses
aiRouter.post('/messages/:id/feedback', requirePermission('ai:use'), async (req, res, next) => {
  try {
    const body = z.object({
      rating: z.enum(['helpful', 'inaccurate', 'unsafe']),
      note: z.string().max(1000).optional(),
    }).parse(req.body);
    const db = await getDb();
    const r = await db.query(
      `UPDATE ai_messages SET feedback_rating = $1, feedback_note = $2
       WHERE id = $3 AND organization_id = $4 AND role = 'assistant' RETURNING id, feedback_rating, feedback_note`,
      [body.rating, body.note || null, req.params.id, req.user!.organizationId]
    );
    if (r.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'AI message not found.');
    res.json({ data: r.rows[0] });
  } catch (err) {
    next(err);
  }
});

// AI Evaluation & Monitoring Dashboard Data
aiRouter.get('/monitoring', requirePermission('ai:use'), async (req, res, next) => {
  try {
    const db = await getDb();
    const orgId = req.user!.organizationId;
    const [msgStats, evalRuns, prompts] = await Promise.all([
      db.query<{ total_calls: string; avg_latency_ms: string; total_cost_usd: string }>(
        `SELECT COUNT(*)::text AS total_calls,
                COALESCE(AVG(latency_ms), 0)::text AS avg_latency_ms,
                COALESCE(SUM(estimated_cost_usd), 0)::text AS total_cost_usd
         FROM ai_messages WHERE organization_id = $1 AND role = 'assistant'`,
        [orgId]
      ),
      db.query('SELECT * FROM ai_evaluation_runs ORDER BY created_at DESC LIMIT 10'),
      db.query('SELECT prompt_key, version, owner, is_active, change_rationale, created_at FROM prompt_versions ORDER BY created_at DESC'),
    ]);

    res.json({
      metrics: {
        totalCalls: Number(msgStats.rows[0]?.total_calls || 0),
        avgLatencyMs: Number(Number(msgStats.rows[0]?.avg_latency_ms || 0).toFixed(1)),
        totalCostUsd: Number(Number(msgStats.rows[0]?.total_cost_usd || 0).toFixed(6)),
        aiEnabled: featureFlags.aiAssistant,
      },
      evaluationRuns: evalRuns.rows,
      promptVersions: prompts.rows,
    });
  } catch (err) {
    next(err);
  }
});
