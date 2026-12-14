export const openApiSpec = {
  openapi: '3.1.0',
  info: {
    title: 'ClientSphere Enterprise CRM & AI Platform API',
    version: '1.0.0',
    description:
      'Multi-tenant Enterprise CRM, Sales Pipeline, Workflow Automation, External Integrations, and AI/Agentic REST API.',
  },
  servers: [{ url: 'http://localhost:4000/api/v1', description: 'Local Development API' }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/health': { get: { summary: 'Liveness probe', security: [], responses: { '200': { description: 'Healthy' } } } },
    '/ready': { get: { summary: 'Readiness probe (DB connectivity)', security: [], responses: { '200': { description: 'Ready' } } } },
    '/auth/login': { post: { summary: 'Authenticate user and issue JWT + refresh token', security: [], responses: { '200': { description: 'Tokens and user profile' } } } },
    '/auth/register': { post: { summary: 'Onboard a new organization and CRM Administrator', security: [], responses: { '201': { description: 'Created' } } } },
    '/auth/refresh': { post: { summary: 'Rotate refresh token (with reuse detection)', security: [], responses: { '200': { description: 'New token pair' } } } },
    '/auth/logout': { post: { summary: 'Revoke active session refresh tokens', responses: { '200': { description: 'Logged out' } } } },
    '/leads': {
      get: { summary: 'List authorized leads (paginated & filtered)', responses: { '200': { description: 'Leads list' } } },
      post: { summary: 'Create lead with explainable scoring & automation trigger', responses: { '201': { description: 'Lead created' } } },
    },
    '/leads/{id}/convert': { post: { summary: 'Transactionally convert lead into Contact, Company, and Opportunity', responses: { '201': { description: 'Converted' } } } },
    '/contacts': {
      get: { summary: 'List contacts with many-to-many company associations', responses: { '200': { description: 'Contacts list' } } },
      post: { summary: 'Create contact and associate companies', responses: { '201': { description: 'Contact created' } } },
    },
    '/contacts/{id}/companies': { post: { summary: 'Associate a contact with an additional company', responses: { '201': { description: 'Linked' } } } },
    '/companies': {
      get: { summary: 'List companies with pipeline metrics', responses: { '200': { description: 'Companies list' } } },
      post: { summary: 'Create company profile', responses: { '201': { description: 'Company created' } } },
    },
    '/opportunities/kanban': { get: { summary: 'Fetch pipeline Kanban board with weighted values', responses: { '200': { description: 'Kanban board' } } } },
    '/opportunities/{id}/stage': { patch: { summary: 'Controlled stage transition with stage history & automation', responses: { '200': { description: 'Updated' } } } },
    '/opportunities/{id}/team': { post: { summary: 'Add collaborating sales representative to opportunity team', responses: { '201': { description: 'Added' } } } },
    '/activities': {
      get: { summary: 'List tasks, calls, emails, meetings, and follow-ups', responses: { '200': { description: 'Activities' } } },
      post: { summary: 'Create activity', responses: { '201': { description: 'Created' } } },
    },
    '/imports/execute': { post: { summary: 'Execute idempotent CSV lead import with deduplication', responses: { '201': { description: 'Import job completed' } } } },
    '/imports/duplicates/{id}/resolve': { post: { summary: 'Merge or dismiss duplicate candidate', responses: { '200': { description: 'Resolved' } } } },
    '/automations/rules': {
      get: { summary: 'List workflow automation rules & templates', responses: { '200': { description: 'Rules' } } },
      post: { summary: 'Create workflow automation rule', responses: { '201': { description: 'Created' } } },
    },
    '/analytics/dashboard': { get: { summary: 'Real database-backed CRM KPIs and chart datasets', responses: { '200': { description: 'Dashboard data' } } } },
    '/analytics/forecast': { get: { summary: 'Baseline sales forecast separating actual vs predicted revenue', responses: { '200': { description: 'Forecast' } } } },
    '/ai/assistant': { post: { summary: 'Grounded AI Sales Assistant & Natural Language CRM Search', responses: { '200': { description: 'Grounded response with citations' } } } },
    '/ai/knowledge/search': { post: { summary: 'Tenant- and role-scoped RAG vector similarity search', responses: { '200': { description: 'Authorized chunks' } } } },
    '/ai/agents/followup-plan': { post: { summary: 'Launch stateful agentic workflow with checkpoints & human approval', responses: { '201': { description: 'Execution started/paused for approval' } } } },
    '/ai/agents/approvals/{id}/decide': { post: { summary: 'Approve or reject proposed AI agent write action', responses: { '200': { description: 'Decision recorded' } } } },
    '/integrations/webhooks/{source}': { post: { summary: 'HMAC-verified idempotent external webhook receiver', security: [], responses: { '201': { description: 'Processed' } } } },
  },
};
