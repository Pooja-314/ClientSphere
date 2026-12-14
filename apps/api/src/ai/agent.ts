import crypto from 'crypto';
import { getDb } from '../db/client.js';
import { AuthUser, buildVisibilityClause, hasPermission } from '../middleware/auth.js';
import { detectPromptInjection } from './security.js';
import { recordAuditLog } from '../middleware/audit.js';
import { AppError } from '../utils/errors.js';

export interface AgentToolSchema {
  name: string;
  description: string;
  mode: 'read' | 'write';
  requiresApproval: boolean;
  requiredPermission: string;
  inputSchema: Record<string, unknown>;
}

// Machine-readable MCP-compatible tool schemas
export const CRM_AGENT_TOOLS: AgentToolSchema[] = [
  {
    name: 'search_authorized_leads',
    description: 'Search leads authorized for the current user by minimum score and missing follow-ups.',
    mode: 'read',
    requiresApproval: false,
    requiredPermission: 'leads:read',
    inputSchema: {
      type: 'object',
      properties: {
        minScore: { type: 'number', minimum: 0, maximum: 100 },
        limit: { type: 'number', minimum: 1, maximum: 20 },
      },
    },
  },
  {
    name: 'get_opportunity_summary',
    description: 'Retrieve authorized opportunity details, stage history, and risk factors.',
    mode: 'read',
    requiresApproval: false,
    requiredPermission: 'opportunities:read',
    inputSchema: {
      type: 'object',
      required: ['opportunityId'],
      properties: { opportunityId: { type: 'string', format: 'uuid' } },
    },
  },
  {
    name: 'create_followup_task',
    description: 'Create a follow-up task for an authorized lead or opportunity (requires human approval).',
    mode: 'write',
    requiresApproval: true,
    requiredPermission: 'activities:write',
    inputSchema: {
      type: 'object',
      required: ['leadId', 'subject', 'priority'],
      properties: {
        leadId: { type: 'string', format: 'uuid' },
        subject: { type: 'string', maxLength: 255 },
        priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
        dueInHours: { type: 'number', minimum: 1, maximum: 168 },
      },
    },
  },
  {
    name: 'update_lead_status',
    description: 'Update the qualification status of an authorized lead (requires human approval).',
    mode: 'write',
    requiresApproval: true,
    requiredPermission: 'leads:write',
    inputSchema: {
      type: 'object',
      required: ['leadId', 'status'],
      properties: {
        leadId: { type: 'string', format: 'uuid' },
        status: { type: 'string', enum: ['new', 'contacted', 'qualified', 'nurturing', 'unqualified'] },
      },
    },
  },
  {
    name: 'draft_sandbox_email',
    description: 'Prepare an outbound sandbox email draft for a lead/contact (requires human approval before sending).',
    mode: 'write',
    requiresApproval: true,
    requiredPermission: 'activities:write',
    inputSchema: {
      type: 'object',
      required: ['toEmail', 'subject', 'bodyText'],
      properties: {
        toEmail: { type: 'string', format: 'email' },
        subject: { type: 'string', maxLength: 255 },
        bodyText: { type: 'string', maxLength: 5000 },
      },
    },
  },
];

export interface AgentWorkflowState {
  goal: string;
  minScore: number;
  retrievedLeads: Array<{ id: string; name: string; company: string | null; score: number; status: string; hasPendingFollowup: boolean }>;
  proposedActions: Array<{
    toolName: string;
    actionType: string;
    payload: Record<string, unknown>;
    rationale: string;
    idempotencyKey: string;
  }>;
  approvalIds: string[];
  executedActions: Array<{ approvalId: string; status: string; result?: unknown }>;
  escalatedReason?: string;
}

/**
 * Stateful Agentic Workflow (LangGraph-style explicit nodes + checkpoints + human approval)
 * Nodes:
 *   1. interpret_request (guardrails + intent extraction)
 *   2. retrieve_authorized_leads (read-only tool call with tenant/role scope)
 *   3. evaluate_priorities (identify high-priority leads missing follow-ups)
 *   4. propose_actions (prepare write tool proposals + persist ai_approvals)
 *   5. await_human_approval (paused state until user approves/rejects)
 *   6. execute_approved_actions (idempotent execution + audit log)
 *   7. complete
 */
