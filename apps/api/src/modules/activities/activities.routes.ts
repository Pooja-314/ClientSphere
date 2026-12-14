import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';

export const activitiesRouter = Router();
activitiesRouter.use(requireAuth);

const createActivitySchema = z.object({
  activityType: z.enum(['task', 'call', 'email', 'meeting', 'followup', 'note']),
  subject: z.string().min(1).max(255),
  description: z.string().max(4000).optional().nullable(),
  status: z.enum(['pending', 'in_progress', 'completed', 'cancelled', 'overdue']).default('pending'),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  dueAt: z.string().optional().nullable(),
  assignedTo: z.string().uuid().optional().nullable(),
  leadId: z.string().uuid().optional().nullable(),
  contactId: z.string().uuid().optional().nullable(),
  companyId: z.string().uuid().optional().nullable(),
  opportunityId: z.string().uuid().optional().nullable(),
  callMeta: z.object({
    direction: z.enum(['inbound', 'outbound']).default('outbound'),
    phoneNumber: z.string().max(40).optional(),
    durationSeconds: z.number().int().min(0).default(0),
    outcome: z.string().max(60).optional(),
  }).optional(),
  emailMeta: z.object({
    toEmail: z.string().email(),
    bodyText: z.string().max(10000).optional(),
    deliveryStatus: z.enum(['draft', 'approved', 'queued', 'sent', 'failed', 'received']).default('draft'),
  }).optional(),
});

activitiesRouter.get('/', requirePermission('activities:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const orgId = req.user!.organizationId;
    const params: unknown[] = [orgId];
    const where = ['a.organization_id = $1'];

    if (req.query.type) {
      params.push(String(req.query.type));
      where.push(`a.activity_type = $${params.length}`);
    }
    if (req.query.status) {
      params.push(String(req.query.status));
      where.push(`a.status = $${params.length}`);
    }
    if (req.query.assignedTo) {
      params.push(String(req.query.assignedTo));
      where.push(`a.assigned_to = $${params.length}`);
    }

    const r = await db.query(
      `SELECT a.*, u.first_name AS assignee_first_name, u.last_name AS assignee_last_name,
              c.direction AS call_direction, c.phone_number, c.duration_seconds, c.outcome AS call_outcome,
              e.to_email, e.delivery_status AS email_status, e.body_text AS email_body
       FROM activities a
       LEFT JOIN users u ON u.id = a.assigned_to
       LEFT JOIN calls c ON c.activity_id = a.id
       LEFT JOIN email_activities e ON e.activity_id = a.id
       WHERE ${where.join(' AND ')}
       ORDER BY COALESCE(a.due_at, a.created_at) ASC`,
      params
    );
    res.json({ data: r.rows });
  } catch (err) {
    next(err);
  }
});

activitiesRouter.post('/', requirePermission('activities:write'), async (req, res, next) => {
  try {
    const body = createActivitySchema.parse(req.body);
    const db = await getDb();
    const orgId = req.user!.organizationId;

    const created = await db.transaction(async (tx) => {
      const r = await tx.query<{ id: string }>(
        `INSERT INTO activities (
          organization_id, activity_type, subject, description, status, priority, due_at,
          completed_at, assigned_to, created_by, lead_id, contact_id, company_id, opportunity_id
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
        [
          orgId, body.activityType, body.subject.trim(), body.description || null, body.status, body.priority,
          body.dueAt || null, body.status === 'completed' ? new Date().toISOString() : null,
          body.assignedTo || req.user!.userId, req.user!.userId,
          body.leadId || null, body.contactId || null, body.companyId || null, body.opportunityId || null,
        ]
      );
      const actId = r.rows[0].id;

      if (body.activityType === 'task' || body.activityType === 'followup') {
        await tx.query('INSERT INTO tasks (organization_id, activity_id, is_followup) VALUES ($1,$2,$3)', [
          orgId, actId, body.activityType === 'followup',
        ]);
      } else if (body.activityType === 'call') {
        await tx.query(
          'INSERT INTO calls (organization_id, activity_id, direction, phone_number, duration_seconds, outcome) VALUES ($1,$2,$3,$4,$5,$6)',
          [orgId, actId, body.callMeta?.direction || 'outbound', body.callMeta?.phoneNumber || null, body.callMeta?.durationSeconds || 0, body.callMeta?.outcome || null]
        );
      } else if (body.activityType === 'email' && body.emailMeta) {
        await tx.query(
          'INSERT INTO email_activities (organization_id, activity_id, from_email, to_email, body_text, delivery_status) VALUES ($1,$2,$3,$4,$5,$6)',
          [orgId, actId, req.user!.email, body.emailMeta.toEmail, body.emailMeta.bodyText || '', body.emailMeta.deliveryStatus]
        );
      }
      return r.rows[0];
    });

    res.status(201).json({ data: created });
  } catch (err) {
    next(err);
  }
});

activitiesRouter.patch('/:id/status', requirePermission('activities:write'), async (req, res, next) => {
  try {
    const { status } = z.object({ status: z.enum(['pending', 'in_progress', 'completed', 'cancelled', 'overdue']) }).parse(req.body);
    const db = await getDb();
    const r = await db.query(
      `UPDATE activities SET status = $1, completed_at = CASE WHEN $1 = 'completed' THEN NOW() ELSE completed_at END, updated_at = NOW()
       WHERE id = $2 AND organization_id = $3 RETURNING *`,
      [status, req.params.id, req.user!.organizationId]
    );
    if (r.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Activity not found.');
    res.json({ data: r.rows[0] });
  } catch (err) {
    next(err);
  }
});
