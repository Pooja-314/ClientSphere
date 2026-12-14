import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { buildVisibilityClause, requireAuth, requirePermission } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { computeLeadScore, normalizeDomain, normalizeEmail, normalizeName, normalizePhone } from '../../utils/normalize.js';
import { recordAuditLog } from '../../middleware/audit.js';
import { dispatchAutomationEvent } from '../automations/automation.engine.js';
import { idempotencyMiddleware } from '../../middleware/idempotency.js';

export const leadsRouter = Router();
leadsRouter.use(requireAuth);

const leadCreateSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  email: z.string().email().optional().nullable().or(z.literal('')),
  phone: z.string().max(40).optional().nullable(),
  companyName: z.string().max(200).optional().nullable(),
  companyDomain: z.string().max(180).optional().nullable(),
  jobTitle: z.string().max(140).optional().nullable(),
  industry: z.string().max(120).optional().nullable(),
  status: z.string().min(1).max(50).default('new'),
  source: z.string().min(1).max(80).default('website'),
  estimatedValue: z.number().min(0).optional().nullable(),
  ownerId: z.string().uuid().optional().nullable(),
  teamId: z.string().uuid().optional().nullable(),
});

const leadUpdateSchema = leadCreateSchema.partial().extend({
  version: z.number().int().positive().optional(),
});

leadsRouter.get('/', requirePermission('leads:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
    const offset = (page - 1) * limit;

    const params: unknown[] = [req.user!.organizationId];
    const vis = buildVisibilityClause(req.user!, 'l', params, { openToMarketing: true });
    const where: string[] = ['l.organization_id = $1', 'l.deleted_at IS NULL', vis];

    if (req.query.status) {
      params.push(String(req.query.status));
      where.push(`l.status = $${params.length}`);
    }
    if (req.query.source) {
      params.push(String(req.query.source));
      where.push(`l.source = $${params.length}`);
    }
    if (req.query.ownerId) {
      params.push(String(req.query.ownerId));
      where.push(`l.owner_id = $${params.length}`);
    }
    if (req.query.search) {
      params.push(`%${String(req.query.search).toLowerCase()}%`);
      where.push(`(LOWER(l.first_name || ' ' || l.last_name) LIKE $${params.length} OR LOWER(COALESCE(l.email,'')) LIKE $${params.length} OR LOWER(COALESCE(l.company_name,'')) LIKE $${params.length})`);
    }

    const whereSql = where.join(' AND ');
    const countRes = await db.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM leads l WHERE ${whereSql}`, params);

    params.push(limit, offset);
    const dataRes = await db.query(
      `SELECT l.*, u.first_name AS owner_first_name, u.last_name AS owner_last_name
       FROM leads l
       LEFT JOIN users u ON u.id = l.owner_id
       WHERE ${whereSql}
       ORDER BY l.score DESC, l.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({
      data: dataRes.rows,
      pagination: { page, limit, total: Number(countRes.rows[0]?.cnt || 0) },
    });
  } catch (err) {
    next(err);
  }
});

leadsRouter.get('/statuses', requirePermission('leads:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const r = await db.query(
      'SELECT * FROM lead_status_configs WHERE organization_id = $1 ORDER BY sort_order ASC',
      [req.user!.organizationId]
    );
    res.json({ data: r.rows });
  } catch (err) {
    next(err);
  }
});

leadsRouter.post('/', requirePermission('leads:write'), idempotencyMiddleware, async (req, res, next) => {
  try {
    const body = leadCreateSchema.parse(req.body);
    const db = await getDb();
    const orgId = req.user!.organizationId;
    const ownerId = body.ownerId ?? req.user!.userId;
    const teamId = body.teamId ?? (req.user!.teamIds[0] || null);

    const scored = computeLeadScore({
      email: body.email || null,
      phone: body.phone || null,
      company_name: body.companyName || null,
      job_title: body.jobTitle || null,
      source: body.source,
      estimated_value: body.estimatedValue ?? null,
      industry: body.industry || null,
    });

    const inserted = await db.query<{ id: string; score: number; status: string }>(
      `INSERT INTO leads (
        organization_id, first_name, last_name, normalized_name, email, normalized_email,
        phone, normalized_phone, company_name, company_domain, normalized_domain,
        job_title, industry, status, source, score, score_factors, estimated_value, owner_id, team_id
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18,$19,$20)
      RETURNING *`,
      [
        orgId,
        body.firstName.trim(),
        body.lastName.trim(),
        normalizeName(body.firstName, body.lastName),
        body.email || null,
        normalizeEmail(body.email),
        body.phone || null,
        normalizePhone(body.phone),
        body.companyName || null,
        body.companyDomain || null,
        normalizeDomain(body.companyDomain),
        body.jobTitle || null,
        body.industry || null,
        body.status,
        body.source,
        scored.score,
        JSON.stringify(scored.factors),
        body.estimatedValue ?? null,
        ownerId,
        teamId,
      ]
    );

    const lead = inserted.rows[0];
    await recordAuditLog({
      organizationId: orgId,
      actorId: req.user!.userId,
      actorRole: req.user!.roleCode,
      action: 'lead.created',
      resourceType: 'lead',
      resourceId: lead.id,
      correlationId: req.correlationId,
    });

    await dispatchAutomationEvent({
      organizationId: orgId,
      triggerType: 'lead_created',
      entityType: 'lead',
      entityId: lead.id,
      payload: { ...lead, owner_id: ownerId },
    });

    res.status(201).json({ data: lead });
  } catch (err) {
    next(err);
  }
});

