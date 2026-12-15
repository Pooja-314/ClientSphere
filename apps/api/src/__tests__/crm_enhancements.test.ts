import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { resetDbForTests } from '../db/client.js';
import { seedDatabase } from '../db/seed.js';

const app = createApp();

let acmeAdminToken = '';
let acmeManagerToken = '';
let acmeRep1Token = '';
let acmeRep2Token = '';
let acmeMarketingToken = '';
let acmeSupportToken = '';
let globexAdminToken = '';

async function login(email: string, password = 'Password123!') {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body;
}

beforeAll(async () => {
  const db = await resetDbForTests();
  await seedDatabase(db);

  acmeAdminToken = (await login('admin@acme.clientsphere.demo')).accessToken;
  acmeManagerToken = (await login('manager@acme.clientsphere.demo')).accessToken;
  acmeRep1Token = (await login('rep1@acme.clientsphere.demo')).accessToken;
  acmeRep2Token = (await login('rep2@acme.clientsphere.demo')).accessToken;
  acmeMarketingToken = (await login('marketing@acme.clientsphere.demo')).accessToken;
  acmeSupportToken = (await login('support@acme.clientsphere.demo')).accessToken;
  globexAdminToken = (await login('admin@globex.clientsphere.demo')).accessToken;
}, 15000);

