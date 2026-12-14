import { Request, Response, NextFunction } from 'express';
import { getDb } from '../db/client.js';

export async function idempotencyMiddleware(req: Request, res: Response, next: NextFunction) {
  const key = req.headers['idempotency-key'];
  if (!key || typeof key !== 'string' || !req.user) {
    return next();
  }

  const db = await getDb();
  const endpoint = `${req.method}:${req.baseUrl}${req.path}`;
  const existing = await db.query<{ response_status: number; response_body: unknown }>(
    `SELECT response_status, response_body FROM idempotency_keys
     WHERE organization_id = $1 AND key = $2 AND endpoint = $3 AND expires_at > NOW()`,
    [req.user.organizationId, key, endpoint]
  );

  if (existing.rows.length > 0) {
    res.setHeader('X-Idempotent-Replayed', 'true');
    return res.status(existing.rows[0].response_status).json(existing.rows[0].response_body);
  }

  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (res.statusCode >= 200 && res.statusCode < 300 && req.user) {
      db.query(
        `INSERT INTO idempotency_keys (organization_id, key, endpoint, response_status, response_body, expires_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, NOW() + INTERVAL '24 hours')
         ON CONFLICT (organization_id, key, endpoint) DO NOTHING`,
        [req.user.organizationId, key, endpoint, res.statusCode, JSON.stringify(body)]
      ).catch(() => {});
    }
    return originalJson(body);
  }) as Response['json'];

  return next();
}
