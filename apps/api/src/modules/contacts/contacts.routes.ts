import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { buildVisibilityClause, requireAuth, requirePermission } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { normalizeEmail, normalizeName, normalizePhone } from '../../utils/normalize.js';
import { recordAuditLog } from '../../middleware/audit.js';
import { dispatchAutomationEvent } from '../automations/automation.engine.js';

export const contactsRouter = Router();
contactsRouter.use(requireAuth);

const contactSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  email: z.string().email().optional().nullable().or(z.literal('')),
  phone: z.string().max(40).optional().nullable(),
  jobTitle: z.string().max(140).optional().nullable(),
  department: z.string().max(100).optional().nullable(),
  consentEmail: z.boolean().default(true),
  consentPhone: z.boolean().default(true),
  companyIds: z.array(z.object({
    companyId: z.string().uuid(),
    relationshipRole: z.string().max(100).default('Employee'),
    isPrimary: z.boolean().default(false),
  })).optional(),
});

contactsRouter.get('/', requirePermission('contacts:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
    const offset = (page - 1) * limit;

    const params: unknown[] = [req.user!.organizationId];
    const vis = buildVisibilityClause(req.user!, 'c', params, { openToMarketing: true, openToSupport: true });
    const where: string[] = ['c.organization_id = $1', 'c.deleted_at IS NULL', vis];

    if (req.query.search) {
      params.push(`%${String(req.query.search).toLowerCase()}%`);
      where.push(`(LOWER(c.first_name || ' ' || c.last_name) LIKE $${params.length} OR LOWER(COALESCE(c.email,'')) LIKE $${params.length})`);
    }

    const whereSql = where.join(' AND ');
    const cnt = await db.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM contacts c WHERE ${whereSql}`, params);

    params.push(limit, offset);
    const rows = await db.query(
      `SELECT c.*,
              COALESCE(
                (SELECT json_agg(json_build_object('companyId', co.id, 'companyName', co.name, 'relationshipRole', cc.relationship_role, 'isPrimary', cc.is_primary))
                 FROM contact_companies cc JOIN companies co ON co.id = cc.company_id
                 WHERE cc.contact_id = c.id AND cc.organization_id = c.organization_id AND co.deleted_at IS NULL),
                '[]'::json
              ) AS companies
       FROM contacts c
       WHERE ${whereSql}
       ORDER BY c.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({ data: rows.rows, pagination: { page, limit, total: Number(cnt.rows[0]?.cnt || 0) } });
  } catch (err) {
    next(err);
  }
});

