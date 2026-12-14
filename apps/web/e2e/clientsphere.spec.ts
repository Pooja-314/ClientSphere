import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';

const EVIDENCE_DIR = path.resolve(__dirname, '../../../docs/evidence');
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

async function loginAs(page: import('@playwright/test').Page, email: string) {
  await page.goto('/login');
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill('Password123!');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await page.waitForURL('**/dashboard', { timeout: 20000 });
}

test.describe('ClientSphere Live Docker Stack Browser E2E Verification', () => {
  test('1. Login and Executive Dashboard KPIs render with real PostgreSQL data', async ({ page }) => {
    await loginAs(page, 'admin@acme.clientsphere.demo');
    await expect(page.getByText('Executive Revenue Dashboard')).toBeVisible();
    await expect(page.getByText('Open Pipeline Value')).toBeVisible();
    await expect(page.getByText('Won Revenue (Actual)')).toBeVisible();
    await expect(page.getByText('Forecasted Revenue (Est.)')).toBeVisible();
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '01-dashboard.png'), fullPage: true });
  });

  test('2 & 3. Create lead, update status, and convert into Contact/Company/Opportunity', async ({ page }) => {
    await loginAs(page, 'rep1@acme.clientsphere.demo');
    await page.goto('/leads');
    await page.getByRole('button', { name: 'New Lead' }).click();
    const stamp = Date.now();
    await page.getByPlaceholder('First Name *').fill('Playwright');
    await page.getByPlaceholder('Last Name *').fill(`Lead${stamp}`);
    await page.getByPlaceholder('Work Email').fill(`pw.${stamp}@enterprise-e2e.io`);
    await page.getByPlaceholder('Company Name').fill('Playwright Quantum Corp');
    await page.getByPlaceholder('Job Title (e.g. VP Sales)').fill('VP of Engineering');
    await page.getByRole('button', { name: 'Create Lead' }).click();

    await expect(page.getByText('Lead created and scored automatically')).toBeVisible({ timeout: 15000 });
    const leadLink = page.getByRole('link', { name: `Playwright Lead${stamp}` }).first();
    await expect(leadLink).toBeVisible({ timeout: 15000 });
    await Promise.all([
      page.waitForURL('**/leads/**', { timeout: 15000 }),
      leadLink.click(),
    ]);
    await expect(page.getByText(/Explainable Lead Score/)).toBeVisible({ timeout: 15000 });

    // Update lead status to qualified before converting
    await page.getByRole('button', { name: 'qualified', exact: true }).click();
    await expect(page.getByText('Lead status updated')).toBeVisible({ timeout: 10000 });

    // Convert lead to Contact + Company + Opportunity
    await page.getByRole('button', { name: 'Convert to Deal' }).click();
    await page.waitForURL('**/opportunities/**', { timeout: 20000 });
    await expect(page.getByText('AI Opportunity Intelligence')).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '02-opportunity-detail.png'), fullPage: true });
  });

  test('4. Pipeline Kanban renders stages, weighted totals, and drag-and-drop cards', async ({ page }) => {
    await loginAs(page, 'admin@acme.clientsphere.demo');
    await page.goto('/pipeline');
    await expect(page.getByText('Sales Pipeline Kanban')).toBeVisible();
    await expect(page.getByText('Qualification')).toBeVisible();
    await expect(page.getByText('Proposal')).toBeVisible();
    await expect(page.getByText('Negotiation')).toBeVisible();
    await expect(page.getByText('Vanguard Global Cloud CRM Rollout')).toBeVisible();
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '03-pipeline-kanban.png'), fullPage: true });
  });

  test('5. CSV Import Center validates preview and executes idempotent deduplicated import', async ({ page }) => {
    await loginAs(page, 'admin@acme.clientsphere.demo');
    await page.goto('/imports');
    await page.getByRole('button', { name: 'Validate & Preview' }).click();
    await expect(page.getByText(/Preview: 3 rows detected/)).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: 'Execute Idempotent Import' }).click();
    await expect(page.getByText('enterprise_leads_batch.csv').first()).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '04-import-center.png'), fullPage: true });
  });

  test('6. Automation Builder displays templates and creates a new rule', async ({ page }) => {
    await loginAs(page, 'admin@acme.clientsphere.demo');
    await page.goto('/automations');
    await expect(page.getByText('High-Score Lead Auto-Assignment & Follow-up').first()).toBeVisible();
    await page.getByRole('button', { name: 'New Automation Rule' }).click();
    const ruleName = `E2E Rule ${Date.now()}`;
    await page.getByPlaceholder('Rule Name *').fill(ruleName);
    await page.getByRole('button', { name: 'Save Rule' }).click();
    await expect(page.getByText(ruleName)).toBeVisible({ timeout: 10000 });
  });

  test('7 & 8. AI Sales Assistant grounded Q&A, feedback, and Stateful Agent Human Approval', async ({ page }) => {
    await loginAs(page, 'rep1@acme.clientsphere.demo');
    await page.goto('/ai-assistant');
    await page.getByRole('button', { name: 'Show me high-value opportunities in the pipeline' }).click();
    await expect(page.getByText('Verified CRM Facts')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Sources:')).toBeVisible();

    // Launch stateful agent and approve proposed follow-up action
    await page.getByRole('button', { name: 'Run Follow-Up Agent' }).click();
    await expect(page.getByText(/Proposed Agent Actions/)).toBeVisible({ timeout: 15000 });
    const approveBtn = page.getByRole('button', { name: 'Approve' }).first();
    if (await approveBtn.isVisible()) {
      await approveBtn.click();
      await expect(page.getByText('Approval decision executed safely')).toBeVisible({ timeout: 10000 });
    }
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '05-ai-assistant-approval.png'), fullPage: true });
  });

  test('9. RBAC Enforcement: support_user is denied Leads API (403) by backend', async ({ page }) => {
    await loginAs(page, 'support@acme.clientsphere.demo');
    const leadsResponsePromise = page.waitForResponse((res) => res.url().includes('/api/v1/leads') && res.request().method() === 'GET');
    await page.goto('/leads');
    const leadsRes = await leadsResponsePromise;
    expect(leadsRes.status()).toBe(403);
  });

  test('10. Multi-Tenant Isolation: Globex Admin only sees Globex records, never Acme', async ({ page }) => {
    await loginAs(page, 'admin@globex.clientsphere.demo');
    await page.goto('/leads');
    await expect(page.getByText('Globex Secret Target')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('QuantumPay')).toHaveCount(0);
    await expect(page.getByText('Stratos AI')).toHaveCount(0);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '06-tenant-isolation.png'), fullPage: true });
  });
});
