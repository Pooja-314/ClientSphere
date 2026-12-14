import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import { requireAuth, RoleCode } from '../../middleware/auth.js';
import { recordAuditLog } from '../../middleware/audit.js';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

const registerSchema = z.object({
  organizationName: z.string().min(2).max(160),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
});

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function issueAccessToken(user: {
  id: string;
  organization_id: string;
  role_code: RoleCode;
  email: string;
  first_name: string;
  last_name: string;
}): string {
  return jwt.sign(
    {
      sub: user.id,
      orgId: user.organization_id,
      role: user.role_code,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
    },
    env.jwtAccessSecret,
    { expiresIn: env.jwtAccessExpiresIn as jwt.SignOptions['expiresIn'] }
  );
}

authRouter.post('/login', async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const db = await getDb();
    const email = body.email.trim().toLowerCase();

    const userRes = await db.query<{
      id: string;
      organization_id: string;
      organization_name: string;
      organization_slug: string;
      role_code: RoleCode;
      role_name: string;
      email: string;
      password_hash: string;
      first_name: string;
      last_name: string;
      title: string | null;
      is_active: boolean;
    }>(
      `SELECT u.id, u.organization_id, o.name AS organization_name, o.slug AS organization_slug,
              r.code AS role_code, r.name AS role_name, u.email, u.password_hash,
              u.first_name, u.last_name, u.title, u.is_active
       FROM users u
       JOIN roles r ON r.id = u.role_id
       JOIN organizations o ON o.id = u.organization_id
       WHERE LOWER(u.email) = $1
       LIMIT 1`,
      [email]
    );

    if (userRes.rows.length === 0) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    const user = userRes.rows[0];
    if (!user.is_active) {
      throw new AppError(403, 'ACCOUNT_DISABLED', 'This user account has been disabled.');
    }

    const valid = await bcrypt.compare(body.password, user.password_hash);
    if (!valid) {
      await recordAuditLog({
        organizationId: user.organization_id,
        actorId: user.id,
        actorRole: user.role_code,
        action: 'auth.login_failed',
        resourceType: 'session',
        correlationId: req.correlationId,
        ipAddress: req.ip,
        status: 'denied',
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    const accessToken = issueAccessToken(user);
    const rawRefresh = crypto.randomBytes(48).toString('hex');
    const familyId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 7 * 86400000);

    await db.query(
      `INSERT INTO refresh_tokens (user_id, organization_id, token_hash, family_id, expires_at, user_agent, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [user.id, user.organization_id, hashToken(rawRefresh), familyId, expiresAt.toISOString(), req.headers['user-agent'] || null, req.ip || null]
    );

    await db.query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);

    await recordAuditLog({
      organizationId: user.organization_id,
      actorId: user.id,
      actorRole: user.role_code,
      action: 'auth.login',
      resourceType: 'session',
      correlationId: req.correlationId,
      ipAddress: req.ip,
    });

    res.json({
      accessToken,
      refreshToken: rawRefresh,
      user: {
        id: user.id,
        organizationId: user.organization_id,
        organizationName: user.organization_name,
        organizationSlug: user.organization_slug,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        title: user.title,
        roleCode: user.role_code,
        roleName: user.role_name,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/register', async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body);
    const db = await getDb();
    const slug = `${body.organizationName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${crypto.randomBytes(2).toString('hex')}`;
    const passwordHash = await bcrypt.hash(body.password, env.bcryptRounds);

    const created = await db.transaction(async (tx) => {
      const org = await tx.query<{ id: string; name: string; slug: string }>(
        `INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id, name, slug`,
        [body.organizationName.trim(), slug]
      );
      const orgId = org.rows[0].id;

      const roleCodes: Array<[string, RoleCode]> = [
        ['CRM Administrator', 'crm_admin'],
        ['Sales Manager', 'sales_manager'],
        ['Sales Representative', 'sales_rep'],
        ['Marketing User', 'marketing_user'],
        ['Support User', 'support_user'],
      ];
      let adminRoleId = '';
      for (const [rname, rcode] of roleCodes) {
        const r = await tx.query<{ id: string }>(
          `INSERT INTO roles (organization_id, name, code) VALUES ($1, $2, $3) RETURNING id`,
          [orgId, rname, rcode]
        );
        if (rcode === 'crm_admin') adminRoleId = r.rows[0].id;
      }

      const u = await tx.query<{ id: string; email: string; first_name: string; last_name: string }>(
        `INSERT INTO users (organization_id, role_id, email, password_hash, first_name, last_name, title)
         VALUES ($1, $2, $3, $4, $5, $6, 'CRM Administrator') RETURNING id, email, first_name, last_name`,
        [orgId, adminRoleId, body.email.trim().toLowerCase(), passwordHash, body.firstName.trim(), body.lastName.trim()]
      );

      // Default pipeline for new org
      const pipe = await tx.query<{ id: string }>(
        `INSERT INTO pipelines (organization_id, name, is_default) VALUES ($1, 'Default Sales Pipeline', TRUE) RETURNING id`,
        [orgId]
      );
      const stages = [
        ['Qualification', 'qualification', 1, 15, 'open', '#6366f1'],
        ['Discovery', 'discovery', 2, 30, 'open', '#3b82f6'],
        ['Proposal', 'proposal', 3, 55, 'open', '#0ea5e9'],
        ['Negotiation', 'negotiation', 4, 80, 'open', '#f59e0b'],
        ['Closed Won', 'closed_won', 5, 100, 'won', '#10b981'],
        ['Closed Lost', 'closed_lost', 6, 0, 'lost', '#ef4444'],
      ] as const;
      for (const [sn, sc, so, sp, st, scol] of stages) {
        await tx.query(
          `INSERT INTO pipeline_stages (organization_id, pipeline_id, name, code, sort_order, default_probability, stage_type, color)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [orgId, pipe.rows[0].id, sn, sc, so, sp, st, scol]
        );
      }

      return { org: org.rows[0], user: u.rows[0] };
    });

    const accessToken = issueAccessToken({
      id: created.user.id,
      organization_id: created.org.id,
      role_code: 'crm_admin',
      email: created.user.email,
      first_name: created.user.first_name,
      last_name: created.user.last_name,
    });
    const rawRefresh = crypto.randomBytes(48).toString('hex');
    await db.query(
      `INSERT INTO refresh_tokens (user_id, organization_id, token_hash, family_id, expires_at)
       VALUES ($1, $2, $3, $4, NOW() + INTERVAL '7 days')`,
      [created.user.id, created.org.id, hashToken(rawRefresh), crypto.randomUUID()]
    );

    res.status(201).json({
      accessToken,
      refreshToken: rawRefresh,
      user: {
        id: created.user.id,
        organizationId: created.org.id,
        organizationName: created.org.name,
        organizationSlug: created.org.slug,
        email: created.user.email,
        firstName: created.user.first_name,
        lastName: created.user.last_name,
        roleCode: 'crm_admin',
        roleName: 'CRM Administrator',
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const { refreshToken } = z.object({ refreshToken: z.string().min(10) }).parse(req.body);
    const db = await getDb();
    const hashed = hashToken(refreshToken);

    const tokenRes = await db.query<{
      id: string;
      user_id: string;
      organization_id: string;
      family_id: string;
      expires_at: string;
      revoked_at: string | null;
    }>(
      `SELECT id, user_id, organization_id, family_id, expires_at, revoked_at
       FROM refresh_tokens WHERE token_hash = $1`,
      [hashed]
    );

    if (tokenRes.rows.length === 0) {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid.');
    }

    const row = tokenRes.rows[0];
    // Replay detection: if a revoked token is reused, revoke the entire token family!
    if (row.revoked_at) {
      await db.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE family_id = $1 AND revoked_at IS NULL', [row.family_id]);
      throw new AppError(401, 'TOKEN_REUSE_DETECTED', 'Refresh token reuse detected. Session family revoked.');
    }

    if (new Date(row.expires_at).getTime() < Date.now()) {
      throw new AppError(401, 'REFRESH_TOKEN_EXPIRED', 'Refresh token has expired.');
    }

    const userRes = await db.query<{
      id: string;
      organization_id: string;
      role_code: RoleCode;
      email: string;
      first_name: string;
      last_name: string;
      is_active: boolean;
    }>(
      `SELECT u.id, u.organization_id, r.code AS role_code, u.email, u.first_name, u.last_name, u.is_active
       FROM users u JOIN roles r ON r.id = u.role_id
       WHERE u.id = $1 AND u.organization_id = $2`,
      [row.user_id, row.organization_id]
    );

    if (userRes.rows.length === 0 || !userRes.rows[0].is_active) {
      throw new AppError(401, 'UNAUTHORIZED', 'User is no longer active.');
    }

    const newRawRefresh = crypto.randomBytes(48).toString('hex');
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO refresh_tokens (user_id, organization_id, token_hash, family_id, expires_at)
       VALUES ($1, $2, $3, $4, NOW() + INTERVAL '7 days') RETURNING id`,
      [row.user_id, row.organization_id, hashToken(newRawRefresh), row.family_id]
    );

    await db.query('UPDATE refresh_tokens SET revoked_at = NOW(), replaced_by = $2 WHERE id = $1', [row.id, inserted.rows[0].id]);

    const accessToken = issueAccessToken(userRes.rows[0]);
    res.json({ accessToken, refreshToken: newRawRefresh });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', requireAuth, async (req, res, next) => {
  try {
    const db = await getDb();
    const { refreshToken } = req.body as { refreshToken?: string };
    if (refreshToken) {
      await db.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND user_id = $2',
        [hashToken(refreshToken), req.user!.userId]
      );
    } else {
      await db.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
        [req.user!.userId]
      );
    }
    await recordAuditLog({
      organizationId: req.user!.organizationId,
      actorId: req.user!.userId,
      actorRole: req.user!.roleCode,
      action: 'auth.logout',
      resourceType: 'session',
      correlationId: req.correlationId,
    });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/password-reset/request', async (req, res, next) => {
  try {
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    const db = await getDb();
    const u = await db.query<{ id: string }>('SELECT id FROM users WHERE LOWER(email) = $1', [email.toLowerCase()]);
    let sandboxToken: string | undefined;
    if (u.rows.length > 0) {
      const raw = crypto.randomBytes(24).toString('hex');
      await db.query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '1 hour')`,
        [u.rows[0].id, hashToken(raw)]
      );
      if (env.nodeEnv !== 'production') sandboxToken = raw;
    }
    res.json({
      message: 'If an account matches that email, password reset instructions have been issued.',
      ...(sandboxToken ? { sandboxResetToken: sandboxToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/password-reset/confirm', async (req, res, next) => {
  try {
    const { token, newPassword } = z.object({
      token: z.string().min(10),
      newPassword: z.string().min(8).max(128),
    }).parse(req.body);
    const db = await getDb();
    const resTok = await db.query<{ id: string; user_id: string }>(
      `SELECT id, user_id FROM password_reset_tokens
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()`,
      [hashToken(token)]
    );
    if (resTok.rows.length === 0) {
      throw new AppError(400, 'INVALID_RESET_TOKEN', 'Reset token is invalid or expired.');
    }
    const newHash = await bcrypt.hash(newPassword, env.bcryptRounds);
    await db.transaction(async (tx) => {
      await tx.query('UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1', [resTok.rows[0].user_id, newHash]);
      await tx.query('UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1', [resTok.rows[0].id]);
      await tx.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [resTok.rows[0].user_id]);
    });
    res.json({ success: true, message: 'Password updated and existing sessions revoked.' });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const db = await getDb();
    const u = await db.query(
      `SELECT u.id, u.organization_id, o.name AS organization_name, o.slug AS organization_slug,
              u.email, u.first_name, u.last_name, u.title, r.code AS role_code, r.name AS role_name
       FROM users u
       JOIN roles r ON r.id = u.role_id
       JOIN organizations o ON o.id = u.organization_id
       WHERE u.id = $1 AND u.organization_id = $2`,
      [req.user!.userId, req.user!.organizationId]
    );
    res.json({ user: u.rows[0], teamIds: req.user!.teamIds });
  } catch (err) {
    next(err);
  }
});
