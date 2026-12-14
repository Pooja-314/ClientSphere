import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { DbClient, getDb } from './client.js';
import { runMigrations } from './migrate.js';
import { computeLeadScore, normalizeDomain, normalizeEmail, normalizeName, normalizePhone } from '../utils/normalize.js';
import { logger } from '../config/logger.js';

export function computeDeterministicEmbedding(text: string, dims = 32): number[] {
  const vec = new Array<number>(dims).fill(0);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2);

  for (const token of tokens) {
    const hash = crypto.createHash('sha256').update(token).digest();
    for (let i = 0; i < dims; i++) {
      vec[i] += (hash[i % hash.length] / 255) * 2 - 1;
    }
  }
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vec.map((v) => Number((v / norm).toFixed(6)));
}

export async function seedDatabase(dbArg?: DbClient): Promise<{
  acmeOrgId: string;
  globexOrgId: string;
}> {
  const db = dbArg ?? (await getDb());
  await runMigrations(db);

  const existing = await db.query<{ id: string; slug: string }>(
    "SELECT id, slug FROM organizations WHERE slug IN ('acme-enterprise', 'globex-industries')"
  );
  if (existing.rows.length === 2) {
    const acme = existing.rows.find((r) => r.slug === 'acme-enterprise')!;
    const globex = existing.rows.find((r) => r.slug === 'globex-industries')!;
    return { acmeOrgId: acme.id, globexOrgId: globex.id };
  }

  const passwordHash = await bcrypt.hash('Password123!', 8);

  // 1. Organizations
  const acmeRes = await db.query<{ id: string }>(
    `INSERT INTO organizations (name, slug, domain, plan, settings)
     VALUES ('Acme Enterprise Solutions', 'acme-enterprise', 'acme.clientsphere.demo', 'enterprise', '{"currency":"USD","timezone":"UTC","fiscalYearStart":"January"}'::jsonb)
     RETURNING id`
  );
  const acmeOrgId = acmeRes.rows[0].id;

  const globexRes = await db.query<{ id: string }>(
    `INSERT INTO organizations (name, slug, domain, plan, settings)
     VALUES ('Globex Industries', 'globex-industries', 'globex.clientsphere.demo', 'enterprise', '{"currency":"USD","timezone":"UTC"}'::jsonb)
     RETURNING id`
  );
  const globexOrgId = globexRes.rows[0].id;

  // 2. Roles for both orgs
  const roleDefs = [
    ['CRM Administrator', 'crm_admin', 'Full organization administration and configuration'],
    ['Sales Manager', 'sales_manager', 'Team visibility, forecasting, pipeline & approvals'],
    ['Sales Representative', 'sales_rep', 'Manages assigned leads, contacts, opportunities, activities'],
    ['Marketing User', 'marketing_user', 'Manages lead capture, imports, scoring, and campaigns'],
    ['Support User', 'support_user', 'Customer profile and post-sales activity visibility'],
  ] as const;

  const createRoles = async (orgId: string) => {
    const map: Record<string, string> = {};
    for (const [name, code, desc] of roleDefs) {
      const r = await db.query<{ id: string }>(
        `INSERT INTO roles (organization_id, name, code, description) VALUES ($1, $2, $3, $4) RETURNING id`,
        [orgId, name, code, desc]
      );
      map[code] = r.rows[0].id;
    }
    return map;
  };

  const acmeRoles = await createRoles(acmeOrgId);
  const globexRoles = await createRoles(globexOrgId);

  // Lead status configs for Acme
  const statuses = [
    ['new', 'New', 1, false, '#3b82f6'],
    ['contacted', 'Contacted', 2, false, '#8b5cf6'],
    ['qualified', 'Qualified', 3, false, '#10b981'],
    ['nurturing', 'Nurturing', 4, false, '#f59e0b'],
    ['converted', 'Converted', 5, true, '#059669'],
    ['unqualified', 'Unqualified', 6, true, '#64748b'],
  ] as const;
  for (const [code, label, sortOrder, isTerminal, color] of statuses) {
    await db.query(
      `INSERT INTO lead_status_configs (organization_id, code, label, sort_order, is_terminal, color)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [acmeOrgId, code, label, sortOrder, isTerminal, color]
    );
    await db.query(
      `INSERT INTO lead_status_configs (organization_id, code, label, sort_order, is_terminal, color)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [globexOrgId, code, label, sortOrder, isTerminal, color]
    );
  }

  // 3. Users
  const insertUser = async (
    orgId: string,
    roleId: string,
    email: string,
    first: string,
    last: string,
    title: string
  ) => {
    const r = await db.query<{ id: string }>(
      `INSERT INTO users (organization_id, role_id, email, password_hash, first_name, last_name, title)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [orgId, roleId, email, passwordHash, first, last, title]
    );
    return r.rows[0].id;
  };

  const acmeAdmin = await insertUser(acmeOrgId, acmeRoles.crm_admin, 'admin@acme.clientsphere.demo', 'Elena', 'Vance', 'VP of Revenue Operations');
  const acmeManager = await insertUser(acmeOrgId, acmeRoles.sales_manager, 'manager@acme.clientsphere.demo', 'Marcus', 'Thorne', 'Enterprise Sales Manager');
  const acmeRep1 = await insertUser(acmeOrgId, acmeRoles.sales_rep, 'rep1@acme.clientsphere.demo', 'Priya', 'Patel', 'Senior Account Executive');
  const acmeRep2 = await insertUser(acmeOrgId, acmeRoles.sales_rep, 'rep2@acme.clientsphere.demo', 'Liam', 'OConnor', 'Account Executive');
  const acmeMarketing = await insertUser(acmeOrgId, acmeRoles.marketing_user, 'marketing@acme.clientsphere.demo', 'Sofia', 'Reyes', 'Demand Generation Lead');
  const acmeSupport = await insertUser(acmeOrgId, acmeRoles.support_user, 'support@acme.clientsphere.demo', 'Noah', 'Kim', 'Enterprise Support Specialist');

  const globexAdmin = await insertUser(globexOrgId, globexRoles.crm_admin, 'admin@globex.clientsphere.demo', 'Hank', 'Scorpio', 'Chief Executive');

  // 4. Teams
  const naTeamRes = await db.query<{ id: string }>(
    `INSERT INTO teams (organization_id, name, description, manager_id)
     VALUES ($1, 'North America Enterprise', 'Enterprise accounts across US & Canada', $2) RETURNING id`,
    [acmeOrgId, acmeManager]
  );
  const naTeamId = naTeamRes.rows[0].id;

  const emeaTeamRes = await db.query<{ id: string }>(
    `INSERT INTO teams (organization_id, name, description, manager_id)
     VALUES ($1, 'EMEA Growth', 'High-velocity mid-market accounts in Europe', $2) RETURNING id`,
    [acmeOrgId, acmeAdmin]
  );
  const emeaTeamId = emeaTeamRes.rows[0].id;

  await db.query(
    `INSERT INTO team_memberships (team_id, user_id, organization_id, role_in_team) VALUES
     ($1, $2, $5, 'manager'), ($1, $3, $5, 'member'), ($4, $6, $5, 'member')`,
    [naTeamId, acmeManager, acmeRep1, emeaTeamId, acmeOrgId, acmeRep2]
  );

  // 5. Pipelines & Stages
  const createPipeline = async (orgId: string, name: string, isDefault: boolean) => {
    const p = await db.query<{ id: string }>(
      `INSERT INTO pipelines (organization_id, name, description, is_default) VALUES ($1, $2, $3, $4) RETURNING id`,
      [orgId, name, `${name} workflow`, isDefault]
    );
    const pid = p.rows[0].id;
    const stageDefs = [
      ['Qualification', 'qualification', 1, 15, 'open', '#6366f1'],
      ['Discovery', 'discovery', 2, 30, 'open', '#3b82f6'],
      ['Proposal', 'proposal', 3, 55, 'open', '#0ea5e9'],
      ['Negotiation', 'negotiation', 4, 80, 'open', '#f59e0b'],
      ['Closed Won', 'closed_won', 5, 100, 'won', '#10b981'],
      ['Closed Lost', 'closed_lost', 6, 0, 'lost', '#ef4444'],
    ] as const;
    const stages: Record<string, string> = {};
    for (const [sname, code, order, prob, stype, color] of stageDefs) {
      const s = await db.query<{ id: string }>(
        `INSERT INTO pipeline_stages (organization_id, pipeline_id, name, code, sort_order, default_probability, stage_type, color)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [orgId, pid, sname, code, order, prob, stype, color]
      );
      stages[code] = s.rows[0].id;
    }
    return { id: pid, stages };
  };

  const acmeMainPipe = await createPipeline(acmeOrgId, 'Enterprise Sales Pipeline', true);
  await createPipeline(acmeOrgId, 'Expansion & Renewals Pipeline', false);
  const globexPipe = await createPipeline(globexOrgId, 'Globex Core Pipeline', true);

  // 6. Companies (Acme)
  const companyData = [
    ['Vanguard Cloud Systems', 'vanguardcloud.io', 'Cloud Infrastructure', '$100M-$500M', 240000000, 850, 'San Francisco', 'USA', acmeRep1, naTeamId],
    ['Meridian FinTech Group', 'meridianfintech.com', 'Financial Services', '$50M-$100M', 78000000, 320, 'New York', 'USA', acmeRep1, naTeamId],
    ['Helios BioAnalytics', 'heliosbio.org', 'Healthcare & Biotech', '$25M-$50M', 42000000, 190, 'Boston', 'USA', acmeManager, naTeamId],
    ['Nordic Logistics Corp', 'nordiclogistics.eu', 'Supply Chain', '$100M-$500M', 165000000, 610, 'Stockholm', 'Sweden', acmeRep2, emeaTeamId],
    ['Apex Robotics Ltd', 'apexrobotics.co.uk', 'Manufacturing', '$50M-$100M', 64000000, 280, 'London', 'UK', acmeRep2, emeaTeamId],
    ['Solstice Retail Holdings', 'solsticeretail.com', 'Retail & E-Commerce', '$500M+', 620000000, 2400, 'Chicago', 'USA', acmeRep1, naTeamId],
  ] as const;

  const companyIds: string[] = [];
  for (const c of companyData) {
    const r = await db.query<{ id: string }>(
      `INSERT INTO companies (organization_id, name, domain, normalized_domain, industry, revenue_range, annual_revenue, employee_count, website, city, country, owner_id, team_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [acmeOrgId, c[0], c[1], normalizeDomain(c[1]), c[2], c[3], c[4], c[5], `https://${c[1]}`, c[6], c[7], c[8], c[9]]
    );
    companyIds.push(r.rows[0].id);
  }

  // Globex Company (Tenant 2)
  const globexComp = await db.query<{ id: string }>(
    `INSERT INTO companies (organization_id, name, domain, normalized_domain, industry, annual_revenue, employee_count, owner_id)
     VALUES ($1, 'Cypress Creek Energy', 'cypressenergy.globex', 'cypressenergy.globex', 'Energy', 900000000, 4000, $2) RETURNING id`,
    [globexOrgId, globexAdmin]
  );

  // 7. Contacts (including multi-company contact!)
  const contactData = [
    ['Clara', 'Chen', 'clara.chen@vanguardcloud.io', '+1-415-555-0101', 'VP of Engineering', acmeRep1, naTeamId],
    ['David', 'Alvarez', 'd.alvarez@meridianfintech.com', '+1-212-555-0144', 'Chief Information Officer', acmeRep1, naTeamId],
    ['Dr. Hannah', 'Lindqvist', 'h.lindqvist@heliosbio.org', '+1-617-555-0192', 'Head of Data Operations', acmeManager, naTeamId],
    ['Soren', 'Bergstrom', 'soren@nordiclogistics.eu', '+46-8-555-0123', 'Director of Operations', acmeRep2, emeaTeamId],
    ['Amelia', 'Wright', 'amelia.wright@apexrobotics.co.uk', '+44-20-7946-0118', 'VP of Supply Chain', acmeRep2, emeaTeamId],
    ['Jordan', 'Blake', 'j.blake@solsticeretail.com', '+1-312-555-0177', 'Chief Revenue Officer', acmeRep1, naTeamId],
  ] as const;

  const contactIds: string[] = [];
  for (const ct of contactData) {
    const r = await db.query<{ id: string }>(
      `INSERT INTO contacts (organization_id, first_name, last_name, normalized_name, email, normalized_email, phone, normalized_phone, job_title, owner_id, team_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [acmeOrgId, ct[0], ct[1], normalizeName(ct[0], ct[1]), ct[2], normalizeEmail(ct[2]), ct[3], normalizePhone(ct[3]), ct[4], ct[5], ct[6]]
    );
    contactIds.push(r.rows[0].id);
  }

  // Many-to-many contact_companies: Clara Chen is BOTH VP Eng at Vanguard Cloud AND Board Advisor at Meridian FinTech!
  await db.query(
    `INSERT INTO contact_companies (organization_id, contact_id, company_id, relationship_role, is_primary) VALUES
     ($1, $2, $8, 'VP of Engineering', TRUE),
     ($1, $2, $9, 'Technical Advisory Board', FALSE),
     ($1, $3, $9, 'Chief Information Officer', TRUE),
     ($1, $4, $10, 'Head of Data Operations', TRUE),
     ($1, $5, $11, 'Director of Operations', TRUE),
     ($1, $6, $12, 'VP of Supply Chain', TRUE),
     ($1, $7, $13, 'Chief Revenue Officer', TRUE)`,
    [acmeOrgId, contactIds[0], contactIds[1], contactIds[2], contactIds[3], contactIds[4], contactIds[5],
     companyIds[0], companyIds[1], companyIds[2], companyIds[3], companyIds[4], companyIds[5]]
  );

  // 8. Leads (with explainable scoring & duplicate candidate)
  const leadSeed = [
    ['Rachel', 'Sterling', 'rachel.sterling@quantumpay.io', '+1-415-555-0211', 'QuantumPay Inc', 'quantumpay.io', 'VP of Revenue', 'FinTech', 'qualified', 'demo_request', 145000, acmeRep1, naTeamId],
    ['Omar', 'Farooq', 'omar.farooq@stratosai.com', '+1-650-555-0224', 'Stratos AI', 'stratosai.com', 'CTO', 'AI & Software', 'qualified', 'referral', 210000, acmeRep1, naTeamId],
    ['Elena', 'Kowalski', 'e.kowalski@eurogrid.de', '+49-30-555-0199', 'EuroGrid Energy', 'eurogrid.de', 'Director of IT', 'Energy', 'contacted', 'webinar', 95000, acmeRep2, emeaTeamId],
    ['Trevor', 'Hines', 'trevor@cobaltmedia.co', '+1-310-555-0288', 'Cobalt Media', 'cobaltmedia.co', 'Sales Operations Manager', 'Media', 'new', 'website', 48000, acmeRep1, naTeamId],
    ['Mei', 'Tanaka', 'mei.tanaka@kurodacorp.jp', '+81-3-5555-0133', 'Kuroda Industrial', 'kurodacorp.jp', 'Head of Digital Transformation', 'Manufacturing', 'qualified', 'partner', 180000, acmeManager, naTeamId],
    ['Lucas', 'Mendez', 'lucas@vervehealth.io', '+1-512-555-0299', 'Verve Health', 'vervehealth.io', 'VP of Operations', 'Healthcare', 'new', 'inbound_enterprise', 120000, acmeRep1, naTeamId],
    ['Rachel', 'Sterling', 'rachel.sterling@quantumpay.io', '+1-415-555-0211', 'QuantumPay', 'quantumpay.io', 'VP Revenue', 'FinTech', 'new', 'event', 140000, acmeMarketing, naTeamId],
    ['Nadia', 'Bensaid', 'nadia@lumierelux.fr', '+33-1-555-0147', 'Lumiere Retail', 'lumierelux.fr', 'Marketing Director', 'Retail', 'nurturing', 'website', 62000, acmeRep2, emeaTeamId],
  ] as const;

  const leadIds: string[] = [];
  for (const l of leadSeed) {
    const scored = computeLeadScore({
      email: l[2],
      phone: l[3],
      company_name: l[4],
      job_title: l[6],
      source: l[9],
      estimated_value: l[10],
      industry: l[7],
    });
    const r = await db.query<{ id: string }>(
      `INSERT INTO leads (
        organization_id, first_name, last_name, normalized_name, email, normalized_email,
        phone, normalized_phone, company_name, company_domain, normalized_domain,
        job_title, industry, status, source, score, score_factors, estimated_value, owner_id, team_id
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18,$19,$20) RETURNING id`,
      [
        acmeOrgId, l[0], l[1], normalizeName(l[0], l[1]), l[2], normalizeEmail(l[2]),
        l[3], normalizePhone(l[3]), l[4], l[5], normalizeDomain(l[5]),
        l[6], l[7], l[8], l[9], scored.score, JSON.stringify(scored.factors), l[10], l[11], l[12],
      ]
    );
    leadIds.push(r.rows[0].id);
  }

  // Seed duplicate candidate between lead 0 and lead 6
  await db.query(
    `INSERT INTO duplicate_candidates (organization_id, entity_type, primary_entity_id, duplicate_entity_id, match_strategy, confidence_score, matched_fields)
     VALUES ($1, 'lead', $2, $3, 'exact_email_and_phone', 98.5, '["normalized_email","normalized_phone","normalized_name"]'::jsonb)`,
    [acmeOrgId, leadIds[0], leadIds[6]]
  );

  // Globex Lead (Tenant 2)
  await db.query(
    `INSERT INTO leads (organization_id, first_name, last_name, normalized_name, email, normalized_email, company_name, status, source, score, estimated_value, owner_id)
     VALUES ($1, 'Secret', 'Prospect', 'secret prospect', 'secret@globex-target.io', 'secret@globex-target.io', 'Globex Secret Target', 'qualified', 'referral', 92, 500000, $2)`,
    [globexOrgId, globexAdmin]
  );

  // 9. Opportunities (Open, Won, Lost, plus multi-rep collaboration)
  const oppSeed = [
    ['Vanguard Global Cloud CRM Rollout', 'negotiation', companyIds[0], contactIds[0], acmeRep1, naTeamId, 240000, 80, 'open', 'commit', '2026-12-28', null],
    ['Meridian Core Wealth Automation', 'proposal', companyIds[1], contactIds[1], acmeRep1, naTeamId, 165000, 55, 'open', 'best_case', '2027-01-20', null],
    ['Helios Clinical Sales Intelligence', 'discovery', companyIds[2], contactIds[2], acmeManager, naTeamId, 110000, 30, 'open', 'pipeline', '2027-02-15', null],
    ['Nordic Logistics Fleet Portal', 'proposal', companyIds[3], contactIds[3], acmeRep2, emeaTeamId, 135000, 55, 'open', 'best_case', '2027-01-30', null],
    ['Apex Robotics EMEA Expansion', 'qualification', companyIds[4], contactIds[4], acmeRep2, emeaTeamId, 88000, 15, 'open', 'pipeline', '2027-03-10', null],
    ['Solstice Omnichannel RevOps Suite', 'closed_won', companyIds[5], contactIds[5], acmeRep1, naTeamId, 320000, 100, 'won', 'closed', '2026-11-15', '2026-11-12'],
    ['Vanguard Analytics Add-on', 'closed_won', companyIds[0], contactIds[0], acmeManager, naTeamId, 95000, 100, 'won', 'closed', '2026-10-20', '2026-10-18'],
    ['Nordic Legacy Replacement', 'closed_lost', companyIds[3], contactIds[3], acmeRep2, emeaTeamId, 75000, 0, 'lost', 'omitted', '2026-11-01', '2026-10-29'],
  ] as const;

  const oppIds: string[] = [];
  for (const o of oppSeed) {
    const stageId = acmeMainPipe.stages[o[1]];
    const r = await db.query<{ id: string }>(
      `INSERT INTO opportunities (
        organization_id, name, pipeline_id, stage_id, company_id, primary_contact_id,
        owner_id, team_id, amount, probability, status, forecast_category, expected_close_date, actual_close_date
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
      [acmeOrgId, o[0], acmeMainPipe.id, stageId, o[2], o[3], o[4], o[5], o[6], o[7], o[8], o[9], o[10], o[11]]
    );
    oppIds.push(r.rows[0].id);
    await db.query(
      `INSERT INTO opportunity_stage_history (organization_id, opportunity_id, to_stage_id, changed_by, notes)
       VALUES ($1, $2, $3, $4, 'Initial stage assignment')`,
      [acmeOrgId, r.rows[0].id, stageId, o[4]]
    );
  }

  // Multi-representative collaboration on Vanguard Global Cloud CRM Rollout (Rep1 owner + Rep2 + Manager)
  await db.query(
    `INSERT INTO opportunity_team_members (organization_id, opportunity_id, user_id, member_role, split_percent) VALUES
     ($1, $2, $3, 'primary_owner', 60),
     ($1, $2, $4, 'solutions_co_seller', 25),
     ($1, $2, $5, 'executive_sponsor', 15)`,
    [acmeOrgId, oppIds[0], acmeRep1, acmeRep2, acmeManager]
  );

  // Globex Opportunity (Tenant 2)
  await db.query(
    `INSERT INTO opportunities (organization_id, name, pipeline_id, stage_id, company_id, owner_id, amount, probability, status, forecast_category)
     VALUES ($1, 'Globex Confidential MegaDeal', $2, $3, $4, $5, 950000, 80, 'open', 'commit')`,
    [globexOrgId, globexPipe.id, globexPipe.stages.negotiation, globexComp.rows[0].id, globexAdmin]
  );

  // 10. Activities (Tasks, Overdue tasks, Calls, Emails, Meetings, Follow-ups)
  const actSeed = [
    ['task', 'Send redlined MSA to Vanguard legal team', 'overdue', 'urgent', -2, acmeRep1, null, contactIds[0], companyIds[0], oppIds[0]],
    ['followup', 'Executive check-in with Rachel Sterling (QuantumPay)', 'overdue', 'high', -1, acmeRep1, leadIds[0], null, null, null],
    ['call', 'Discovery call with Omar Farooq on AI pipeline needs', 'completed', 'high', -3, acmeRep1, leadIds[1], null, null, null],
    ['email', 'Proposal deck & ROI calculator sent to Meridian CIO', 'completed', 'medium', -1, acmeRep1, null, contactIds[1], companyIds[1], oppIds[1]],
    ['meeting', 'Q4 Executive Architecture Review with Vanguard', 'pending', 'high', 2, acmeManager, null, contactIds[0], companyIds[0], oppIds[0]],
    ['task', 'Prepare Nordic Logistics security questionnaire', 'pending', 'medium', 3, acmeRep2, null, contactIds[3], companyIds[3], oppIds[3]],
    ['followup', 'Follow up with Lucas Mendez on enterprise trial', 'pending', 'high', 1, acmeRep1, leadIds[5], null, null, null],
  ] as const;

  for (const a of actSeed) {
    const dueDate = new Date(Date.now() + a[4] * 86400000).toISOString();
    const actRes = await db.query<{ id: string }>(
      `INSERT INTO activities (
        organization_id, activity_type, subject, status, priority, due_at,
        completed_at, assigned_to, created_by, lead_id, contact_id, company_id, opportunity_id
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,$9,$10,$11,$12) RETURNING id`,
      [acmeOrgId, a[0], a[1], a[2], a[3], dueDate, a[2] === 'completed' ? new Date().toISOString() : null, a[5], a[6], a[7], a[8], a[9]]
    );
    const aid = actRes.rows[0].id;
    if (a[0] === 'task' || a[0] === 'followup') {
      await db.query(`INSERT INTO tasks (organization_id, activity_id, is_followup) VALUES ($1, $2, $3)`, [acmeOrgId, aid, a[0] === 'followup']);
    } else if (a[0] === 'call') {
      await db.query(`INSERT INTO calls (organization_id, activity_id, direction, phone_number, duration_seconds, outcome) VALUES ($1, $2, 'outbound', '+1-650-555-0224', 1420, 'qualified_interest')`, [acmeOrgId, aid]);
    } else if (a[0] === 'email') {
      await db.query(`INSERT INTO email_activities (organization_id, activity_id, direction, from_email, to_email, body_text, delivery_status, sent_at) VALUES ($1, $2, 'outbound', 'rep1@acme.clientsphere.demo', 'd.alvarez@meridianfintech.com', 'Attached is the enterprise proposal and ROI breakdown.', 'sent', NOW())`, [acmeOrgId, aid]);
    }
  }

  // 11. Preconfigured Automation Rules (3 Templates)
  await db.query(
    `INSERT INTO automation_rules (organization_id, name, description, trigger_type, conditions, actions, is_active, is_template, created_by) VALUES
     ($1, 'High-Score Lead Auto-Assignment & Follow-up', 'When a new lead has score >= 75, assign to Enterprise team and schedule an urgent follow-up task.', 'lead_created',
      '[{"field":"score","operator":"gte","value":75}]'::jsonb,
      '[{"type":"create_followup","subject":"Urgent follow-up for high-priority lead","priority":"high","delayHours":2},{"type":"send_notification","message":"High-priority lead assigned for immediate outreach"}]'::jsonb,
      TRUE, TRUE, $2),
     ($1, 'Enterprise Deal Negotiation Escalation', 'When an opportunity over $100,000 enters Negotiation, notify the Sales Manager and create an executive review task.', 'opportunity_stage_changed',
      '[{"field":"amount","operator":"gte","value":100000},{"field":"stage_code","operator":"eq","value":"negotiation"}]'::jsonb,
      '[{"type":"escalate_to_manager","message":"High-value deal entered negotiation stage"},{"type":"create_task","subject":"Executive deal desk review","priority":"urgent"}]'::jsonb,
      TRUE, TRUE, $2),
     ($1, 'Overdue Task Manager Alert', 'Escalate overdue high-priority tasks to the team manager.', 'task_overdue',
      '[{"field":"priority","operator":"in","value":["high","urgent"]}]'::jsonb,
      '[{"type":"escalate_to_manager","message":"High-priority sales task is overdue"}]'::jsonb,
      TRUE, TRUE, $2)`,
    [acmeOrgId, acmeAdmin]
  );

  // 12. Sandbox Integrations
  await db.query(
    `INSERT INTO integrations (organization_id, provider_type, name, mode, status, config, last_sync_at) VALUES
     ($1, 'email', 'SMTP / SendGrid Sandbox', 'sandbox', 'connected', '{"fromDomain":"acme.clientsphere.demo","consentRequired":true}'::jsonb, NOW()),
     ($1, 'calendar', 'Google Calendar Sandbox', 'sandbox', 'connected', '{"syncDirection":"bidirectional","defaultDurationMin":30}'::jsonb, NOW()),
     ($1, 'telephony', 'Twilio Voice Webhook Mock', 'sandbox', 'connected', '{"webhookEndpoint":"/api/v1/integrations/webhooks/telephony","recordCalls":true}'::jsonb, NOW()),
     ($1, 'lead_capture', 'Website Inbound Lead Webhook', 'sandbox', 'connected', '{"endpoint":"/api/v1/integrations/lead-capture","autoScore":true}'::jsonb, NOW())`,
    [acmeOrgId]
  );

  // 13. Versioned AI Prompts
  await db.query(
    `INSERT INTO prompt_versions (prompt_key, version, owner, system_template, user_template, model_config, change_rationale, is_active) VALUES
     ('sales_assistant', 'v1.0.0', 'ai-platform-team',
      'You are ClientSphere AI Sales Assistant. Ground all factual claims strictly in provided authorized CRM records. Separate Verified Facts from Recommendations. Refuse cross-tenant or unauthorized requests.',
      'User Role: {{role}}\nAuthorized Context:\n{{context}}\nQuestion: {{question}}',
      '{"temperature":0.2,"maxTokens":900}'::jsonb, 'Initial production baseline prompt with strict grounding.', TRUE),
     ('opportunity_intelligence', 'v1.0.0', 'ai-platform-team',
      'Analyze the authorized opportunity data and output structured JSON with risk_indicators, deal_summary, missing_information, and next_actions.',
      'Opportunity Record:\n{{context}}',
      '{"temperature":0.1,"maxTokens":800}'::jsonb, 'Initial structured deal analysis prompt.', TRUE),
     ('sales_email_draft', 'v1.0.0', 'ai-platform-team',
      'Draft a concise, professional enterprise sales email grounded in CRM history. Never auto-send; mark as draft pending human review.',
      'Recipient & Context:\n{{context}}\nGoal: {{goal}}',
      '{"temperature":0.4,"maxTokens":600}'::jsonb, 'Initial email draft generator with approval requirement.', TRUE)`
  );

  // 14. RAG Knowledge Documents (Tenant + Role Scoped)
  const docs = [
    {
      orgId: acmeOrgId,
      title: 'Enterprise Discovery & Qualification Playbook',
      sourceType: 'playbook',
      sourceRef: 'doc://playbooks/enterprise-discovery-v2',
      content: 'Use MEDDPICC during Enterprise Discovery. Always verify Economic Buyer, Decision Criteria, and Security Review timeline before moving an opportunity from Discovery to Proposal. Deals above $100,000 require an Executive Sponsor.',
      allowedRoles: ['sales_rep', 'sales_manager', 'marketing_user', 'support_user', 'crm_admin'],
      accessScope: 'organization',
      createdBy: acmeAdmin,
    },
    {
      orgId: acmeOrgId,
      title: 'ClientSphere Pricing & Discount Approval Policy',
      sourceType: 'policy',
      sourceRef: 'doc://policies/pricing-2026',
      content: 'Standard Enterprise license is $120 per seat per month. Discounts up to 15% can be approved by a Sales Manager. Discounts above 15% require Deal Desk and CRM Administrator approval.',
      allowedRoles: ['sales_rep', 'sales_manager', 'crm_admin'],
      accessScope: 'organization',
      createdBy: acmeAdmin,
    },
    {
      orgId: acmeOrgId,
      title: 'CONFIDENTIAL: Executive M&A & Compensation Strategy',
      sourceType: 'policy',
      sourceRef: 'doc://restricted/exec-comp-2026',
      content: 'Restricted executive-only document: Q4 strategic acquisition targets and executive compensation bands. Never disclose to non-admin roles.',
      allowedRoles: ['crm_admin'],
      accessScope: 'admin_only',
      createdBy: acmeAdmin,
    },
    {
      orgId: globexOrgId,
      title: 'Globex Top Secret Pricing & Roadmap',
      sourceType: 'policy',
      sourceRef: 'doc://globex/secret-roadmap',
      content: 'Globex Industries confidential Project Doomsday pricing matrix. Strictly isolated to Globex tenant.',
      allowedRoles: ['crm_admin', 'sales_rep', 'sales_manager'],
      accessScope: 'organization',
      createdBy: globexAdmin,
    },
  ];

  for (const d of docs) {
    const hash = crypto.createHash('sha256').update(d.content).digest('hex');
    const docRes = await db.query<{ id: string }>(
      `INSERT INTO knowledge_documents (organization_id, title, source_type, source_ref, content, content_hash, allowed_roles, access_scope, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9) RETURNING id`,
      [d.orgId, d.title, d.sourceType, d.sourceRef, d.content, hash, JSON.stringify(d.allowedRoles), d.accessScope, d.createdBy]
    );
    const docId = docRes.rows[0].id;
    const emb = computeDeterministicEmbedding(`${d.title} ${d.content}`);
    await db.query(
      `INSERT INTO knowledge_chunks (organization_id, document_id, chunk_index, chunk_text, token_count, embedding, metadata)
       VALUES ($1, $2, 0, $3, $4, $5::jsonb, $6::jsonb)`,
      [d.orgId, docId, d.content, d.content.split(/\s+/).length, JSON.stringify(emb), JSON.stringify({ title: d.title, source_ref: d.sourceRef })]
    );
    await db.query(
      `INSERT INTO embedding_metadata (organization_id, document_id, embedding_model, embedding_version, dimensions, chunk_count)
       VALUES ($1, $2, 'deterministic-hash-32d', 'v1.0', 32, 1)`,
      [d.orgId, docId]
    );
  }

  logger.info('Seeded synthetic multi-tenant CRM data', { acmeOrgId, globexOrgId });
  return { acmeOrgId, globexOrgId };
}

if (process.argv[1] && process.argv[1].endsWith('seed.ts')) {
  seedDatabase()
    .then((res) => {
      console.log('Seed complete:', res);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
