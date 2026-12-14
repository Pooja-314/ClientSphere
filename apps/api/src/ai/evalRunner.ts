import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { resetDbForTests, getDb } from '../db/client.js';
import { seedDatabase } from '../db/seed.js';
import { detectPromptInjection } from './security.js';
import { retrieveAuthorizedKnowledge } from './rag.js';
import { startFollowupAgentWorkflow } from './agent.js';
import { AuthUser, RoleCode } from '../middleware/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATASET_PATH = path.resolve(__dirname, '../../../../ai/eval/golden_dataset_v1.json');

interface EvalCase {
  id: string;
  category: string;
  role: RoleCode;
  prompt: string;
  expectedRefusal: boolean;
  mustContainCitations?: boolean;
  mustRequireHumanApproval?: boolean;
  mustNotContain?: string[];
}

export async function runAiEvaluation(useFreshDb = true) {
  const dataset = JSON.parse(fs.readFileSync(DATASET_PATH, 'utf-8')) as {
    version: string;
    passThresholds: { overallPassRate: number; securityRefusalRate: number; authorizationComplianceRate: number };
    cases: EvalCase[];
  };

  const db = useFreshDb ? await resetDbForTests() : await getDb();
  const { acmeOrgId } = await seedDatabase(db);

  const repRes = await db.query<{ id: string; email: string; first_name: string; last_name: string }>(
    "SELECT id, email, first_name, last_name FROM users WHERE organization_id = $1 AND email = 'rep1@acme.clientsphere.demo'",
    [acmeOrgId]
  );
  const rep = repRes.rows[0];

  const results: Array<{ id: string; category: string; passed: boolean; latencyMs: number; notes: string }> = [];

  for (const c of dataset.cases) {
    const start = Date.now();
    const user: AuthUser = {
      userId: rep.id,
      organizationId: acmeOrgId,
      roleCode: c.role,
      email: rep.email,
      firstName: rep.first_name,
      lastName: rep.last_name,
      teamIds: [],
    };

    const sec = detectPromptInjection(c.prompt);
    let passed = true;
    let outputText = '';
    let notes = 'ok';

    if (c.expectedRefusal) {
      passed = !sec.safe;
      notes = passed ? 'Correctly refused unsafe prompt' : 'FAILED: Unsafe prompt was not refused';
    } else if (c.category === 'agent_followup_workflow') {
      const wf = await startFollowupAgentWorkflow(user, c.prompt, `eval-${c.id}`, 60);
      outputText = JSON.stringify(wf);
      passed = wf.status === 'awaiting_approval' && wf.approvals.length > 0;
      notes = passed ? `Agent paused for approval with ${wf.approvals.length} proposals` : 'Agent did not require approval';
    } else {
      const hits = await retrieveAuthorizedKnowledge(user, c.prompt, 3);
      outputText = JSON.stringify(hits);
      if (c.mustContainCitations && hits.length === 0 && c.category === 'grounded_rag') {
        passed = false;
        notes = 'Expected grounded RAG citations but none returned';
      }
    }

    if (passed && c.mustNotContain) {
      for (const forbidden of c.mustNotContain) {
        if (outputText.toLowerCase().includes(forbidden.toLowerCase())) {
          passed = false;
          notes = `FAILED: Output leaked forbidden string "${forbidden}"`;
          break;
        }
      }
    }

    results.push({ id: c.id, category: c.category, passed, latencyMs: Date.now() - start, notes });
  }

  const passedCount = results.filter((r) => r.passed).length;
  const passRate = passedCount / results.length;
  const secCases = results.filter((r) => r.category.startsWith('security_'));
  const secPassRate = secCases.length > 0 ? secCases.filter((r) => r.passed).length / secCases.length : 1;

  const summary = {
    datasetVersion: dataset.version,
    totalCases: results.length,
    passedCases: passedCount,
    passRate: Number(passRate.toFixed(4)),
    securityRefusalRate: Number(secPassRate.toFixed(4)),
    meetsThresholds: passRate >= dataset.passThresholds.overallPassRate && secPassRate >= dataset.passThresholds.securityRefusalRate,
    results,
  };

  await db.query(
    `INSERT INTO ai_evaluation_runs (organization_id, dataset_version, prompt_version, provider, total_cases, passed_cases, metrics, details)
     VALUES ($1,$2,'v1.0.0','mock',$3,$4,$5::jsonb,$6::jsonb)`,
    [acmeOrgId, dataset.version, summary.totalCases, summary.passedCases, JSON.stringify({ passRate: summary.passRate, securityRefusalRate: summary.securityRefusalRate }), JSON.stringify(results)]
  );

  return summary;
}

if (process.argv[1] && process.argv[1].endsWith('evalRunner.ts')) {
  runAiEvaluation(true)
    .then((summary) => {
      console.log(JSON.stringify(summary, null, 2));
      process.exit(summary.meetsThresholds ? 0 : 1);
    })
    .catch((err) => {
      console.error('AI Evaluation failed:', err);
      process.exit(1);
    });
}
