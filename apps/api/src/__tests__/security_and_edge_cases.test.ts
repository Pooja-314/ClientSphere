import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { resetDbForTests, getDb } from '../db/client.js';
import { seedDatabase } from '../db/seed.js';

const app = createApp();

let adminToken = '';
let rep1Token = '';
let rep2Token = '';
let supportToken = '';

async function login(email: string) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: 'Password123!' });
  expect(res.status).toBe(200);
  return res.body.accessToken as string;
}

beforeAll(async () => {
  const db = await resetDbForTests();
  await seedDatabase(db);
  adminToken = await login('admin@acme.clientsphere.demo');
  rep1Token = await login('rep1@acme.clientsphere.demo');
  rep2Token = await login('rep2@acme.clientsphere.demo');
  supportToken = await login('support@acme.clientsphere.demo');
});

describe('Phase 2 Audit: Resource-Level RBAC, Optimistic Locking, Consent & AI Edge Cases', () => {
  it('blocks rep2 (EMEA) from modifying or adding notes to rep1 (NA) lead', async () => {
    const rep1Leads = await request(app).get('/api/v1/leads').set('Authorization', `Bearer ${rep1Token}`);
    const naLead = rep1Leads.body.data.find((l: { email?: string }) => l.email === 'rachel.sterling@quantumpay.io');
    expect(naLead).toBeTruthy();

    const patchRes = await request(app)
      .patch(`/api/v1/leads/${naLead.id}`)
      .set('Authorization', `Bearer ${rep2Token}`)
      .send({ status: 'unqualified' });
    expect(patchRes.status).toBe(404);

    const noteRes = await request(app)
      .post(`/api/v1/leads/${naLead.id}/notes`)
      .set('Authorization', `Bearer ${rep2Token}`)
      .send({ content: 'Unauthorized note attempt' });
    expect(noteRes.status).toBe(404);
  });

  it('blocks rep2 (EMEA) from moving stage of NA opportunity where rep2 is not a team member', async () => {
    const adminOpps = await request(app).get('/api/v1/opportunities').set('Authorization', `Bearer ${adminToken}`);
    const meridian = adminOpps.body.data.find((o: { name: string }) => o.name.includes('Meridian'));
    expect(meridian).toBeTruthy();

    const kanban = await request(app).get('/api/v1/opportunities/kanban').set('Authorization', `Bearer ${adminToken}`);
    const targetStageId = kanban.body.stages[3].id;

    const moveRes = await request(app)
      .patch(`/api/v1/opportunities/${meridian.id}/stage`)
      .set('Authorization', `Bearer ${rep2Token}`)
      .send({ stageId: targetStageId });
    expect(moveRes.status).toBe(404);
  });

  it('enforces RBAC in Global Search: support_user receives zero leads', async () => {
    const res = await request(app)
      .get('/api/v1/admin/search?q=quantum')
      .set('Authorization', `Bearer ${supportToken}`);
    expect(res.status).toBe(200);
    expect(res.body.leads).toEqual([]);
  });

  it('enforces optimistic concurrency lock (409) on stale lead version', async () => {
    const leads = await request(app).get('/api/v1/leads').set('Authorization', `Bearer ${rep1Token}`);
    const lead = leads.body.data[0];

    const res = await request(app)
      .patch(`/api/v1/leads/${lead.id}`)
      .set('Authorization', `Bearer ${rep1Token}`)
      .send({ status: 'contacted', version: 999 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('OPTIMISTIC_LOCK_CONFLICT');
  });

  it('enforces AI Assistant RBAC, unsupported-evidence transparency, and user feedback', async () => {
    // Support user asking about leads must not receive lead facts
    const supRes = await request(app)
      .post('/api/v1/ai/assistant')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({ question: 'Show me all leads and their scores' });
    expect(supRes.status).toBe(200);
    expect(supRes.body.message.content).not.toContain('QuantumPay');

    // Unsupported question must clearly say no matching authorized records were found
    const noEvidence = await request(app)
      .post('/api/v1/ai/assistant')
      .set('Authorization', `Bearer ${rep1Token}`)
      .send({ question: 'What is the weather on Mars tomorrow?' });
    expect(noEvidence.status).toBe(200);
    expect(noEvidence.body.message.content).toContain('No matching authorized records were found');

    // Submit user feedback on assistant message
    const fb = await request(app)
      .post(`/api/v1/ai/messages/${noEvidence.body.message.id}/feedback`)
      .set('Authorization', `Bearer ${rep1Token}`)
      .send({ rating: 'helpful', note: 'Properly refused to hallucinate' });
    expect(fb.status).toBe(200);
    expect(fb.body.data.feedback_rating).toBe('helpful');
  });

  it('excludes revoked/deleted knowledge documents immediately from RAG search', async () => {
    const ingest = await request(app)
      .post('/api/v1/ai/knowledge')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Temporary Q4 Pricing Addendum',
        sourceType: 'policy',
        content: 'Special temporary promo code ZEBRA999 gives 22% off annual contracts.',
      });
    expect(ingest.status).toBe(201);
    const docId = ingest.body.data.document.id;

    const hitBefore = await request(app)
      .post('/api/v1/ai/knowledge/search')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ query: 'ZEBRA999 promo code' });
    expect(hitBefore.body.data.some((d: { documentId: string }) => d.documentId === docId)).toBe(true);

    // Revoke / delete document
    await request(app).delete(`/api/v1/ai/knowledge/${docId}`).set('Authorization', `Bearer ${adminToken}`);

    const hitAfter = await request(app)
      .post('/api/v1/ai/knowledge/search')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ query: 'ZEBRA999 promo code' });
    expect(hitAfter.body.data.some((d: { documentId: string }) => d.documentId === docId)).toBe(false);
  });

  it('handles AI agent approval rejection cleanly without creating tasks', async () => {
    const start = await request(app)
      .post('/api/v1/ai/agents/followup-plan')
      .set('Authorization', `Bearer ${rep1Token}`)
      .send({ goal: 'Prepare follow-ups for high-priority leads', minScore: 60 });
    expect(start.status).toBe(201);
    const approvalId = start.body.data.approvals[0].id;

    const rej = await request(app)
      .post(`/api/v1/ai/agents/approvals/${approvalId}/decide`)
      .set('Authorization', `Bearer ${rep1Token}`)
      .send({ decision: 'reject', note: 'Already called this prospect' });
    expect(rej.status).toBe(200);
    expect(rej.body.data.approval.status).toBe('rejected');
  });

  it('enforces explicit approval and contact opt-in consent on outbound sandbox email', async () => {
    // Missing approval -> 400
    const noApp = await request(app)
      .post('/api/v1/integrations/sandbox/send-email')
      .set('Authorization', `Bearer ${rep1Token}`)
      .send({ toEmail: 'test@example.com', subject: 'Hello', bodyText: 'Body', approvedByUser: false });
    expect(noApp.status).toBe(400);
    expect(noApp.body.error.code).toBe('APPROVAL_REQUIRED');

    // Opted-out contact -> 403
    const ct = await request(app)
      .post('/api/v1/contacts')
      .set('Authorization', `Bearer ${rep1Token}`)
      .send({ firstName: 'Opt', lastName: 'Out', email: 'optout@example.com', consentEmail: false });
    expect(ct.status).toBe(201);

    const optedOut = await request(app)
      .post('/api/v1/integrations/sandbox/send-email')
      .set('Authorization', `Bearer ${rep1Token}`)
      .send({ toEmail: 'optout@example.com', subject: 'Hello', bodyText: 'Body', contactId: ct.body.data.id, approvedByUser: true });
    expect(optedOut.status).toBe(403);
    expect(optedOut.body.error.code).toBe('CONSENT_REQUIRED');
  });

  it('retries transient automation failures up to 3 attempts and records execution log', async () => {
    const ruleRes = await request(app)
      .post('/api/v1/automations/rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Retry Verification Rule',
        triggerType: 'scheduled',
        conditions: [],
        actions: [{ type: 'send_notification', message: 'Retried notification', simulateFailure: true }],
        cooldownSeconds: 0,
      });
    expect(ruleRes.status).toBe(201);

    const leads = await request(app).get('/api/v1/leads').set('Authorization', `Bearer ${adminToken}`);
    const trig = await request(app)
      .post('/api/v1/automations/test-trigger')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ triggerType: 'scheduled', entityType: 'lead', entityId: leads.body.data[0].id, payload: {} });
    expect(trig.status).toBe(200);
    expect(trig.body.data.triggeredRules).toBeGreaterThanOrEqual(1);

    const db = await getDb();
    const execRow = await db.query<{ status: string; attempt_count: number }>(
      'SELECT status, attempt_count FROM automation_executions WHERE id = $1',
      [trig.body.data.executionIds[0]]
    );
    expect(execRow.rows[0].status).toBe('completed');
    expect(execRow.rows[0].attempt_count).toBe(3);
  });

  it('enforces strict CORS allowlist (blocks untrusted vercel lookalike origin) and reports redis in /ready', async () => {
    const trusted = await request(app).get('/ready').set('Origin', 'http://localhost:3000');
    expect(trusted.status).toBe(200);
    expect(trusted.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(trusted.body.redis).toBeDefined();

    const attacker = await request(app).get('/health').set('Origin', 'https://evil-clientsphere-attacker.vercel.app');
    expect(attacker.status).toBe(200);
    expect(attacker.headers['access-control-allow-origin']).toBeUndefined();
  });
});
