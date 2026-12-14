import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { dispatchAutomationEvent } from './automation.engine.js';

export const automationsRouter = Router();
automationsRouter.use(requireAuth);

const ruleSchema = z.object({
  name: z.string().min(2).max(160),
  description: z.string().max(1000).optional().nullable(),
  triggerType: z.enum([
    'lead_created', 'lead_status_changed', 'opportunity_created',
    'opportunity_stage_changed', 'task_overdue', 'followup_due',
    'contact_updated', 'scheduled',
  ]),
  conditions: z.array(z.object({
    field: z.string().min(1),
    operator: z.enum(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'contains', 'in']),
    value: z.unknown(),
  })).default([]),
  actions: z.array(z.object({
    type: z.enum([
      'assign_lead', 'change_lead_status', 'create_task', 'create_followup',
      'send_notification', 'update_opportunity_field', 'schedule_delayed_action', 'escalate_to_manager',
    ]),
  }).passthrough()).min(1),
  isActive: z.boolean().default(true),
  maxExecutionsPerEntity: z.number().int().min(1).max(50).default(10),
  cooldownSeconds: z.number().int().min(0).max(86400).default(60),
});

automationsRouter.get('/rules', requirePermission('automations:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const r = await db.query(
      'SELECT * FROM automation_rules WHERE organization_id = $1 ORDER BY is_template DESC, created_at DESC',
      [req.user!.organizationId]
    );
    res.json({ data: r.rows });
  } catch (err) {
    next(err);
  }
});

automationsRouter.post('/rules', requirePermission('automations:write'), async (req, res, next) => {
  try {
    const body = ruleSchema.parse(req.body);
    const db = await getDb();
    const r = await db.query(
      `INSERT INTO automation_rules (
        organization_id, name, description, trigger_type, conditions, actions,
        is_active, max_executions_per_entity, cooldown_seconds, created_by
      ) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9,$10) RETURNING *`,
      [
        req.user!.organizationId, body.name.trim(), body.description || null, body.triggerType,
        JSON.stringify(body.conditions), JSON.stringify(body.actions), body.isActive,
        body.maxExecutionsPerEntity, body.cooldownSeconds, req.user!.userId,
      ]
    );
    res.status(201).json({ data: r.rows[0] });
  } catch (err) {
    next(err);
  }
});

automationsRouter.patch('/rules/:id/toggle', requirePermission('automations:write'), async (req, res, next) => {
  try {
    const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
    const db = await getDb();
    const r = await db.query(
      'UPDATE automation_rules SET is_active = $1, updated_at = NOW() WHERE id = $2 AND organization_id = $3 RETURNING *',
      [isActive, req.params.id, req.user!.organizationId]
    );
    if (r.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Automation rule not found.');
    res.json({ data: r.rows[0] });
  } catch (err) {
    next(err);
  }
});

automationsRouter.get('/executions', requirePermission('automations:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const r = await db.query(
      `SELECT ae.*, ar.name AS rule_name, ar.trigger_type
       FROM automation_executions ae
       JOIN automation_rules ar ON ar.id = ae.rule_id
       WHERE ae.organization_id = $1
       ORDER BY ae.created_at DESC LIMIT 100`,
      [req.user!.organizationId]
    );
    res.json({ data: r.rows });
  } catch (err) {
    next(err);
  }
});

automationsRouter.post('/test-trigger', requirePermission('automations:write'), async (req, res, next) => {
  try {
    const body = z.object({
      triggerType: ruleSchema.shape.triggerType,
      entityType: z.enum(['lead', 'contact', 'company', 'opportunity', 'activity']).default('lead'),
      entityId: z.string().uuid(),
      payload: z.record(z.unknown()).default({}),
      depth: z.number().int().min(0).default(0),
    }).parse(req.body);

    const result = await dispatchAutomationEvent({
      organizationId: req.user!.organizationId,
      triggerType: body.triggerType,
      entityType: body.entityType,
      entityId: body.entityId,
      payload: { ...body.payload, owner_id: req.user!.userId },
      depth: body.depth,
    });
    res.json({ data: result });
  } catch (err) {
    next(err);
  }
});
