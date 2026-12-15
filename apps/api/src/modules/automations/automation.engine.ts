import crypto from 'crypto';
import { getDb } from '../../db/client.js';
import { logger } from '../../config/logger.js';

export type AutomationTriggerType =
  | 'lead_created'
  | 'lead_status_changed'
  | 'opportunity_created'
  | 'opportunity_stage_changed'
  | 'task_overdue'
  | 'followup_due'
  | 'contact_updated'
  | 'scheduled';

export interface AutomationCondition {
  field: string;
  operator: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'in';
  value: unknown;
}

export interface AutomationAction {
  type:
    | 'assign_lead'
    | 'change_lead_status'
    | 'create_task'
    | 'create_followup'
    | 'send_notification'
    | 'update_opportunity_field'
    | 'schedule_delayed_action'
    | 'escalate_to_manager';
  [key: string]: unknown;
}

export interface AutomationEvent {
  eventId?: string;
  organizationId: string;
  triggerType: AutomationTriggerType;
  entityType: 'lead' | 'contact' | 'company' | 'opportunity' | 'activity';
  entityId: string;
  payload: Record<string, unknown>;
  depth?: number;
}

const MAX_AUTOMATION_DEPTH = 3;

export function evaluateConditions(
  conditions: AutomationCondition[],
  payload: Record<string, unknown>
): boolean {
  if (!Array.isArray(conditions) || conditions.length === 0) return true;
  return conditions.every((cond) => {
    const actual = payload[cond.field];
    switch (cond.operator) {
      case 'eq':
        return actual === cond.value || String(actual) === String(cond.value);
      case 'neq':
        return actual !== cond.value;
      case 'gt':
        return Number(actual) > Number(cond.value);
      case 'gte':
        return Number(actual) >= Number(cond.value);
      case 'lt':
        return Number(actual) < Number(cond.value);
      case 'lte':
        return Number(actual) <= Number(cond.value);
      case 'contains':
        return String(actual ?? '').toLowerCase().includes(String(cond.value ?? '').toLowerCase());
      case 'in':
        return Array.isArray(cond.value) && cond.value.includes(actual);
      default:
        return false;
    }
  });
}

export async function dispatchAutomationEvent(event: AutomationEvent): Promise<{
  triggeredRules: number;
  executionIds: string[];
  skippedForLoop: number;
}> {
  const depth = event.depth ?? 0;
  const db = await getDb();

  if (depth >= MAX_AUTOMATION_DEPTH) {
    logger.warn('Automation loop prevented by max depth guard', {
      organizationId: event.organizationId,
      triggerType: event.triggerType,
      entityId: event.entityId,
      depth,
    });
    return { triggeredRules: 0, executionIds: [], skippedForLoop: 1 };
  }

  const rulesRes = await db.query<{
    id: string;
    name: string;
    conditions: AutomationCondition[];
    actions: AutomationAction[];
    max_executions_per_entity: number;
    cooldown_seconds: number;
  }>(
    `SELECT id, name, conditions, actions, max_executions_per_entity, cooldown_seconds
     FROM automation_rules
     WHERE organization_id = $1 AND trigger_type = $2 AND is_active = TRUE`,
    [event.organizationId, event.triggerType]
  );

  const executionIds: string[] = [];
  let skippedForLoop = 0;

  for (const rule of rulesRes.rows) {
    if (!evaluateConditions(rule.conditions, event.payload)) continue;

    // Loop & rate guard: check execution count for this rule + entity
    const countRes = await db.query<{ cnt: string; recent: string }>(
      `SELECT COUNT(*)::text AS cnt,
              COUNT(*) FILTER (WHERE created_at > NOW() - ($4 || ' seconds')::interval)::text AS recent
       FROM automation_executions
       WHERE organization_id = $1 AND rule_id = $2 AND entity_id = $3`,
      [event.organizationId, rule.id, event.entityId, String(rule.cooldown_seconds)]
    );

    const totalForEntity = Number(countRes.rows[0]?.cnt || 0);
    const recentForEntity = Number(countRes.rows[0]?.recent || 0);
    const triggerEventId = event.eventId || `${event.triggerType}:${event.entityId}:${crypto.randomUUID()}`;

    if (totalForEntity >= rule.max_executions_per_entity || recentForEntity > 0) {
      skippedForLoop++;
      await db.query(
        `INSERT INTO automation_executions (
          organization_id, rule_id, trigger_event_id, entity_type, entity_id,
          status, depth, execution_log, completed_at
        ) VALUES ($1,$2,$3,$4,$5,'skipped_loop',$6,$7::jsonb,NOW())
        ON CONFLICT (organization_id, rule_id, trigger_event_id) DO NOTHING`,
        [
          event.organizationId,
          rule.id,
          triggerEventId,
          event.entityType,
          event.entityId,
          depth,
          JSON.stringify([{ step: 'loop_guard', reason: 'Cooldown or max executions per entity reached' }]),
        ]
      );
      continue;
    }

    // Idempotent insert of execution record
    const execInsert = await db.query<{ id: string }>(
      `INSERT INTO automation_executions (
        organization_id, rule_id, trigger_event_id, entity_type, entity_id,
        status, attempt_count, depth, started_at
      ) VALUES ($1,$2,$3,$4,$5,'running',1,$6,NOW())
      ON CONFLICT (organization_id, rule_id, trigger_event_id) DO NOTHING
      RETURNING id`,
      [event.organizationId, rule.id, triggerEventId, event.entityType, event.entityId, depth]
    );

    if (execInsert.rows.length === 0) {
      // Idempotency: event already processed for this rule
      continue;
    }

    const executionId = execInsert.rows[0].id;
    executionIds.push(executionId);

    await executeActionsWithRetry(executionId, rule.id, rule.actions, event, depth);
  }

  return { triggeredRules: executionIds.length, executionIds, skippedForLoop };
}

