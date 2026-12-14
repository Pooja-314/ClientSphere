import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { normalizeDomain } from '../../utils/normalize.js';

export const companiesRouter = Router();
companiesRouter.use(requireAuth);

const companySchema = z.object({
  name: z.string().min(1).max(200),
  domain: z.string().max(180).optional().nullable(),
  industry: z.string().max(120).optional().nullable(),
  revenueRange: z.string().max(80).optional().nullable(),
  annualRevenue: z.number().min(0).optional().nullable(),
  employeeCount: z.number().int().min(0).optional().nullable(),
  website: z.string().max(300).optional().nullable(),
  phone: z.string().max(40).optional().nullable(),
  city: z.string().max(100).optional().nullable(),
  country: z.string().max(100).optional().nullable(),
  description: z.string().max(2000).optional().nullable(),
});

companiesRouter.get('/', requirePermission('companies:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const orgId = req.user!.organizationId;
    const params: unknown[] = [orgId];
    const where = ['co.organization_id = $1', 'co.deleted_at IS NULL'];

    if (req.query.search) {
      params.push(`%${String(req.query.search).toLowerCase()}%`);
      where.push(`(LOWER(co.name) LIKE $${params.length} OR LOWER(COALESCE(co.industry,'')) LIKE $${params.length})`);
    }

    const r = await db.query(
      `SELECT co.*,
              (SELECT COUNT(*)::int FROM contact_companies cc WHERE cc.company_id = co.id AND cc.organization_id = co.organization_id) AS contact_count,
              (SELECT COUNT(*)::int FROM opportunities o WHERE o.company_id = co.id AND o.organization_id = co.organization_id AND o.deleted_at IS NULL) AS opportunity_count,
              (SELECT COALESCE(SUM(o.amount), 0)::numeric FROM opportunities o WHERE o.company_id = co.id AND o.organization_id = co.organization_id AND o.deleted_at IS NULL AND o.status = 'open') AS open_pipeline_value
       FROM companies co
       WHERE ${where.join(' AND ')}
       ORDER BY co.created_at DESC`,
      params
    );

    res.json({ data: r.rows });
  } catch (err) {
    next(err);
  }
});

companiesRouter.post('/', requirePermission('companies:write'), async (req, res, next) => {
  try {
    const body = companySchema.parse(req.body);
    const db = await getDb();
    const r = await db.query(
      `INSERT INTO companies (
        organization_id, name, domain, normalized_domain, industry, revenue_range,
        annual_revenue, employee_count, website, phone, city, country, description, owner_id, team_id
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
      [
        req.user!.organizationId, body.name.trim(), body.domain || null, normalizeDomain(body.domain || body.website),
        body.industry || null, body.revenueRange || null, body.annualRevenue ?? null, body.employeeCount ?? null,
        body.website || null, body.phone || null, body.city || null, body.country || null, body.description || null,
        req.user!.userId, req.user!.teamIds[0] || null,
      ]
    );
    res.status(201).json({ data: r.rows[0] });
  } catch (err) {
    next(err);
  }
});

companiesRouter.get('/:id', requirePermission('companies:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const orgId = req.user!.organizationId;
    const r = await db.query('SELECT * FROM companies WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL', [req.params.id, orgId]);
    if (r.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Company not found.');

    const [contacts, opportunities, activities] = await Promise.all([
      db.query(
        `SELECT cc.relationship_role, cc.is_primary, c.*
         FROM contact_companies cc JOIN contacts c ON c.id = cc.contact_id
         WHERE cc.company_id = $1 AND cc.organization_id = $2 AND c.deleted_at IS NULL`,
        [req.params.id, orgId]
      ),
      db.query(
        `SELECT o.*, ps.name AS stage_name FROM opportunities o
         JOIN pipeline_stages ps ON ps.id = o.stage_id
         WHERE o.company_id = $1 AND o.organization_id = $2 AND o.deleted_at IS NULL`,
        [req.params.id, orgId]
      ),
      db.query('SELECT * FROM activities WHERE company_id = $1 AND organization_id = $2 ORDER BY created_at DESC', [req.params.id, orgId]),
    ]);

    res.json({ data: r.rows[0], contacts: contacts.rows, opportunities: opportunities.rows, activities: activities.rows });
  } catch (err) {
    next(err);
  }
});
