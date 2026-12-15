import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { buildVisibilityClause, requireAuth, requirePermission } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { recordAuditLog } from '../../middleware/audit.js';
import { dispatchAutomationEvent } from '../automations/automation.engine.js';

export const opportunitiesRouter = Router();
opportunitiesRouter.use(requireAuth);

const createOppSchema = z.object({
  name: z.string().min(2).max(200),
  pipelineId: z.string().uuid().optional(),
  stageId: z.string().uuid().optional(),
  companyId: z.string().uuid().optional().nullable(),
  primaryContactId: z.string().uuid().optional().nullable(),
  amount: z.number().min(0).default(0),
  probability: z.number().int().min(0).max(100).optional(),
  expectedCloseDate: z.string().optional().nullable(),
  forecastCategory: z.enum(['omitted', 'pipeline', 'best_case', 'commit', 'closed']).default('pipeline'),
  competitorInfo: z.string().max(1000).optional().nullable(),
  description: z.string().max(3000).optional().nullable(),
});

opportunitiesRouter.get('/pipelines', requirePermission('pipelines:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const pipes = await db.query(
      'SELECT * FROM pipelines WHERE organization_id = $1 AND is_active = TRUE ORDER BY is_default DESC, created_at ASC',
      [req.user!.organizationId]
    );
    const stages = await db.query(
      'SELECT * FROM pipeline_stages WHERE organization_id = $1 ORDER BY sort_order ASC',
      [req.user!.organizationId]
    );

    const data = pipes.rows.map((p) => ({
      ...p,
      stages: stages.rows.filter((s) => s.pipeline_id === p.id),
    }));
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

opportunitiesRouter.get('/kanban', requirePermission('opportunities:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const orgId = req.user!.organizationId;
    let pipelineId = req.query.pipelineId ? String(req.query.pipelineId) : null;

    if (!pipelineId) {
      const def = await db.query<{ id: string }>(
        'SELECT id FROM pipelines WHERE organization_id = $1 ORDER BY is_default DESC, created_at ASC LIMIT 1',
        [orgId]
      );
      if (def.rows.length === 0) return res.json({ pipeline: null, stages: [], totals: { count: 0, totalValue: 0, weightedValue: 0 } });
      pipelineId = def.rows[0].id;
    }

    const pipeRes = await db.query('SELECT * FROM pipelines WHERE id = $1 AND organization_id = $2', [pipelineId, orgId]);
    if (pipeRes.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Pipeline not found.');

    const stagesRes = await db.query<{ id: string; name: string; code: string; sort_order: number; default_probability: number; stage_type: string; color: string }>(
      'SELECT * FROM pipeline_stages WHERE pipeline_id = $1 AND organization_id = $2 ORDER BY sort_order ASC',
      [pipelineId, orgId]
    );

    const params: unknown[] = [orgId, pipelineId];
    const vis = buildVisibilityClause(req.user!, 'o', params, { allowOpportunityTeam: true, openToSupport: true });
    const where = ['o.organization_id = $1', 'o.pipeline_id = $2', 'o.deleted_at IS NULL', vis];

    if (req.query.ownerId) {
      params.push(String(req.query.ownerId));
      where.push(`o.owner_id = $${params.length}`);
    }
    if (req.query.status) {
      params.push(String(req.query.status));
      where.push(`o.status = $${params.length}`);
    }

    const oppsRes = await db.query<Record<string, unknown>>(
      `SELECT o.*, co.name AS company_name,
              u.first_name AS owner_first_name, u.last_name AS owner_last_name,
              (SELECT COUNT(*)::int FROM opportunity_team_members otm WHERE otm.opportunity_id = o.id) AS team_member_count
       FROM opportunities o
       LEFT JOIN companies co ON co.id = o.company_id
       LEFT JOIN users u ON u.id = o.owner_id
       WHERE ${where.join(' AND ')}
       ORDER BY o.amount DESC, o.updated_at DESC`,
      params
    );

    let totalValue = 0;
    let weightedValue = 0;

    const stages = stagesRes.rows.map((st) => {
      const items = oppsRes.rows.filter((o) => o.stage_id === st.id);
      const stageTotal = items.reduce((s, o) => s + Number(o.amount || 0), 0);
      const stageWeighted = items.reduce((s, o) => s + Number(o.amount || 0) * (Number(o.probability || 0) / 100), 0);
      totalValue += stageTotal;
      weightedValue += stageWeighted;
      return {
        ...st,
        opportunities: items,
        count: items.length,
        totalValue: Number(stageTotal.toFixed(2)),
        weightedValue: Number(stageWeighted.toFixed(2)),
      };
    });

    res.json({
      pipeline: pipeRes.rows[0],
      stages,
      totals: {
        count: oppsRes.rows.length,
        totalValue: Number(totalValue.toFixed(2)),
        weightedValue: Number(weightedValue.toFixed(2)),
      },
    });
  } catch (err) {
    next(err);
  }
});

opportunitiesRouter.get('/', requirePermission('opportunities:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const params: unknown[] = [req.user!.organizationId];
    const vis = buildVisibilityClause(req.user!, 'o', params, { allowOpportunityTeam: true, openToSupport: true });
    const where = ['o.organization_id = $1', 'o.deleted_at IS NULL', vis];

    if (req.query.status) {
      params.push(String(req.query.status));
      where.push(`o.status = $${params.length}`);
    }
    if (req.query.pipelineId) {
      params.push(String(req.query.pipelineId));
      where.push(`o.pipeline_id = $${params.length}`);
    }
    if (req.query.search) {
      params.push(`%${String(req.query.search).toLowerCase()}%`);
      where.push(`LOWER(o.name) LIKE $${params.length}`);
    }

    const r = await db.query(
      `SELECT o.*, ps.name AS stage_name, ps.code AS stage_code, ps.color AS stage_color,
              p.name AS pipeline_name, co.name AS company_name,
              u.first_name AS owner_first_name, u.last_name AS owner_last_name
       FROM opportunities o
       JOIN pipeline_stages ps ON ps.id = o.stage_id
       JOIN pipelines p ON p.id = o.pipeline_id
       LEFT JOIN companies co ON co.id = o.company_id
       LEFT JOIN users u ON u.id = o.owner_id
       WHERE ${where.join(' AND ')}
       ORDER BY o.updated_at DESC`,
      params
    );
    res.json({ data: r.rows });
  } catch (err) {
    next(err);
  }
});

