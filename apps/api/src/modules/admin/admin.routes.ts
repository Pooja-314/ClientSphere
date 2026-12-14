import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { buildVisibilityClause, hasPermission, requireAuth, requirePermission, requireRoles, ROLE_PERMISSIONS, RoleCode } from '../../middleware/auth.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';

export const adminRouter = Router();
adminRouter.use(requireAuth);

// Global Search across authorized CRM records (RBAC + resource-level visibility enforced)
adminRouter.get('/search', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    if (q.length < 2) return res.json({ leads: [], contacts: [], companies: [], opportunities: [] });
    const db = await getDb();
    const user = req.user!;
    const orgId = user.organizationId;
    const like = `%${q}%`;

    const leadPromise = hasPermission(user.roleCode, 'leads:read')
      ? (() => {
          const p: unknown[] = [orgId, like];
          const vis = buildVisibilityClause(user, 'l', p, { openToMarketing: true });
          return db.query(`SELECT l.id, l.first_name || ' ' || l.last_name AS label, l.company_name AS sub FROM leads l WHERE l.organization_id=$1 AND l.deleted_at IS NULL AND ${vis} AND (LOWER(l.first_name || ' ' || l.last_name) LIKE $2 OR LOWER(COALESCE(l.company_name,'')) LIKE $2) LIMIT 6`, p);
        })()
      : Promise.resolve({ rows: [] });

    const contactPromise = hasPermission(user.roleCode, 'contacts:read')
      ? db.query("SELECT id, first_name || ' ' || last_name AS label, email AS sub FROM contacts WHERE organization_id=$1 AND deleted_at IS NULL AND (LOWER(first_name || ' ' || last_name) LIKE $2 OR LOWER(COALESCE(email,'')) LIKE $2) LIMIT 6", [orgId, like])
      : Promise.resolve({ rows: [] });

    const companyPromise = hasPermission(user.roleCode, 'companies:read')
      ? db.query("SELECT id, name AS label, industry AS sub FROM companies WHERE organization_id=$1 AND deleted_at IS NULL AND LOWER(name) LIKE $2 LIMIT 6", [orgId, like])
      : Promise.resolve({ rows: [] });

    const oppPromise = hasPermission(user.roleCode, 'opportunities:read')
      ? (() => {
          const p: unknown[] = [orgId, like];
          const vis = buildVisibilityClause(user, 'o', p, { allowOpportunityTeam: true, openToSupport: true });
          return db.query(`SELECT o.id, o.name AS label, o.amount::text AS sub FROM opportunities o WHERE o.organization_id=$1 AND o.deleted_at IS NULL AND ${vis} AND LOWER(o.name) LIKE $2 LIMIT 6`, p);
        })()
      : Promise.resolve({ rows: [] });

    const [leads, contacts, companies, opportunities] = await Promise.all([leadPromise, contactPromise, companyPromise, oppPromise]);
    res.json({ leads: leads.rows, contacts: contacts.rows, companies: companies.rows, opportunities: opportunities.rows });
  } catch (err) {
    next(err);
  }
});