async function executeActionsWithRetry(
  executionId: string,
  _ruleId: string,
  actions: AutomationAction[],
  event: AutomationEvent,
  _depth: number
): Promise<void> {
  const db = await getDb();
  const logs: Array<Record<string, unknown>> = [];
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      for (const action of actions) {
        if (action.simulateFailure && attempt < maxAttempts) {
          throw new Error('Simulated transient automation failure for retry verification');
        }
        const result = await runSingleAction(action, event);
        logs.push({ attempt, action: action.type, status: 'ok', result });
      }
      await db.query(
        `UPDATE automation_executions
         SET status = 'completed', attempt_count = $2, execution_log = $3::jsonb, completed_at = NOW(), error_message = NULL
         WHERE id = $1`,
        [executionId, attempt, JSON.stringify(logs)]
      );
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logs.push({ attempt, status: 'error', error: msg });
      if (attempt < maxAttempts) {
        await db.query(
          `UPDATE automation_executions SET status = 'retrying', attempt_count = $2, execution_log = $3::jsonb, error_message = $4 WHERE id = $1`,
          [executionId, attempt, JSON.stringify(logs), msg]
        );
      } else {
        await db.query(
          `UPDATE automation_executions SET status = 'failed', attempt_count = $2, execution_log = $3::jsonb, error_message = $4, completed_at = NOW() WHERE id = $1`,
          [executionId, attempt, JSON.stringify(logs), msg]
        );
      }
    }
  }
}