opportunitiesRouter.post('/', requirePermission('opportunities:write'), async (req, res, next) => {
  try {
    const body = createOppSchema.parse(req.body);
    const db = await getDb();
    const orgId = req.user!.organizationId;

    let pipelineId = body.pipelineId;
    if (!pipelineId) {
      const p = await db.query<{ id: string }>(
        'SELECT id FROM pipelines WHERE organization_id = $1 ORDER BY is_default DESC, created_at ASC LIMIT 1',
        [orgId]
      );
      if (p.rows.length === 0) throw new AppError(400, 'NO_PIPELINE', 'No pipeline configured.');
      pipelineId = p.rows[0].id;
    }

    let stageId = body.stageId;
    let defaultProb = 20;
    if (!stageId) {
      const s = await db.query<{ id: string; default_probability: number }>(
        'SELECT id, default_probability FROM pipeline_stages WHERE pipeline_id = $1 AND organization_id = $2 ORDER BY sort_order ASC LIMIT 1',
        [pipelineId, orgId]
      );
      if (s.rows.length === 0) throw new AppError(400, 'NO_STAGE', 'No stages found for pipeline.');
      stageId = s.rows[0].id;
      defaultProb = s.rows[0].default_probability;
    } else {
      const s = await db.query<{ default_probability: number }>(
        'SELECT default_probability FROM pipeline_stages WHERE id = $1 AND pipeline_id = $2 AND organization_id = $3',
        [stageId, pipelineId, orgId]
      );
      if (s.rows.length === 0) throw new AppError(400, 'INVALID_STAGE', 'Stage does not belong to selected pipeline.');
      defaultProb = s.rows[0].default_probability;
    }

    const opp = await db.transaction(async (tx) => {
      const r = await tx.query<{ id: string }>(
        `INSERT INTO opportunities (
          organization_id, name, pipeline_id, stage_id, company_id, primary_contact_id,
          owner_id, team_id, amount, probability, expected_close_date, forecast_category, competitor_info, description
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
        [
          orgId, body.name.trim(), pipelineId, stageId, body.companyId || null, body.primaryContactId || null,
          req.user!.userId, req.user!.teamIds[0] || null, body.amount, body.probability ?? defaultProb,
          body.expectedCloseDate || null, body.forecastCategory, body.competitorInfo || null, body.description || null,
        ]
      );
      await tx.query(
        `INSERT INTO opportunity_stage_history (organization_id, opportunity_id, to_stage_id, changed_by, notes)
         VALUES ($1,$2,$3,$4,'Opportunity created')`,
        [orgId, r.rows[0].id, stageId, req.user!.userId]
      );
      return r.rows[0];
    });

    await dispatchAutomationEvent({
      organizationId: orgId,
      triggerType: 'opportunity_created',
      entityType: 'opportunity',
      entityId: opp.id,
      payload: opp,
    });

    res.status(201).json({ data: opp });
  } catch (err) {
    next(err);
  }
});

opportunitiesRouter.get('/:id', requirePermission('opportunities:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const orgId = req.user!.organizationId;
    const params: unknown[] = [req.params.id, orgId];
    const vis = buildVisibilityClause(req.user!, 'o', params, { allowOpportunityTeam: true, openToSupport: true });

    const r = await db.query(
      `SELECT o.*, ps.name AS stage_name, ps.code AS stage_code, p.name AS pipeline_name,
              co.name AS company_name, c.first_name AS contact_first_name, c.last_name AS contact_last_name
       FROM opportunities o
       JOIN pipeline_stages ps ON ps.id = o.stage_id
       JOIN pipelines p ON p.id = o.pipeline_id
       LEFT JOIN companies co ON co.id = o.company_id
       LEFT JOIN contacts c ON c.id = o.primary_contact_id
       WHERE o.id = $1 AND o.organization_id = $2 AND o.deleted_at IS NULL AND ${vis}`,
      params
    );
    if (r.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Opportunity not found.');

    const [teamMembers, stageHistory, notes, activities] = await Promise.all([
      db.query(
        `SELECT otm.*, u.first_name, u.last_name, u.email, u.title
         FROM opportunity_team_members otm JOIN users u ON u.id = otm.user_id
         WHERE otm.opportunity_id = $1 AND otm.organization_id = $2`,
        [req.params.id, orgId]
      ),
      db.query(
        `SELECT h.*, fs.name AS from_stage_name, ts.name AS to_stage_name, u.first_name, u.last_name
         FROM opportunity_stage_history h
         LEFT JOIN pipeline_stages fs ON fs.id = h.from_stage_id
         JOIN pipeline_stages ts ON ts.id = h.to_stage_id
         LEFT JOIN users u ON u.id = h.changed_by
         WHERE h.opportunity_id = $1 AND h.organization_id = $2
         ORDER BY h.created_at DESC`,
        [req.params.id, orgId]
      ),
      db.query("SELECT * FROM notes WHERE entity_type = 'opportunity' AND entity_id = $1 AND organization_id = $2 ORDER BY created_at DESC", [req.params.id, orgId]),
      db.query('SELECT * FROM activities WHERE opportunity_id = $1 AND organization_id = $2 ORDER BY created_at DESC', [req.params.id, orgId]),
    ]);

    res.json({
      data: r.rows[0],
      teamMembers: teamMembers.rows,
      stageHistory: stageHistory.rows,
      notes: notes.rows,
      activities: activities.rows,
    });
  } catch (err) {
    next(err);
  }
});

// General Opportunity Edit (preserves Kanban PATCH /:id/stage untouched)
const updateOppSchema = z.object({
  name: z.string().min(2).max(200).optional(),
  amount: z.number().min(0).optional(),
  probability: z.number().int().min(0).max(100).optional(),
  expectedCloseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected date in YYYY-MM-DD format').optional().nullable().or(z.literal('')),
  stageId: z.string().uuid().optional(),
  forecastCategory: z.enum(['omitted', 'pipeline', 'best_case', 'commit', 'closed']).optional(),
  companyId: z.string().uuid().optional().nullable().or(z.literal('')),
  primaryContactId: z.string().uuid().optional().nullable().or(z.literal('')),
  competitorInfo: z.string().max(1000).optional().nullable(),
  description: z.string().max(3000).optional().nullable(),
  version: z.number().int().positive().optional(),
});

opportunitiesRouter.patch('/:id', requirePermission('opportunities:write'), async (req, res, next) => {
  try {
    const body = updateOppSchema.parse(req.body);
    const db = await getDb();
    const orgId = req.user!.organizationId;

    const updated = await db.transaction(async (tx) => {
      const visParams: unknown[] = [req.params.id, orgId];
      const vis = buildVisibilityClause(req.user!, 'o', visParams, { allowOpportunityTeam: true });
      const oppRes = await tx.query<Record<string, unknown>>(
        `SELECT o.* FROM opportunities o WHERE o.id = $1 AND o.organization_id = $2 AND o.deleted_at IS NULL AND ${vis}`,
        visParams
      );
      if (oppRes.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Opportunity not found or access denied.');
      const cur = oppRes.rows[0];

      if (body.version !== undefined && Number(cur.version) !== body.version) {
        throw new AppError(409, 'OPTIMISTIC_LOCK_CONFLICT', 'Opportunity was modified concurrently. Refresh and retry.');
      }

      // Validate associated company/contact belong to same organization if provided
      const companyId = body.companyId !== undefined ? (body.companyId || null) : (cur.company_id as string | null);
      if (companyId) {
        const coCheck = await tx.query('SELECT id FROM companies WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL', [companyId, orgId]);
        if (coCheck.rows.length === 0) throw new AppError(400, 'INVALID_COMPANY', 'Company not found in organization.');
      }

      const primaryContactId = body.primaryContactId !== undefined ? (body.primaryContactId || null) : (cur.primary_contact_id as string | null);
      if (primaryContactId) {
        const ctCheck = await tx.query('SELECT id FROM contacts WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL', [primaryContactId, orgId]);
        if (ctCheck.rows.length === 0) throw new AppError(400, 'INVALID_CONTACT', 'Contact not found in organization.');
      }

      let stageId = cur.stage_id as string;
      let status = cur.status as string;
      let forecastCategory = body.forecastCategory ?? (cur.forecast_category as string);
      let probability = body.probability ?? Number(cur.probability);
      let actualCloseDate = cur.actual_close_date as string | null;
      let stageChanged = false;

      if (body.stageId && body.stageId !== cur.stage_id) {
        const stageRes = await tx.query<{ id: string; stage_type: string; default_probability: number; pipeline_id: string }>(
          'SELECT id, stage_type, default_probability, pipeline_id FROM pipeline_stages WHERE id = $1 AND organization_id = $2',
          [body.stageId, orgId]
        );
        if (stageRes.rows.length === 0) throw new AppError(400, 'INVALID_STAGE', 'Target stage not found.');
        const st = stageRes.rows[0];
        if (st.pipeline_id !== cur.pipeline_id) {
          throw new AppError(400, 'CROSS_PIPELINE_TRANSITION', 'Cannot move to a stage in a different pipeline.');
        }
        stageId = st.id;
        status = st.stage_type === 'won' ? 'won' : st.stage_type === 'lost' ? 'lost' : 'open';
        if (body.probability === undefined) probability = st.default_probability;
        if (body.forecastCategory === undefined) {
          forecastCategory = status === 'won' ? 'closed' : status === 'lost' ? 'omitted' : forecastCategory;
        }
        if (status !== 'open' && !actualCloseDate) {
          actualCloseDate = new Date().toISOString().slice(0, 10);
        }
        stageChanged = true;
      }

      const name = body.name ? body.name.trim() : String(cur.name);
      const amount = body.amount !== undefined ? body.amount : Number(cur.amount);
      const expectedCloseDate =
        body.expectedCloseDate !== undefined
          ? (body.expectedCloseDate || null)
          : (cur.expected_close_date as string | null);
      const competitorInfo = body.competitorInfo !== undefined ? (body.competitorInfo || null) : (cur.competitor_info as string | null);
      const description = body.description !== undefined ? (body.description || null) : (cur.description as string | null);

      const u = await tx.query<Record<string, unknown>>(
        `UPDATE opportunities SET
           name = $1, amount = $2, probability = $3, expected_close_date = $4,
           stage_id = $5, status = $6, forecast_category = $7, actual_close_date = $8,
           company_id = $9, primary_contact_id = $10, competitor_info = $11, description = $12,
           version = version + 1, updated_at = NOW()
         WHERE id = $13 AND organization_id = $14
         RETURNING *`,
        [
          name, amount, probability, expectedCloseDate,
          stageId, status, forecastCategory, actualCloseDate,
          companyId, primaryContactId, competitorInfo, description,
          req.params.id, orgId,
        ]
      );

      if (stageChanged) {
        await tx.query(
          `INSERT INTO opportunity_stage_history (organization_id, opportunity_id, from_stage_id, to_stage_id, changed_by, notes)
           VALUES ($1,$2,$3,$4,$5,'Stage updated via Opportunity Edit')`,
          [orgId, req.params.id, cur.stage_id, stageId, req.user!.userId]
        );
      }

      return u.rows[0];
    });

    await recordAuditLog({
      organizationId: orgId,
      actorId: req.user!.userId,
      actorRole: req.user!.roleCode,
      action: 'opportunity.updated',
      resourceType: 'opportunity',
      resourceId: req.params.id,
      correlationId: req.correlationId,
      changes: body as Record<string, unknown>,
    });

    res.json({ data: updated });
  } catch (err) {
    next(err);
  }
});

// Controlled Stage Transition (Persists Kanban Drag-and-Drop & Stage History)
opportunitiesRouter.patch('/:id/stage', requirePermission('opportunities:stage'), async (req, res, next) => {
  try {
    const body = z.object({
      stageId: z.string().uuid(),
      notes: z.string().max(1000).optional(),
      lossReason: z.string().max(500).optional(),
      version: z.number().int().positive().optional(),
    }).parse(req.body);

    const db = await getDb();
    const orgId = req.user!.organizationId;

    const updated = await db.transaction(async (tx) => {
      const visParams: unknown[] = [req.params.id, orgId];
      const vis = buildVisibilityClause(req.user!, 'o', visParams, { allowOpportunityTeam: true });
      const oppRes = await tx.query<Record<string, unknown>>(
        `SELECT o.* FROM opportunities o WHERE o.id = $1 AND o.organization_id = $2 AND o.deleted_at IS NULL AND ${vis}`,
        visParams
      );
      if (oppRes.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Opportunity not found or access denied.');
      const opp = oppRes.rows[0];
      if (body.version !== undefined && Number(opp.version) !== body.version) {
        throw new AppError(409, 'OPTIMISTIC_LOCK_CONFLICT', 'Opportunity was modified concurrently. Refresh and retry.');
      }

      const stageRes = await tx.query<{ id: string; code: string; stage_type: string; default_probability: number; pipeline_id: string }>(
        'SELECT id, code, stage_type, default_probability, pipeline_id FROM pipeline_stages WHERE id = $1 AND organization_id = $2',
        [body.stageId, orgId]
      );
      if (stageRes.rows.length === 0) throw new AppError(400, 'INVALID_STAGE', 'Target stage not found.');
      const targetStage = stageRes.rows[0];

      if (targetStage.pipeline_id !== opp.pipeline_id) {
        throw new AppError(400, 'CROSS_PIPELINE_TRANSITION', 'Cannot transition to a stage belonging to a different pipeline.');
      }

      const newStatus = targetStage.stage_type === 'won' ? 'won' : targetStage.stage_type === 'lost' ? 'lost' : 'open';
      const newForecast = newStatus === 'won' ? 'closed' : newStatus === 'lost' ? 'omitted' : String(opp.forecast_category);
      const actualClose = newStatus !== 'open' ? new Date().toISOString().slice(0, 10) : null;

      const u = await tx.query<Record<string, unknown>>(
        `UPDATE opportunities
         SET stage_id = $1, probability = $2, status = $3, forecast_category = $4,
             actual_close_date = COALESCE($5, actual_close_date), loss_reason = COALESCE($6, loss_reason),
             version = version + 1, updated_at = NOW()
         WHERE id = $7 AND organization_id = $8
         RETURNING *`,
        [targetStage.id, targetStage.default_probability, newStatus, newForecast, actualClose, body.lossReason || null, req.params.id, orgId]
      );

      await tx.query(
        `INSERT INTO opportunity_stage_history (organization_id, opportunity_id, from_stage_id, to_stage_id, changed_by, notes)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [orgId, req.params.id, opp.stage_id, targetStage.id, req.user!.userId, body.notes || null]
      );

      return { opp: u.rows[0], stageCode: targetStage.code };
    });

    await recordAuditLog({
      organizationId: orgId,
      actorId: req.user!.userId,
      actorRole: req.user!.roleCode,
      action: 'opportunity.stage_changed',
      resourceType: 'opportunity',
      resourceId: req.params.id,
      correlationId: req.correlationId,
      changes: { toStageId: body.stageId, stageCode: updated.stageCode },
    });

    await dispatchAutomationEvent({
      organizationId: orgId,
      triggerType: 'opportunity_stage_changed',
      entityType: 'opportunity',
      entityId: req.params.id,
      payload: { ...updated.opp, stage_code: updated.stageCode },
    });

    res.json({ data: updated.opp });
  } catch (err) {
    next(err);
  }
});

