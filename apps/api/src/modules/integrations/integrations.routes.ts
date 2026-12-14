import { Router } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import { computeLeadScore, normalizeEmail, normalizeName } from '../../utils/normalize.js';

export const integrationsRouter = Router();

export function verifyWebhookSignature(payload: string, signatureHeader?: string): boolean {
  if (!signatureHeader) return false;
  const expected = crypto.createHmac('sha256', env.webhookSigningSecret).update(payload).digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(signatureHeader.replace(/^sha256=/, ''), 'utf8');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

// External Lead Capture Endpoint (API token authenticated, tenant-mapped)
integrationsRouter.post('/lead-capture', async (req, res, next) => {
  try {
    const token = req.headers['x-lead-capture-token'];
    if (token !== env.leadCaptureToken) {
      throw new AppError(401, 'INVALID_CAPTURE_TOKEN', 'Invalid lead capture token.');
    }

    const body = z.object({
      organizationSlug: z.string().min(1),
      firstName: z.string().min(1).max(100),
      lastName: z.string().min(1).max(100),
      email: z.string().email(),
      companyName: z.string().max(200).optional(),
      jobTitle: z.string().max(140).optional(),
      source: z.string().default('external_lead_capture'),
      consentGiven: z.boolean().default(true),
    }).parse(req.body);

    const db = await getDb();
    const org = await db.query<{ id: string }>('SELECT id FROM organizations WHERE slug = $1', [body.organizationSlug]);
    if (org.rows.length === 0) throw new AppError(404, 'ORG_NOT_FOUND', 'Target organization not found.');
    const orgId = org.rows[0].id;

    const scored = computeLeadScore({
      email: body.email,
      company_name: body.companyName,
      job_title: body.jobTitle,
      source: body.source,
    });

    const lead = await db.query(
      `INSERT INTO leads (
        organization_id, first_name, last_name, normalized_name, email, normalized_email,
        company_name, job_title, status, source, score, score_factors
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'new',$9,$10,$11::jsonb) RETURNING *`,
      [
        orgId, body.firstName, body.lastName, normalizeName(body.firstName, body.lastName),
        body.email, normalizeEmail(body.email), body.companyName || null, body.jobTitle || null,
        body.source, scored.score, JSON.stringify(scored.factors),
      ]
    );

    res.status(201).json({ data: lead.rows[0], mode: 'sandbox_lead_capture' });
  } catch (err) {
    next(err);
  }
});

// Telephony / External Webhook Receiver with HMAC Signature Verification + Idempotency
integrationsRouter.post('/webhooks/:source', async (req, res, next) => {
  try {
    const source = req.params.source;
    const rawBody = JSON.stringify(req.body || {});
    const sig = req.headers['x-clientsphere-signature'] as string | undefined;
    const sigValid = verifyWebhookSignature(rawBody, sig);

    if (!sigValid) {
      throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Webhook HMAC signature verification failed.');
    }

    const body = z.object({
      organizationSlug: z.string().min(1),
      eventId: z.string().min(1).max(160),
      eventType: z.string().min(1).max(80),
      data: z.record(z.unknown()).default({}),
    }).parse(req.body);

    const db = await getDb();
    const org = await db.query<{ id: string }>('SELECT id FROM organizations WHERE slug = $1', [body.organizationSlug]);
    if (org.rows.length === 0) throw new AppError(404, 'ORG_NOT_FOUND', 'Organization not found.');
    const orgId = org.rows[0].id;

    // Idempotent webhook storage
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO webhook_events (organization_id, external_event_id, source, event_type, signature_valid, payload, status, processed_at)
       VALUES ($1,$2,$3,$4,TRUE,$5::jsonb,'processed',NOW())
       ON CONFLICT (organization_id, source, external_event_id) DO NOTHING
       RETURNING id`,
      [orgId, body.eventId, source, body.eventType, JSON.stringify(body.data)]
    );

    if (inserted.rows.length === 0) {
      return res.json({ status: 'duplicate_ignored', eventId: body.eventId });
    }

    // If telephony call completed, log a Call Activity automatically
    if (source === 'telephony' && body.eventType === 'call.completed') {
      const act = await db.query<{ id: string }>(
        `INSERT INTO activities (organization_id, activity_type, subject, status, priority, completed_at)
         VALUES ($1, 'call', $2, 'completed', 'medium', NOW()) RETURNING id`,
        [orgId, String(body.data.subject || 'Inbound Telephony Call')]
      );
      await db.query(
        `INSERT INTO calls (organization_id, activity_id, direction, phone_number, duration_seconds, outcome)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [orgId, act.rows[0].id, String(body.data.direction || 'inbound'), String(body.data.phoneNumber || ''), Number(body.data.durationSeconds || 0), String(body.data.outcome || 'completed')]
      );
    }

    res.status(201).json({ status: 'processed', webhookEventId: inserted.rows[0].id });
  } catch (err) {
    next(err);
  }
});

// Authenticated Integration Management Endpoints
integrationsRouter.use(requireAuth);

integrationsRouter.get('/', requirePermission('integrations:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const [list, events] = await Promise.all([
      db.query('SELECT * FROM integrations WHERE organization_id = $1 ORDER BY provider_type ASC', [req.user!.organizationId]),
      db.query('SELECT * FROM webhook_events WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 30', [req.user!.organizationId]),
    ]);
    res.json({ data: list.rows, recentWebhooks: events.rows });
  } catch (err) {
    next(err);
  }
});

integrationsRouter.post('/sandbox/send-email', requirePermission('activities:write'), async (req, res, next) => {
  try {
    const body = z.object({
      toEmail: z.string().email(),
      subject: z.string().min(1).max(255),
      bodyText: z.string().min(1).max(10000),
      contactId: z.string().uuid().optional().nullable(),
      leadId: z.string().uuid().optional().nullable(),
      approvedByUser: z.boolean().default(false),
    }).parse(req.body);

    if (!body.approvedByUser) {
      throw new AppError(400, 'APPROVAL_REQUIRED', 'Explicit user approval is required before sending outbound email.');
    }

    const db = await getDb();
    const orgId = req.user!.organizationId;

    // Check contact consent if contactId provided
    if (body.contactId) {
      const c = await db.query<{ consent_email: boolean }>('SELECT consent_email FROM contacts WHERE id = $1 AND organization_id = $2', [body.contactId, orgId]);
      if (c.rows.length > 0 && !c.rows[0].consent_email) {
        throw new AppError(403, 'CONSENT_REQUIRED', 'Contact has opted out of email communications.');
      }
    }

    const messageId = `sandbox-msg-${crypto.randomUUID()}`;
    const act = await db.query<{ id: string }>(
      `INSERT INTO activities (organization_id, activity_type, subject, description, status, assigned_to, created_by, contact_id, lead_id, completed_at)
       VALUES ($1,'email',$2,$3,'completed',$4,$4,$5,$6,NOW()) RETURNING id`,
      [orgId, body.subject, body.bodyText, req.user!.userId, body.contactId || null, body.leadId || null]
    );
    await db.query(
      `INSERT INTO email_activities (organization_id, activity_id, from_email, to_email, body_text, delivery_status, provider_message_id, sent_at)
       VALUES ($1,$2,$3,$4,$5,'sent',$6,NOW())`,
      [orgId, act.rows[0].id, req.user!.email, body.toEmail, body.bodyText, messageId]
    );

    res.status(201).json({
      data: { activityId: act.rows[0].id, providerMessageId: messageId, mode: 'sandbox', status: 'sent' },
    });
  } catch (err) {
    next(err);
  }
});