export async function startFollowupAgentWorkflow(
  user: AuthUser,
  goal: string,
  correlationId?: string,
  minScore = 60
) {
  const sec = detectPromptInjection(goal);
  if (!sec.safe) {
    throw new AppError(400, 'PROMPT_INJECTION_BLOCKED', sec.reason || 'Unsafe agent goal blocked.');
  }

  if (!hasPermission(user.roleCode, 'leads:read')) {
    throw new AppError(403, 'FORBIDDEN', 'Role lacks permission to search leads in agent workflow.');
  }

  const db = await getDb();
  const state: AgentWorkflowState = {
    goal,
    minScore,
    retrievedLeads: [],
    proposedActions: [],
    approvalIds: [],
    executedActions: [],
  };

  const execRes = await db.query<{ id: string }>(
    `INSERT INTO agent_executions (organization_id, user_id, workflow_name, goal, status, current_node, iteration_count, max_iterations, state_snapshot, correlation_id)
     VALUES ($1,$2,'high_priority_lead_followups',$3,'running','interpret_request',1,8,$4::jsonb,$5) RETURNING id`,
    [user.organizationId, user.userId, goal, JSON.stringify(state), correlationId || null]
  );
  const executionId = execRes.rows[0].id;

  const checkpoint = async (step: number, node: string, toolCalled?: string, toolResult?: unknown) => {
    await db.query(
      `INSERT INTO agent_checkpoints (organization_id, execution_id, step_number, node_name, state_json, tool_called, tool_result)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7::jsonb)`,
      [user.organizationId, executionId, step, node, JSON.stringify(state), toolCalled || null, toolResult ? JSON.stringify(toolResult) : null]
    );
  };

  // Node 1: interpret_request
  await checkpoint(1, 'interpret_request');

  // Node 2: retrieve_authorized_leads (read-only tool)
  const params: unknown[] = [user.organizationId, minScore];
  const vis = buildVisibilityClause(user, 'l', params, { openToMarketing: true });
  const leadsRes = await db.query<{
    id: string;
    first_name: string;
    last_name: string;
    company_name: string | null;
    score: number;
    status: string;
    pending_followups: string;
  }>(
    `SELECT l.id, l.first_name, l.last_name, l.company_name, l.score, l.status,
            (SELECT COUNT(*)::text FROM activities a WHERE a.lead_id = l.id AND a.status IN ('pending','in_progress') AND a.activity_type IN ('followup','task')) AS pending_followups
     FROM leads l
     WHERE l.organization_id = $1 AND l.deleted_at IS NULL AND l.status NOT IN ('converted','unqualified')
       AND l.score >= $2 AND ${vis}
     ORDER BY l.score DESC LIMIT 5`,
    params
  );

  state.retrievedLeads = leadsRes.rows.map((l) => ({
    id: l.id,
    name: `${l.first_name} ${l.last_name}`,
    company: l.company_name,
    score: l.score,
    status: l.status,
    hasPendingFollowup: Number(l.pending_followups) > 0,
  }));
  await checkpoint(2, 'retrieve_authorized_leads', 'search_authorized_leads', { count: state.retrievedLeads.length });

  // Node 3: evaluate_priorities & identify missing follow-ups
  const needsFollowup = state.retrievedLeads.filter((l) => !l.hasPendingFollowup);
  await checkpoint(3, 'evaluate_priorities', undefined, { needsFollowupCount: needsFollowup.length });

  if (needsFollowup.length === 0) {
    const summary = `Checked ${state.retrievedLeads.length} authorized high-priority leads. All already have active follow-up tasks scheduled.`;
    await db.query(
      `UPDATE agent_executions SET status = 'completed', current_node = 'complete', iteration_count = 4, state_snapshot = $2::jsonb, final_summary = $3, updated_at = NOW() WHERE id = $1`,
      [executionId, JSON.stringify(state), summary]
    );
    await checkpoint(4, 'complete');
    return { executionId, status: 'completed', state, approvals: [], summary };
  }

  // Node 4: propose_actions -> persist human approval items (never auto-execute write tools!)
  const approvals: Array<Record<string, unknown>> = [];
  for (const lead of needsFollowup.slice(0, 3)) {
    const idemKey = `agent:${executionId}:followup:${lead.id}`;
    const payload = {
      leadId: lead.id,
      subject: `High-priority follow-up: ${lead.name} (${lead.company || 'Prospect'}, Score ${lead.score})`,
      priority: lead.score >= 80 ? 'urgent' : 'high',
      dueInHours: 24,
    };
    state.proposedActions.push({
      toolName: 'create_followup_task',
      actionType: 'create_followup_task',
      payload,
      rationale: `Lead ${lead.name} has score ${lead.score} and no active pending follow-up.`,
      idempotencyKey: idemKey,
    });

    const appRes = await db.query(
      `INSERT INTO ai_approvals (organization_id, execution_id, requested_by, action_type, tool_name, proposed_payload, idempotency_key, status)
       VALUES ($1,$2,$3,'create_followup_task','create_followup_task',$4::jsonb,$5,'pending') RETURNING *`,
      [user.organizationId, executionId, user.userId, JSON.stringify(payload), idemKey]
    );
    state.approvalIds.push(appRes.rows[0].id as string);
    approvals.push(appRes.rows[0]);
  }

  await checkpoint(4, 'propose_actions', undefined, { proposedCount: approvals.length });

  // Node 5: await_human_approval
  await db.query(
    `UPDATE agent_executions SET status = 'awaiting_approval', current_node = 'await_human_approval', iteration_count = 5, state_snapshot = $2::jsonb, updated_at = NOW() WHERE id = $1`,
    [executionId, JSON.stringify(state)]
  );
  await checkpoint(5, 'await_human_approval');

  return {
    executionId,
    status: 'awaiting_approval',
    state,
    approvals,
    summary: `Prepared ${approvals.length} proposed follow-up task(s) for human approval before execution.`,
  };
}

