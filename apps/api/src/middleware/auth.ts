import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { getDb } from '../db/client.js';

export type RoleCode = 'sales_rep' | 'sales_manager' | 'marketing_user' | 'support_user' | 'crm_admin';

export interface AuthUser {
  userId: string;
  organizationId: string;
  roleCode: RoleCode;
  email: string;
  firstName: string;
  lastName: string;
  teamIds: string[];
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

// Authoritative RBAC permission matrix
export const ROLE_PERMISSIONS: Record<RoleCode, Set<string>> = {
  crm_admin: new Set(['*']),
  sales_manager: new Set([
    'leads:read', 'leads:write', 'leads:delete', 'leads:assign', 'leads:convert',
    'contacts:read', 'contacts:write', 'contacts:delete',
    'companies:read', 'companies:write', 'companies:delete',
    'opportunities:read', 'opportunities:write', 'opportunities:delete', 'opportunities:stage',
    'pipelines:read', 'pipelines:write',
    'activities:read', 'activities:write',
    'imports:read', 'imports:write',
    'duplicates:read', 'duplicates:resolve',
    'automations:read', 'automations:write',
    'analytics:read', 'forecast:read',
    'teams:read', 'teams:write', 'users:read',
    'ai:use', 'ai:approve', 'rag:read', 'rag:write',
    'integrations:read', 'audit:read',
  ]),
  sales_rep: new Set([
    'leads:read', 'leads:write', 'leads:convert',
    'contacts:read', 'contacts:write',
    'companies:read', 'companies:write',
    'opportunities:read', 'opportunities:write', 'opportunities:stage',
    'pipelines:read',
    'activities:read', 'activities:write',
    'imports:read', 'imports:write',
    'duplicates:read',
    'automations:read',
    'analytics:read', 'forecast:read',
    'teams:read',
    'ai:use', 'ai:approve', 'rag:read',
  ]),
  marketing_user: new Set([
    'leads:read', 'leads:write', 'leads:assign',
    'contacts:read', 'contacts:write',
    'companies:read',
    'activities:read', 'activities:write',
    'imports:read', 'imports:write',
    'duplicates:read', 'duplicates:resolve',
    'automations:read', 'automations:write',
    'analytics:read',
    'ai:use', 'rag:read', 'rag:write',
    'integrations:read',
  ]),
  support_user: new Set([
    'contacts:read', 'contacts:write',
    'companies:read',
    'opportunities:read',
    'activities:read', 'activities:write',
    'ai:use', 'rag:read',
  ]),
};

export function hasPermission(roleCode: RoleCode, permission: string): boolean {
  const perms = ROLE_PERMISSIONS[roleCode];
  if (!perms) return false;
  return perms.has('*') || perms.has(permission);
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication token is required.');
    }
    const token = header.slice(7).trim();
    const payload = jwt.verify(token, env.jwtAccessSecret) as {
      sub: string;
      orgId: string;
      role: RoleCode;
      email: string;
      firstName: string;
      lastName: string;
    };

    const db = await getDb();
    const userRes = await db.query<{ is_active: boolean; organization_id: string }>(
      'SELECT is_active, organization_id FROM users WHERE id = $1 AND organization_id = $2',
      [payload.sub, payload.orgId]
    );

    if (userRes.rows.length === 0 || !userRes.rows[0].is_active) {
      throw new AppError(401, 'UNAUTHORIZED', 'User account is inactive or invalid.');
    }

    const teamsRes = await db.query<{ team_id: string }>(
      'SELECT team_id FROM team_memberships WHERE user_id = $1 AND organization_id = $2',
      [payload.sub, payload.orgId]
    );

    // Also include teams where user is manager
    const managedTeamsRes = await db.query<{ id: string }>(
      'SELECT id FROM teams WHERE manager_id = $1 AND organization_id = $2',
      [payload.sub, payload.orgId]
    );

    const teamSet = new Set<string>([
      ...teamsRes.rows.map((r) => r.team_id),
      ...managedTeamsRes.rows.map((r) => r.id),
    ]);

    req.user = {
      userId: payload.sub,
      organizationId: payload.orgId,
      roleCode: payload.role,
      email: payload.email,
      firstName: payload.firstName,
      lastName: payload.lastName,
      teamIds: Array.from(teamSet),
    };
    next();
  } catch (err) {
    if (err instanceof AppError) return next(err);
    return next(new AppError(401, 'INVALID_TOKEN', 'Invalid or expired access token.'));
  }
}

export function requirePermission(permission: string) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required.'));
    }
    if (!hasPermission(req.user.roleCode, permission)) {
      return next(
        new AppError(403, 'FORBIDDEN', `Role '${req.user.roleCode}' lacks permission '${permission}'.`)
      );
    }
    return next();
  };
}

export function requireRoles(...roles: RoleCode[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required.'));
    }
    if (!roles.includes(req.user.roleCode)) {
      return next(new AppError(403, 'FORBIDDEN', 'Insufficient role privileges.'));
    }
    return next();
  };
}

/**
 * Resource-level visibility SQL helper:
 * - crm_admin: all records in organization
 * - sales_manager: own records + records in their managed/member teams + unassigned
 * - marketing_user: all leads/contacts in organization
 * - support_user: all contacts/companies in organization
 * - sales_rep: own records, records in their team, or opportunities where they are an opportunity_team_member
 */
export function buildVisibilityClause(
  user: AuthUser,
  alias: string,
  params: unknown[],
  options?: { allowOpportunityTeam?: boolean; openToMarketing?: boolean; openToSupport?: boolean }
): string {
  if (user.roleCode === 'crm_admin') return 'TRUE';
  if (user.roleCode === 'marketing_user' && options?.openToMarketing) return 'TRUE';
  if (user.roleCode === 'support_user' && options?.openToSupport) return 'TRUE';

  const conditions: string[] = [];
  params.push(user.userId);
  const userIdx = params.length;
  conditions.push(`${alias}.owner_id = $${userIdx}`);
  conditions.push(`${alias}.owner_id IS NULL`);

  if (user.teamIds.length > 0 && (user.roleCode === 'sales_manager' || user.roleCode === 'sales_rep')) {
    params.push(user.teamIds);
    const teamIdx = params.length;
    conditions.push(`${alias}.team_id = ANY($${teamIdx}::uuid[])`);
  }

  if (options?.allowOpportunityTeam) {
    conditions.push(
      `EXISTS (SELECT 1 FROM opportunity_team_members otm WHERE otm.opportunity_id = ${alias}.id AND otm.user_id = $${userIdx} AND otm.organization_id = ${alias}.organization_id)`
    );
  }

  return `(${conditions.join(' OR ')})`;
}