contactsRouter.post('/', requirePermission('contacts:write'), async (req, res, next) => {
  try {
    const body = contactSchema.parse(req.body);
    const db = await getDb();
    const orgId = req.user!.organizationId;

    const created = await db.transaction(async (tx) => {
      const r = await tx.query<{ id: string }>(
        `INSERT INTO contacts (
          organization_id, first_name, last_name, normalized_name, email, normalized_email,
          phone, normalized_phone, job_title, department, owner_id, team_id, consent_email, consent_phone
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
        [
          orgId, body.firstName.trim(), body.lastName.trim(), normalizeName(body.firstName, body.lastName),
          body.email || null, normalizeEmail(body.email), body.phone || null, normalizePhone(body.phone),
          body.jobTitle || null, body.department || null, req.user!.userId, req.user!.teamIds[0] || null,
          body.consentEmail, body.consentPhone,
        ]
      );
      const contactId = r.rows[0].id;

      if (body.companyIds && body.companyIds.length > 0) {
        for (const link of body.companyIds) {
          // Verify company belongs to same tenant
          const compCheck = await tx.query('SELECT id FROM companies WHERE id = $1 AND organization_id = $2', [link.companyId, orgId]);
          if (compCheck.rows.length === 0) throw new AppError(400, 'INVALID_COMPANY', 'Company not found in organization.');
          await tx.query(
            `INSERT INTO contact_companies (organization_id, contact_id, company_id, relationship_role, is_primary)
             VALUES ($1,$2,$3,$4,$5) ON CONFLICT (organization_id, contact_id, company_id) DO UPDATE SET relationship_role = EXCLUDED.relationship_role, is_primary = EXCLUDED.is_primary`,
            [orgId, contactId, link.companyId, link.relationshipRole, link.isPrimary]
          );
        }
      }
      return r.rows[0];
    });

    await recordAuditLog({
      organizationId: orgId,
      actorId: req.user!.userId,
      actorRole: req.user!.roleCode,
      action: 'contact.created',
      resourceType: 'contact',
      resourceId: created.id,
      correlationId: req.correlationId,
    });

    res.status(201).json({ data: created });
  } catch (err) {
    next(err);
  }
});

contactsRouter.get('/:id', requirePermission('contacts:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const orgId = req.user!.organizationId;
    const r = await db.query('SELECT * FROM contacts WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL', [req.params.id, orgId]);
    if (r.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Contact not found.');

    const [companies, opportunities, activities, notes] = await Promise.all([
      db.query(
        `SELECT cc.id AS link_id, cc.relationship_role, cc.is_primary, co.*
         FROM contact_companies cc JOIN companies co ON co.id = cc.company_id
         WHERE cc.contact_id = $1 AND cc.organization_id = $2 AND co.deleted_at IS NULL`,
        [req.params.id, orgId]
      ),
      db.query(
        'SELECT * FROM opportunities WHERE primary_contact_id = $1 AND organization_id = $2 AND deleted_at IS NULL ORDER BY created_at DESC',
        [req.params.id, orgId]
      ),
      db.query('SELECT * FROM activities WHERE contact_id = $1 AND organization_id = $2 ORDER BY created_at DESC', [req.params.id, orgId]),
      db.query("SELECT * FROM notes WHERE entity_type = 'contact' AND entity_id = $1 AND organization_id = $2 ORDER BY created_at DESC", [req.params.id, orgId]),
    ]);

    res.json({ data: r.rows[0], companies: companies.rows, opportunities: opportunities.rows, activities: activities.rows, notes: notes.rows });
  } catch (err) {
    next(err);
  }
});

contactsRouter.patch('/:id', requirePermission('contacts:write'), async (req, res, next) => {
  try {
    const body = contactSchema.partial().parse(req.body);
    const db = await getDb();
    const orgId = req.user!.organizationId;
    const ex = await db.query<Record<string, unknown>>('SELECT * FROM contacts WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL', [req.params.id, orgId]);
    if (ex.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Contact not found.');
    const cur = ex.rows[0];

    const firstName = body.firstName ?? String(cur.first_name);
    const lastName = body.lastName ?? String(cur.last_name);
    const email = body.email !== undefined ? (body.email || null) : (cur.email as string | null);
    const phone = body.phone !== undefined ? (body.phone || null) : (cur.phone as string | null);

    const upd = await db.query(
      `UPDATE contacts SET first_name=$1, last_name=$2, normalized_name=$3, email=$4, normalized_email=$5,
       phone=$6, normalized_phone=$7, job_title=$8, department=$9, consent_email=$10, consent_phone=$11,
       version=version+1, updated_at=NOW()
       WHERE id=$12 AND organization_id=$13 RETURNING *`,
      [
        firstName, lastName, normalizeName(firstName, lastName), email, normalizeEmail(email),
        phone, normalizePhone(phone), body.jobTitle ?? cur.job_title, body.department ?? cur.department,
        body.consentEmail ?? cur.consent_email, body.consentPhone ?? cur.consent_phone, req.params.id, orgId,
      ]
    );

    await dispatchAutomationEvent({
      organizationId: orgId,
      triggerType: 'contact_updated',
      entityType: 'contact',
      entityId: req.params.id,
      payload: upd.rows[0],
    });

    res.json({ data: upd.rows[0] });
  } catch (err) {
    next(err);
  }
});

// Many-to-Many: Add a company association to a contact
contactsRouter.post('/:id/companies', requirePermission('contacts:write'), async (req, res, next) => {
  try {
    const body = z.object({
      companyId: z.string().uuid(),
      relationshipRole: z.string().min(1).max(100).default('Advisor'),
      isPrimary: z.boolean().default(false),
    }).parse(req.body);

    const db = await getDb();
    const orgId = req.user!.organizationId;

    const [ct, co] = await Promise.all([
      db.query('SELECT id FROM contacts WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL', [req.params.id, orgId]),
      db.query('SELECT id FROM companies WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL', [body.companyId, orgId]),
    ]);
    if (ct.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Contact not found.');
    if (co.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Company not found.');

    const link = await db.query(
      `INSERT INTO contact_companies (organization_id, contact_id, company_id, relationship_role, is_primary)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (organization_id, contact_id, company_id)
       DO UPDATE SET relationship_role = EXCLUDED.relationship_role, is_primary = EXCLUDED.is_primary
       RETURNING *`,
      [orgId, req.params.id, body.companyId, body.relationshipRole, body.isPrimary]
    );

    res.status(201).json({ data: link.rows[0] });
  } catch (err) {
    next(err);
  }
});

contactsRouter.delete('/:id/companies/:companyId', requirePermission('contacts:write'), async (req, res, next) => {
  try {
    const db = await getDb();
    await db.query(
      'DELETE FROM contact_companies WHERE organization_id = $1 AND contact_id = $2 AND company_id = $3',
      [req.user!.organizationId, req.params.id, req.params.companyId]
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});