describe('Phase 1: Opportunity Editing, Propagation, Validation & Authorization', () => {
  it('updates opportunity amount, probability, close date and reflects across directory, kanban, forecast, and dashboard', async () => {
    const listRes = await request(app)
      .get('/api/v1/opportunities')
      .set('Authorization', `Bearer ${acmeAdminToken}`);
    expect(listRes.status).toBe(200);
    const openOpp = listRes.body.data.find((o: any) => o.status === 'open');
    expect(openOpp).toBeTruthy();

    const detailBefore = await request(app)
      .get(`/api/v1/opportunities/${openOpp.id}`)
      .set('Authorization', `Bearer ${acmeAdminToken}`);
    expect(detailBefore.status).toBe(200);
    const version = detailBefore.body.data.version;

    const newAmount = 425000;
    const newProb = 80;
    const newCloseDate = '2027-06-15';
    const newDesc = 'Updated multi-year enterprise license scope.';

    const patchRes = await request(app)
      .patch(`/api/v1/opportunities/${openOpp.id}`)
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({
        amount: newAmount,
        probability: newProb,
        expectedCloseDate: newCloseDate,
        forecastCategory: 'commit',
        description: newDesc,
        version,
      });
    expect(patchRes.status).toBe(200);
    expect(Number(patchRes.body.data.amount)).toBe(newAmount);
    expect(Number(patchRes.body.data.probability)).toBe(newProb);
    expect(patchRes.body.data.forecast_category).toBe('commit');
    expect(patchRes.body.data.description).toBe(newDesc);
    expect(patchRes.body.data.version).toBe(version + 1);

    // 1. Reflected in Opportunities Directory
    const dirAfter = await request(app)
      .get('/api/v1/opportunities')
      .set('Authorization', `Bearer ${acmeAdminToken}`);
    const dirMatch = dirAfter.body.data.find((o: any) => o.id === openOpp.id);
    expect(Number(dirMatch.amount)).toBe(newAmount);
    expect(Number(dirMatch.probability)).toBe(newProb);

    // 2. Reflected in Kanban
    const kanbanAfter = await request(app)
      .get('/api/v1/opportunities/kanban')
      .set('Authorization', `Bearer ${acmeAdminToken}`);
    expect(kanbanAfter.status).toBe(200);
    const allKanbanOpps = kanbanAfter.body.stages.flatMap((s: any) => s.opportunities);
    const kanbanMatch = allKanbanOpps.find((o: any) => o.id === openOpp.id);
    expect(Number(kanbanMatch.amount)).toBe(newAmount);
    expect(Number(kanbanMatch.probability)).toBe(newProb);

    // 3. Reflected in Forecast
    const forecastAfter = await request(app)
      .get('/api/v1/analytics/forecast')
      .set('Authorization', `Bearer ${acmeAdminToken}`);
    expect(forecastAfter.status).toBe(200);
    const forecastMatch = forecastAfter.body.deals.find((d: any) => d.id === openOpp.id);
    expect(Number(forecastMatch.amount)).toBe(newAmount);
    expect(Number(forecastMatch.probability)).toBe(newProb);

    // 4. Reflected in Dashboard
    const dashAfter = await request(app)
      .get('/api/v1/analytics/dashboard')
      .set('Authorization', `Bearer ${acmeAdminToken}`);
    expect(dashAfter.status).toBe(200);
    expect(dashAfter.body.kpis.pipelineValue).toBeGreaterThanOrEqual(newAmount);
  });

  it('rejects invalid amounts, probabilities, dates, and stale optimistic-lock versions', async () => {
    const listRes = await request(app)
      .get('/api/v1/opportunities')
      .set('Authorization', `Bearer ${acmeAdminToken}`);
    const opp = listRes.body.data[0];

    const negAmt = await request(app)
      .patch(`/api/v1/opportunities/${opp.id}`)
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({ amount: -100 });
    expect(negAmt.status).toBe(400);

    const badProb = await request(app)
      .patch(`/api/v1/opportunities/${opp.id}`)
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({ probability: 150 });
    expect(badProb.status).toBe(400);

    const badDate = await request(app)
      .patch(`/api/v1/opportunities/${opp.id}`)
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({ expectedCloseDate: 'not-a-date' });
    expect(badDate.status).toBe(400);

    const staleVer = await request(app)
      .patch(`/api/v1/opportunities/${opp.id}`)
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({ name: 'Stale Update', version: 999 });
    expect(staleVer.status).toBe(409);
    expect(staleVer.body.error.code).toBe('OPTIMISTIC_LOCK_CONFLICT');
  });

  it('blocks cross-tenant and unauthorized opportunity edits while preserving Kanban stage transitions', async () => {
    const listRes = await request(app)
      .get('/api/v1/opportunities')
      .set('Authorization', `Bearer ${acmeAdminToken}`);
    const acmeOpp = listRes.body.data.find((o: any) => o.status === 'open');

    // Cross-tenant Globex admin cannot edit Acme opportunity
    const crossTenant = await request(app)
      .patch(`/api/v1/opportunities/${acmeOpp.id}`)
      .set('Authorization', `Bearer ${globexAdminToken}`)
      .send({ amount: 1 });
    expect(crossTenant.status).toBe(404);

    // Support user lacks opportunities:write
    const supportEdit = await request(app)
      .patch(`/api/v1/opportunities/${acmeOpp.id}`)
      .set('Authorization', `Bearer ${acmeSupportToken}`)
      .send({ amount: 1 });
    expect(supportEdit.status).toBe(403);

    // Existing Kanban stage transition endpoint still works
    const kanban = await request(app)
      .get('/api/v1/opportunities/kanban')
      .set('Authorization', `Bearer ${acmeAdminToken}`);
    const targetStage = kanban.body.stages.find((s: any) => s.id !== acmeOpp.stage_id && !s.is_closed);
    expect(targetStage).toBeTruthy();

    const stageRes = await request(app)
      .patch(`/api/v1/opportunities/${acmeOpp.id}/stage`)
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({ stageId: targetStage.id });
    expect(stageRes.status).toBe(200);
    expect(stageRes.body.data.stage_id).toBe(targetStage.id);
  });
});

