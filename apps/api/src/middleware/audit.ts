import { getDb } from '../db/client.js';

export async function recordAuditLog(params: {
  organizationId: string;
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  correlationId?: string | null;
  ipAddress?: string | null;
  changes?: Record<string, unknown>;
  status?: 'success' | 'denied' | 'failed';
}): Promise<void> {
  try {
    const db = await getDb();
    await db.query(
      `INSERT INTO audit_logs (
        organization_id, actor_id, actor_role, action, resource_type,
        resource_id, correlation_id, ip_address, changes, status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)`,
      [
        params.organizationId,
        params.actorId ?? null,
        params.actorRole ?? null,
        params.action,
        params.resourceType,
        params.resourceId ?? null,
        params.correlationId ?? null,
        params.ipAddress ?? null,
        JSON.stringify(params.changes ?? {}),
        params.status ?? 'success',
      ]
    );
  } catch {
    // Audit logging should not crash the request if already failing
  }
}