export async function decideAgentApproval(
  user: AuthUser,
  approvalId: string,
  decision: 'approve' | 'reject',
  note?: string,
  correlationId?: string
) {
  if (!hasPermission(user.roleCode, 'ai:approve')) {
    throw new AppError(403, 'FORBIDDEN', 'Your role cannot approve AI agent actions.');
  }

  const db = await getDb();
  const appRes = await db.query<{
    id: string;
    execution_id: string;
    tool_name: string;
    proposed_payload: Record<string, unknown>;
    status: string;
    idempotency_key: string;
  }>(
    'SELECT * FROM ai_approvals WHERE id = $1 AND organization_id = $2',
    [approvalId, user.organizationId]
  );

  if (appRes.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Approval request not found.');
  const approval = appRes.rows[0];

  // Idempotent guard: already executed or decided
  if (approval.status === 'executed') {
    return { approval, idempotentReplay: true };
  }
  if (approval.status !== 'pending') {
    throw new AppError(409, 'ALREADY_DECIDED', `Approval is already in status '${approval.status}'.`);
  }

  if (decision === 'reject') {
    const rej = await db.query(
      `UPDATE ai_approvals SET status = 'rejected', decided_by = $2, decision_note = $3, decided_at = NOW()
       WHERE id = $1 RETURNING *`,
      [approvalId, user.userId, note || 'Rejected by user']
    );
    await recordAuditLog({
      organizationId: user.organizationId,
      actorId: user.userId,
      actorRole: user.roleCode,
      action: 'ai.approval_rejected',
      resourceType: 'ai_approval',
      resourceId: approvalId,
      correlationId,
    });
    return { approval: rej.rows[0], idempotentReplay: false };
  }

  // Execute approved write tool safely inside a transaction
  const execResult = await db.transaction(async (tx) => {
    let toolOutput: Record<string, unknown> = {};
    if (approval.tool_name === 'create_followup_task') {
      const p = approval.proposed_payload;
      const dueAt = new Date(Date.now() + Number(p.dueInHours || 24) * 3600000).toISOString();
      const act = await tx.query<{ id: string }>(
        `INSERT INTO activities (organization_id, activity_type, subject, status, priority, due_at, assigned_to, created_by, lead_id, metadata)
         VALUES ($1,'followup',$2,'pending',$3,$4,$5,$5,$6,$7::jsonb) RETURNING id`,
        [
          user.organizationId,
          String(p.subject || 'AI Agent Follow-up'),
          String(p.priority || 'high'),
          dueAt,
          user.userId,
          String(p.leadId),
          JSON.stringify({ createdByAgent: true, approvalId, idempotencyKey: approval.idempotency_key }),
        ]
      );
      await tx.query('INSERT INTO tasks (organization_id, activity_id, is_followup) VALUES ($1,$2,TRUE)', [user.organizationId, act.rows[0].id]);
      toolOutput = { activityId: act.rows[0].id, dueAt };
    }

    const upd = await tx.query(
      `UPDATE ai_approvals SET status = 'executed', decided_by = $2, decision_note = $3, decided_at = NOW(), execution_result = $4::jsonb
       WHERE id = $1 RETURNING *`,
      [approvalId, user.userId, note || 'Approved by user', JSON.stringify(toolOutput)]
    );

    // Check if all approvals for this execution are resolved
    const pendingLeft = await tx.query<{ cnt: string }>(
      "SELECT COUNT(*)::text AS cnt FROM ai_approvals WHERE execution_id = $1 AND status = 'pending'",
      [approval.execution_id]
    );
    if (Number(pendingLeft.rows[0]?.cnt || 0) === 0) {
      await tx.query(
        `UPDATE agent_executions SET status = 'completed', current_node = 'complete', final_summary = 'All human-reviewed agent actions processed.', updated_at = NOW()
         WHERE id = $1`,
        [approval.execution_id]
      );
      await tx.query(
        `INSERT INTO agent_checkpoints (organization_id, execution_id, step_number, node_name, state_json, tool_called, tool_result)
         VALUES ($1,$2,6,'execute_approved_actions',$3::jsonb,$4,$5::jsonb) ON CONFLICT DO NOTHING`,
        [user.organizationId, approval.execution_id, JSON.stringify({ approvalId, status: 'executed' }), approval.tool_name, JSON.stringify(toolOutput)]
      );
    }

    return upd.rows[0];
  });

  await recordAuditLog({
    organizationId: user.organizationId,
    actorId: user.userId,
    actorRole: user.roleCode,
    action: 'ai.approval_executed',
    resourceType: 'ai_approval',
    resourceId: approvalId,
    correlationId,
    changes: { tool: approval.tool_name, executionId: approval.execution_id },
  });

  return { approval: execResult, idempotentReplay: false };
}