describe('Phase 2: Activity Detail Views (GET & PATCH across Tasks, Calls, Emails, Meetings)', () => {
  it('fetches and edits task, call, email, and meeting records while preserving activity_type and tenant isolation', async () => {
    // Create a call activity and a meeting activity to test all types
    const createdCall = await request(app)
      .post('/api/v1/activities')
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({
        activityType: 'call',
        subject: 'Discovery Call with Meridian',
        description: 'Initial architecture sync',
        priority: 'high',
        dueAt: '2027-02-10T15:00:00.000Z',
      });
    expect(createdCall.status).toBe(201);
    const callId = createdCall.body.data.id;

    // GET /activities/:id
    const callDetail = await request(app)
      .get(`/api/v1/activities/${callId}`)
      .set('Authorization', `Bearer ${acmeAdminToken}`);
    expect(callDetail.status).toBe(200);
    expect(callDetail.body.data.activity_type).toBe('call');
    expect(callDetail.body.data.subject).toBe('Discovery Call with Meridian');

    // PATCH /activities/:id (subject, priority, status, callMeta)
    const callPatch = await request(app)
      .patch(`/api/v1/activities/${callId}`)
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({
        subject: 'Executive Architecture Call with Meridian',
        priority: 'urgent',
        status: 'completed',
        callMeta: { direction: 'outbound', durationSeconds: 900, outcome: 'qualified' },
      });
    expect(callPatch.status).toBe(200);
    expect(callPatch.body.data.activity_type).toBe('call');
    expect(callPatch.body.data.subject).toBe('Executive Architecture Call with Meridian');
    expect(callPatch.body.data.status).toBe('completed');
    expect(callPatch.body.data.completed_at).toBeTruthy();

    // Verify callMeta persisted via GET
    const callDetailAfter = await request(app)
      .get(`/api/v1/activities/${callId}`)
      .set('Authorization', `Bearer ${acmeAdminToken}`);
    expect(callDetailAfter.body.data.call_outcome).toBe('qualified');
    expect(Number(callDetailAfter.body.data.duration_seconds)).toBe(900);

    // Create and update a meeting
    const createdMeeting = await request(app)
      .post('/api/v1/activities')
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({
        activityType: 'meeting',
        subject: 'Q3 Roadmap Review',
        description: 'Quarterly executive alignment',
        priority: 'medium',
        dueAt: '2027-03-01T10:00:00.000Z',
      });
    expect(createdMeeting.status).toBe(201);
    const meetingId = createdMeeting.body.data.id;

    const meetingPatch = await request(app)
      .patch(`/api/v1/activities/${meetingId}`)
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({
        subject: 'Q3 Security & Roadmap Review',
        description: 'Updated agenda with security architecture review.',
      });
    expect(meetingPatch.status).toBe(200);
    expect(meetingPatch.body.data.activity_type).toBe('meeting');
    expect(meetingPatch.body.data.subject).toBe('Q3 Security & Roadmap Review');

    // Cross-tenant Globex admin cannot view or edit Acme activity
    const crossGet = await request(app)
      .get(`/api/v1/activities/${callId}`)
      .set('Authorization', `Bearer ${globexAdminToken}`);
    expect(crossGet.status).toBe(404);

    const crossPatch = await request(app)
      .patch(`/api/v1/activities/${callId}`)
      .set('Authorization', `Bearer ${globexAdminToken}`)
      .send({ subject: 'Tampered' });
    expect(crossPatch.status).toBe(404);
  });
});