async function runSingleAction(
  action: AutomationAction,
  event: AutomationEvent
): Promise<Record<string, unknown>> {
  const db = await getDb();
  const ownerId = (event.payload.owner_id as string | undefined) || null;

  switch (action.type) {
    case 'create_task':
    case 'create_followup': {
      const delayHours = Number(action.delayHours || 24);
      const dueAt = new Date(Date.now() + delayHours * 3600000).toISOString();
      const subject = String(action.subject || 'Automated Follow-up Task');
      const priority = String(action.priority || 'medium');
      const actType = action.type === 'create_followup' ? 'followup' : 'task';
      const leadId = event.entityType === 'lead' ? event.entityId : null;
      const oppId = event.entityType === 'opportunity' ? event.entityId : null;

      const act = await db.query<{ id: string }>(
        `INSERT INTO activities (organization_id, activity_type, subject, status, priority, due_at, assigned_to, lead_id, opportunity_id, metadata)
         VALUES ($1,$2,$3,'pending',$4,$5,$6,$7,$8,'{"createdByAutomation":true}'::jsonb) RETURNING id`,
        [event.organizationId, actType, subject, priority, dueAt, ownerId, leadId, oppId]
      );
      await db.query(
        `INSERT INTO tasks (organization_id, activity_id, is_followup) VALUES ($1, $2, $3)`,
        [event.organizationId, act.rows[0].id, actType === 'followup']
      );
      return { activityId: act.rows[0].id, dueAt };
    }

    case 'assign_lead': {
      const targetUserId = String(action.userId || ownerId || '');
      if (event.entityType === 'lead' && targetUserId) {
        await db.query(
          `UPDATE leads SET owner_id = $1, updated_at = NOW() WHERE id = $2 AND organization_id = $3`,
          [targetUserId, event.entityId, event.organizationId]
        );
      }
      return { assignedTo: targetUserId };
    }

    case 'change_lead_status': {
      const newStatus = String(action.status || 'contacted');
      if (event.entityType === 'lead') {
        await db.query(
          `UPDATE leads SET status = $1, updated_at = NOW() WHERE id = $2 AND organization_id = $3`,
          [newStatus, event.entityId, event.organizationId]
        );
      }
      return { status: newStatus };
    }

    case 'update_opportunity_field': {
      const field = String(action.field || '');
      if (event.entityType === 'opportunity' && field === 'forecast_category' && action.value) {
        await db.query(
          `UPDATE opportunities SET forecast_category = $1, updated_at = NOW() WHERE id = $2 AND organization_id = $3`,
          [String(action.value), event.entityId, event.organizationId]
        );
      }
      return { field, value: action.value };
    }

    case 'send_notification':
    case 'escalate_to_manager': {
      let recipientId = ownerId;
      if (action.type === 'escalate_to_manager') {
        const mgr = await db.query<{ id: string }>(
          `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
           WHERE u.organization_id = $1 AND r.code IN ('sales_manager', 'crm_admin') AND u.is_active = TRUE
           LIMIT 1`,
          [event.organizationId]
        );
        if (mgr.rows.length > 0) recipientId = mgr.rows[0].id;
      }
      if (recipientId) {
        await db.query(
          `INSERT INTO notifications (organization_id, user_id, title, message, category, entity_type, entity_id)
           VALUES ($1, $2, $3, $4, 'automation', $5, $6)`,
          [
            event.organizationId,
            recipientId,
            action.type === 'escalate_to_manager' ? 'Manager Escalation' : 'Automation Alert',
            String(action.message || 'Workflow automation triggered.'),
            event.entityType,
            event.entityId,
          ]
        );
      }
      return { notifiedUserId: recipientId };
    }

    case 'schedule_delayed_action': {
      const delayMinutes = Number(action.delayMinutes || 60);
      return { scheduledFor: new Date(Date.now() + delayMinutes * 60000).toISOString() };
    }

    default:
      return { ignored: true };
  }
}

/**
 * Minimal, idempotent PostgreSQL-backed recovery for automation executions interrupted
 * by container or Render Valkey restarts. Only touches rows in 'queued' or 'retrying'
 * with remaining attempts; completed/failed/skipped rows are never re-run.
 */
export async function recoverInterruptedAutomationExecutions(): Promise<{
  recovered: number;
  failed: number;
}> {
  const db = await getDb();
  const stuck = await db.query<{
    id: string;
    organization_id: string;
    rule_id: string;
    entity_type: AutomationEvent['entityType'];
    entity_id: string;
    depth: number;
    trigger_type: AutomationTriggerType;
    actions: AutomationAction[];
  }>(
    `SELECT ae.id, ae.organization_id, ae.rule_id, ae.entity_type, ae.entity_id, ae.depth,
            ar.trigger_type, ar.actions
     FROM automation_executions ae
     JOIN automation_rules ar ON ar.id = ae.rule_id
     WHERE ae.status IN ('queued', 'retrying')
       AND ae.attempt_count < ae.max_attempts
       AND ar.is_active = TRUE
     ORDER BY ae.created_at ASC
     LIMIT 25`
  );

  let recovered = 0;
  let failed = 0;

  for (const row of stuck.rows) {
    await executeActionsWithRetry(
      row.id,
      row.rule_id,
      row.actions,
      {
        organizationId: row.organization_id,
        triggerType: row.trigger_type,
        entityType: row.entity_type || 'lead',
        entityId: row.entity_id,
        payload: {},
        depth: row.depth,
      },
      row.depth
    );

    const check = await db.query<{ status: string }>(
      'SELECT status FROM automation_executions WHERE id = $1',
      [row.id]
    );
    if (check.rows[0]?.status === 'completed') recovered++;
    else failed++;
  }

  if (stuck.rows.length > 0) {
    logger.info('Completed PostgreSQL automation execution recovery sweep', { recovered, failed });
  }
  return { recovered, failed };
}