// Multi-Representative Collaboration on an Opportunity
opportunitiesRouter.post('/:id/team', requirePermission('opportunities:write'), async (req, res, next) => {
  try {
    const body = z.object({
      userId: z.string().uuid(),
      memberRole: z.string().min(1).max(60).default('collaborator'),
      splitPercent: z.number().int().min(0).max(100).default(0),
    }).parse(req.body);

    const db = await getDb();
    const orgId = req.user!.organizationId;

    const [opp, usr] = await Promise.all([
      db.query('SELECT id FROM opportunities WHERE id = $1 AND organization_id = $2', [req.params.id, orgId]),
      db.query('SELECT id FROM users WHERE id = $1 AND organization_id = $2', [body.userId, orgId]),
    ]);
    if (opp.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Opportunity not found.');
    if (usr.rows.length === 0) throw new AppError(400, 'INVALID_USER', 'User does not belong to this organization.');

    const r = await db.query(
      `INSERT INTO opportunity_team_members (organization_id, opportunity_id, user_id, member_role, split_percent)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (opportunity_id, user_id) DO UPDATE SET member_role = EXCLUDED.member_role, split_percent = EXCLUDED.split_percent
       RETURNING *`,
      [orgId, req.params.id, body.userId, body.memberRole, body.splitPercent]
    );
    res.status(201).json({ data: r.rows[0] });
  } catch (err) {
    next(err);
  }
});

opportunitiesRouter.delete('/:id/team/:userId', requirePermission('opportunities:write'), async (req, res, next) => {
  try {
    const db = await getDb();
    await db.query(
      'DELETE FROM opportunity_team_members WHERE organization_id = $1 AND opportunity_id = $2 AND user_id = $3',
      [req.user!.organizationId, req.params.id, req.params.userId]
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});