leadsRouter.get('/:id', requirePermission('leads:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const params: unknown[] = [req.params.id, req.user!.organizationId];
    const vis = buildVisibilityClause(req.user!, 'l', params, { openToMarketing: true });

    const r = await db.query(
      `SELECT l.*, u.first_name AS owner_first_name, u.last_name AS owner_last_name
       FROM leads l LEFT JOIN users u ON u.id = l.owner_id
       WHERE l.id = $1 AND l.organization_id = $2 AND l.deleted_at IS NULL AND ${vis}`,
      params
    );
    if (r.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Lead not found.');

    const [history, notes, activities] = await Promise.all([
      db.query('SELECT * FROM lead_history WHERE lead_id = $1 AND organization_id = $2 ORDER BY created_at DESC', [req.params.id, req.user!.organizationId]),
      db.query('SELECT n.*, u.first_name, u.last_name FROM notes n LEFT JOIN users u ON u.id = n.author_id WHERE n.entity_type = \'lead\' AND n.entity_id = $1 AND n.organization_id = $2 ORDER BY n.created_at DESC', [req.params.id, req.user!.organizationId]),
      db.query('SELECT * FROM activities WHERE lead_id = $1 AND organization_id = $2 ORDER BY created_at DESC', [req.params.id, req.user!.organizationId]),
    ]);

    res.json({ data: r.rows[0], history: history.rows, notes: notes.rows, activities: activities.rows });
  } catch (err) {
    next(err);
  }
});