// Notifications
adminRouter.get('/notifications', async (req, res, next) => {
  try {
    const db = await getDb();
    const r = await db.query(
      'SELECT * FROM notifications WHERE organization_id = $1 AND user_id = $2 ORDER BY created_at DESC LIMIT 30',
      [req.user!.organizationId, req.user!.userId]
    );
    res.json({ data: r.rows });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/notifications/:id/read', async (req, res, next) => {
  try {
    const db = await getDb();
    await db.query(
      'UPDATE notifications SET is_read = TRUE WHERE id = $1 AND organization_id = $2 AND user_id = $3',
      [req.params.id, req.user!.organizationId, req.user!.userId]
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// Teams
adminRouter.get('/teams', requirePermission('teams:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const r = await db.query(
      `SELECT t.*, u.first_name || ' ' || u.last_name AS manager_name,
              (SELECT COUNT(*)::int FROM team_memberships tm WHERE tm.team_id = t.id) AS member_count
       FROM teams t LEFT JOIN users u ON u.id = t.manager_id
       WHERE t.organization_id = $1 ORDER BY t.name ASC`,
      [req.user!.organizationId]
    );
    res.json({ data: r.rows });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/teams', requirePermission('teams:write'), async (req, res, next) => {
  try {
    const body = z.object({ name: z.string().min(2).max(120), description: z.string().max(500).optional(), managerId: z.string().uuid().optional() }).parse(req.body);
    const db = await getDb();
    const r = await db.query(
      'INSERT INTO teams (organization_id, name, description, manager_id) VALUES ($1,$2,$3,$4) RETURNING *',
      [req.user!.organizationId, body.name.trim(), body.description || null, body.managerId || req.user!.userId]
    );
    res.status(201).json({ data: r.rows[0] });
  } catch (err) {
    next(err);
  }
});

// Users
adminRouter.get('/users', requirePermission('users:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const r = await db.query(
      `SELECT u.id, u.email, u.first_name, u.last_name, u.title, u.is_active, u.last_login_at,
              r.code AS role_code, r.name AS role_name
       FROM users u JOIN roles r ON r.id = u.role_id
       WHERE u.organization_id = $1 ORDER BY u.created_at ASC`,
      [req.user!.organizationId]
    );
    res.json({ data: r.rows });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/users', requireRoles('crm_admin'), async (req, res, next) => {
  try {
    const body = z.object({
      email: z.string().email(),
      password: z.string().min(8),
      firstName: z.string().min(1),
      lastName: z.string().min(1),
      title: z.string().optional(),
      roleCode: z.enum(['sales_rep', 'sales_manager', 'marketing_user', 'support_user', 'crm_admin']),
    }).parse(req.body);

    const db = await getDb();
    const roleRes = await db.query<{ id: string }>('SELECT id FROM roles WHERE organization_id = $1 AND code = $2', [req.user!.organizationId, body.roleCode]);
    if (roleRes.rows.length === 0) throw new AppError(400, 'INVALID_ROLE', 'Role not found.');
    const hash = await bcrypt.hash(body.password, env.bcryptRounds);

    const u = await db.query(
      `INSERT INTO users (organization_id, role_id, email, password_hash, first_name, last_name, title)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, email, first_name, last_name, title, is_active`,
      [req.user!.organizationId, roleRes.rows[0].id, body.email.toLowerCase(), hash, body.firstName, body.lastName, body.title || null]
    );
    res.status(201).json({ data: u.rows[0] });
  } catch (err) {
    next(err);
  }
});

// Roles & Permission Matrix
adminRouter.get('/roles', async (req, res, next) => {
  try {
    const db = await getDb();
    const r = await db.query<{ id: string; name: string; code: RoleCode; description: string }>(
      'SELECT id, name, code, description FROM roles WHERE organization_id = $1 ORDER BY name ASC',
      [req.user!.organizationId]
    );
    const data = r.rows.map((role) => ({
      ...role,
      permissions: Array.from(ROLE_PERMISSIONS[role.code] || []),
    }));
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

// Audit Logs
adminRouter.get('/audit-logs', requirePermission('audit:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const r = await db.query(
      `SELECT al.*, u.email AS actor_email
       FROM audit_logs al LEFT JOIN users u ON u.id = al.actor_id
       WHERE al.organization_id = $1
       ORDER BY al.created_at DESC LIMIT 100`,
      [req.user!.organizationId]
    );
    res.json({ data: r.rows });
  } catch (err) {
    next(err);
  }
});

// Organization Settings
adminRouter.get('/settings', async (req, res, next) => {
  try {
    const db = await getDb();
    const r = await db.query('SELECT id, name, slug, domain, plan, settings, data_retention_days FROM organizations WHERE id = $1', [req.user!.organizationId]);
    res.json({ data: r.rows[0] });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/settings', requireRoles('crm_admin'), async (req, res, next) => {
  try {
    const body = z.object({
      name: z.string().min(2).max(160).optional(),
      dataRetentionDays: z.number().int().min(30).max(3650).optional(),
      settings: z.record(z.unknown()).optional(),
    }).parse(req.body);
    const db = await getDb();
    const r = await db.query(
      `UPDATE organizations SET
         name = COALESCE($2, name),
         data_retention_days = COALESCE($3, data_retention_days),
         settings = COALESCE($4::jsonb, settings),
         updated_at = NOW()
       WHERE id = $1 RETURNING id, name, slug, domain, plan, settings, data_retention_days`,
      [req.user!.organizationId, body.name || null, body.dataRetentionDays || null, body.settings ? JSON.stringify(body.settings) : null]
    );
    res.json({ data: r.rows[0] });
  } catch (err) {
    next(err);
  }
});