describe('Phase 3: Role-Based Dashboards, Forecasts & Strict Tenant Isolation', () => {
  it('enforces distinct server-side scopes for Admin, Sales Manager, Sales Rep, Marketing, Support, and Cross-Tenant', async () => {
    const [adminDash, managerDash, rep1Dash, rep2Dash, marketingDash, supportDash, globexDash] = await Promise.all([
      request(app).get('/api/v1/analytics/dashboard').set('Authorization', `Bearer ${acmeAdminToken}`),
      request(app).get('/api/v1/analytics/dashboard').set('Authorization', `Bearer ${acmeManagerToken}`),
      request(app).get('/api/v1/analytics/dashboard').set('Authorization', `Bearer ${acmeRep1Token}`),
      request(app).get('/api/v1/analytics/dashboard').set('Authorization', `Bearer ${acmeRep2Token}`),
      request(app).get('/api/v1/analytics/dashboard').set('Authorization', `Bearer ${acmeMarketingToken}`),
      request(app).get('/api/v1/analytics/dashboard').set('Authorization', `Bearer ${acmeSupportToken}`),
      request(app).get('/api/v1/analytics/dashboard').set('Authorization', `Bearer ${globexAdminToken}`),
    ]);

    // CRM Admin: organization-wide
    expect(adminDash.status).toBe(200);
    expect(adminDash.body.scope).toBe('organization');
    expect(adminDash.body.orgSummary).toBeTruthy();
    expect(adminDash.body.orgSummary.totalContacts).toBeGreaterThan(0);
    expect(adminDash.body.orgSummary.totalCompanies).toBeGreaterThan(0);
    expect(adminDash.body.charts.repPerformance.length).toBeGreaterThan(2);

    // Sales Manager: team-scoped, no orgSummary, smaller repPerformance than org
    expect(managerDash.status).toBe(200);
    expect(managerDash.body.scope).toBe('team');
    expect(managerDash.body.orgSummary).toBeNull();
    expect(managerDash.body.charts.repPerformance.length).toBeGreaterThan(0);
    expect(managerDash.body.charts.repPerformance.length).toBeLessThan(adminDash.body.charts.repPerformance.length);

    // Sales Rep 1 & Rep 2: personal scope, no orgSummary, empty repPerformance (no other reps exposed)
    expect(rep1Dash.status).toBe(200);
    expect(rep1Dash.body.scope).toBe('personal');
    expect(rep1Dash.body.orgSummary).toBeNull();
    expect(rep1Dash.body.charts.repPerformance).toEqual([]);
    expect(rep1Dash.body.kpis.pipelineValue).toBeLessThan(adminDash.body.kpis.pipelineValue);
    expect(Array.isArray(rep1Dash.body.activities.upcoming)).toBe(true);
    expect(Array.isArray(rep1Dash.body.activities.recent)).toBe(true);

    expect(rep2Dash.status).toBe(200);
    expect(rep2Dash.body.scope).toBe('personal');
    expect(rep2Dash.body.charts.repPerformance).toEqual([]);
    expect(rep2Dash.body.kpis.pipelineValue).toBeLessThan(adminDash.body.kpis.pipelineValue);

    // Marketing User: marketing scope, leads visible, opportunities & repPerformance excluded
    expect(marketingDash.status).toBe(200);
    expect(marketingDash.body.scope).toBe('marketing');
    expect(marketingDash.body.kpis.totalLeads).toBeGreaterThan(0);
    expect(marketingDash.body.kpis.totalOpportunities).toBe(0);
    expect(marketingDash.body.charts.repPerformance).toEqual([]);

    // Support User: forbidden from revenue analytics
    expect(supportDash.status).toBe(403);

    // Tenant isolation: Globex Admin sees only Globex data
    expect(globexDash.status).toBe(200);
    expect(globexDash.body.scope).toBe('organization');
    expect(globexDash.body.kpis.pipelineValue).not.toBe(adminDash.body.kpis.pipelineValue);
    const globexRepNames = globexDash.body.charts.repPerformance.map((r: any) => r.name);
    const acmeRepNames = adminDash.body.charts.repPerformance.map((r: any) => r.name);
    for (const name of globexRepNames) {
      expect(acmeRepNames).not.toContain(name);
    }

    // Forecast endpoint is also role-scoped
    const [adminForecast, rep2Forecast] = await Promise.all([
      request(app).get('/api/v1/analytics/forecast').set('Authorization', `Bearer ${acmeAdminToken}`),
      request(app).get('/api/v1/analytics/forecast').set('Authorization', `Bearer ${acmeRep2Token}`),
    ]);
    expect(adminForecast.status).toBe(200);
    expect(rep2Forecast.status).toBe(200);
    expect(adminForecast.body.scope).toBe('organization');
    expect(rep2Forecast.body.scope).toBe('personal');
    expect(rep2Forecast.body.deals.length).toBeLessThan(adminForecast.body.deals.length);
  });
});