leadsRouter.patch('/:id', requirePermission('leads:write'), async (req, res, next) => {
  try {
    const body = leadUpdateSchema.parse(req.body);
    const db = await getDb();
    const orgId = req.user!.organizationId;

    const visParams: unknown[] = [req.params.id, orgId];
    const vis = buildVisibilityClause(req.user!, 'l', visParams, { openToMarketing: true });
    const existingRes = await db.query<Record<string, unknown>>(
      `SELECT l.* FROM leads l WHERE l.id = $1 AND l.organization_id = $2 AND l.deleted_at IS NULL AND ${vis}`,
      visParams
    );
    if (existingRes.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Lead not found or access denied.');
    const existing = existingRes.rows[0];

    if (body.version !== undefined && Number(existing.version) !== body.version) {
      throw new AppError(409, 'OPTIMISTIC_LOCK_CONFLICT', 'Lead was modified by another user. Refresh and retry.');
    }

    const firstName = body.firstName ?? String(existing.first_name);
    const lastName = body.lastName ?? String(existing.last_name);
    const email = body.email !== undefined ? (body.email || null) : (existing.email as string | null);
    const phone = body.phone !== undefined ? (body.phone || null) : (existing.phone as string | null);
    const companyName = body.companyName !== undefined ? (body.companyName || null) : (existing.company_name as string | null);
    const companyDomain = body.companyDomain !== undefined ? (body.companyDomain || null) : (existing.company_domain as string | null);
    const jobTitle = body.jobTitle !== undefined ? (body.jobTitle || null) : (existing.job_title as string | null);
    const industry = body.industry !== undefined ? (body.industry || null) : (existing.industry as string | null);
    const status = body.status ?? String(existing.status);
    const source = body.source ?? String(existing.source);
    const estimatedValue = body.estimatedValue !== undefined ? body.estimatedValue : (existing.estimated_value as number | null);
    const ownerId = body.ownerId !== undefined ? body.ownerId : (existing.owner_id as string | null);

    const scored = computeLeadScore({
      email,
      phone,
      company_name: companyName,
      job_title: jobTitle,
      source,
      estimated_value: estimatedValue ? Number(estimatedValue) : null,
      industry,
    });

    const updated = await db.query<Record<string, unknown>>(
      `UPDATE leads SET
        first_name = $1, last_name = $2, normalized_name = $3, email = $4, normalized_email = $5,
        phone = $6, normalized_phone = $7, company_name = $8, company_domain = $9, normalized_domain = $10,
        job_title = $11, industry = $12, status = $13, source = $14, score = $15, score_factors = $16::jsonb,
        estimated_value = $17, owner_id = $18, version = version + 1, updated_at = NOW()
       WHERE id = $19 AND organization_id = $20 AND version = $21
       RETURNING *`,
      [
        firstName, lastName, normalizeName(firstName, lastName), email, normalizeEmail(email),
        phone, normalizePhone(phone), companyName, companyDomain, normalizeDomain(companyDomain),
        jobTitle, industry, status, source, scored.score, JSON.stringify(scored.factors),
        estimatedValue, ownerId, req.params.id, orgId, existing.version,
      ]
    );

    if (updated.rows.length === 0) {
      throw new AppError(409, 'OPTIMISTIC_LOCK_CONFLICT', 'Concurrent update detected.');
    }

    if (existing.status !== status) {
      await db.query(
        `INSERT INTO lead_history (organization_id, lead_id, changed_by, field_name, old_value, new_value)
         VALUES ($1,$2,$3,'status',$4,$5)`,
        [orgId, req.params.id, req.user!.userId, String(existing.status), status]
      );
      await dispatchAutomationEvent({
        organizationId: orgId,
        triggerType: 'lead_status_changed',
        entityType: 'lead',
        entityId: req.params.id,
        payload: { ...updated.rows[0], previous_status: existing.status },
      });
    }

    res.json({ data: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

leadsRouter.post('/:id/notes', requirePermission('leads:write'), async (req, res, next) => {
  try {
    const { content } = z.object({ content: z.string().min(1).max(4000) }).parse(req.body);
    const db = await getDb();
    const visParams: unknown[] = [req.params.id, req.user!.organizationId];
    const vis = buildVisibilityClause(req.user!, 'l', visParams, { openToMarketing: true });
    const check = await db.query(`SELECT l.id FROM leads l WHERE l.id = $1 AND l.organization_id = $2 AND l.deleted_at IS NULL AND ${vis}`, visParams);
    if (check.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Lead not found or access denied.');
    const note = await db.query(
      `INSERT INTO notes (organization_id, entity_type, entity_id, author_id, content)
       VALUES ($1, 'lead', $2, $3, $4) RETURNING *`,
      [req.user!.organizationId, req.params.id, req.user!.userId, content]
    );
    res.status(201).json({ data: note.rows[0] });
  } catch (err) {
    next(err);
  }
});

// Transactional Lead Conversion -> Contact + Company + Opportunity
leadsRouter.post('/:id/convert', requirePermission('leads:convert'), idempotencyMiddleware, async (req, res, next) => {
  try {
    const body = z.object({
      opportunityName: z.string().min(2).max(200).optional(),
      amount: z.number().min(0).optional(),
      pipelineId: z.string().uuid().optional(),
      createOpportunity: z.boolean().default(true),
    }).parse(req.body || {});

    const db = await getDb();
    const orgId = req.user!.organizationId;

    const result = await db.transaction(async (tx) => {
      const visParams: unknown[] = [req.params.id, orgId];
      const vis = buildVisibilityClause(req.user!, 'l', visParams, { openToMarketing: true });
      const leadRes = await tx.query<Record<string, unknown>>(
        `SELECT l.* FROM leads l WHERE l.id = $1 AND l.organization_id = $2 AND l.deleted_at IS NULL AND ${vis}`,
        visParams
      );
      if (leadRes.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Lead not found or access denied.');
      const lead = leadRes.rows[0];
      if (lead.status === 'converted' || lead.converted_at) {
        throw new AppError(409, 'ALREADY_CONVERTED', 'Lead has already been converted.');
      }

      // 1. Find or create Company
      let companyId: string | null = null;
      if (lead.company_name) {
        const existingComp = lead.normalized_domain
          ? await tx.query<{ id: string }>(
              'SELECT id FROM companies WHERE organization_id = $1 AND normalized_domain = $2 AND deleted_at IS NULL LIMIT 1',
              [orgId, lead.normalized_domain]
            )
          : { rows: [] };

        if (existingComp.rows.length > 0) {
          companyId = existingComp.rows[0].id;
        } else {
          const comp = await tx.query<{ id: string }>(
            `INSERT INTO companies (organization_id, name, domain, normalized_domain, industry, owner_id, team_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
            [orgId, lead.company_name, lead.company_domain, lead.normalized_domain, lead.industry, lead.owner_id || req.user!.userId, lead.team_id]
          );
          companyId = comp.rows[0].id;
        }
      }

      // 2. Create Contact
      const contact = await tx.query<{ id: string }>(
        `INSERT INTO contacts (organization_id, first_name, last_name, normalized_name, email, normalized_email, phone, normalized_phone, job_title, owner_id, team_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [orgId, lead.first_name, lead.last_name, lead.normalized_name, lead.email, lead.normalized_email, lead.phone, lead.normalized_phone, lead.job_title, lead.owner_id || req.user!.userId, lead.team_id]
      );
      const contactId = contact.rows[0].id;

      // 3. Link Contact <-> Company (many-to-many)
      if (companyId) {
        await tx.query(
          `INSERT INTO contact_companies (organization_id, contact_id, company_id, relationship_role, is_primary)
           VALUES ($1,$2,$3,$4,TRUE) ON CONFLICT DO NOTHING`,
          [orgId, contactId, companyId, lead.job_title || 'Primary Contact']
        );
      }

      // 4. Create Opportunity (optional, default true)
      let opportunityId: string | null = null;
      if (body.createOpportunity) {
        const pipeRes = body.pipelineId
          ? await tx.query<{ id: string }>('SELECT id FROM pipelines WHERE id = $1 AND organization_id = $2', [body.pipelineId, orgId])
          : await tx.query<{ id: string }>('SELECT id FROM pipelines WHERE organization_id = $1 ORDER BY is_default DESC, created_at ASC LIMIT 1', [orgId]);

        if (pipeRes.rows.length === 0) throw new AppError(400, 'NO_PIPELINE', 'No active pipeline configured for organization.');
        const pipelineId = pipeRes.rows[0].id;

        const stageRes = await tx.query<{ id: string; default_probability: number }>(
          `SELECT id, default_probability FROM pipeline_stages WHERE pipeline_id = $1 AND stage_type = 'open' ORDER BY sort_order ASC LIMIT 1`,
          [pipelineId]
        );
        if (stageRes.rows.length === 0) throw new AppError(400, 'NO_STAGE', 'Pipeline has no open stages.');

        const oppName = body.opportunityName || `${lead.company_name || `${lead.first_name} ${lead.last_name}`} Opportunity`;
        const oppAmount = body.amount ?? Number(lead.estimated_value || 25000);

        const opp = await tx.query<{ id: string }>(
          `INSERT INTO opportunities (organization_id, name, pipeline_id, stage_id, company_id, primary_contact_id, owner_id, team_id, amount, probability, status, forecast_category)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'open','pipeline') RETURNING id`,
          [orgId, oppName, pipelineId, stageRes.rows[0].id, companyId, contactId, lead.owner_id || req.user!.userId, lead.team_id, oppAmount, stageRes.rows[0].default_probability]
        );
        opportunityId = opp.rows[0].id;

        await tx.query(
          `INSERT INTO opportunity_stage_history (organization_id, opportunity_id, to_stage_id, changed_by, notes)
           VALUES ($1,$2,$3,$4,'Created from lead conversion')`,
          [orgId, opportunityId, stageRes.rows[0].id, req.user!.userId]
        );
      }

      // 5. Mark Lead Converted
      await tx.query(
        `UPDATE leads SET status = 'converted', converted_contact_id = $1, converted_company_id = $2,
         converted_opportunity_id = $3, converted_at = NOW(), updated_at = NOW()
         WHERE id = $4 AND organization_id = $5`,
        [contactId, companyId, opportunityId, req.params.id, orgId]
      );

      await tx.query(
        `INSERT INTO lead_history (organization_id, lead_id, changed_by, field_name, old_value, new_value, reason)
         VALUES ($1,$2,$3,'status',$4,'converted','Lead converted to CRM records')`,
        [orgId, req.params.id, req.user!.userId, String(lead.status)]
      );

      return { contactId, companyId, opportunityId };
    });

    await recordAuditLog({
      organizationId: orgId,
      actorId: req.user!.userId,
      actorRole: req.user!.roleCode,
      action: 'lead.converted',
      resourceType: 'lead',
      resourceId: req.params.id,
      correlationId: req.correlationId,
      changes: result,
    });

    res.status(201).json({ data: result });
  } catch (err) {
    next(err);
  }
});

leadsRouter.delete('/:id', requirePermission('leads:delete'), async (req, res, next) => {
  try {
    const db = await getDb();
    const r = await db.query(
      `UPDATE leads SET deleted_at = NOW() WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL RETURNING id`,
      [req.params.id, req.user!.organizationId]
    );
    if (r.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Lead not found.');
    await recordAuditLog({
      organizationId: req.user!.organizationId,
      actorId: req.user!.userId,
      actorRole: req.user!.roleCode,
      action: 'lead.deleted',
      resourceType: 'lead',
      resourceId: req.params.id,
      correlationId: req.correlationId,
    });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});
