import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || process.env.API_PORT || 4000),
  host: process.env.API_HOST || '0.0.0.0',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:3000',
  databaseUrl: process.env.DATABASE_URL || 'pglite',
  requirePostgres: process.env.REQUIRE_POSTGRES === 'true',
  pgPoolMax: Number(process.env.PG_POOL_MAX || 8),
  pgConnectTimeoutMs: Number(process.env.PG_CONNECT_TIMEOUT_MS || 15000),
  redisUrl: process.env.REDIS_URL || 'memory',
  requireRedis: process.env.REQUIRE_REDIS === 'true',
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET || 'clientsphere-dev-access-secret-change-in-prod-32chars',
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || 'clientsphere-dev-refresh-secret-change-in-prod-32chars',
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS || 8),
  intelligenceServiceUrl: process.env.INTELLIGENCE_SERVICE_URL || 'http://localhost:8000',
  intelligenceApiKey: process.env.INTELLIGENCE_API_KEY || 'clientsphere-internal-key',
  intelligenceTimeoutMs: Number(process.env.INTELLIGENCE_TIMEOUT_MS || 8000),
  aiEnabled: (process.env.AI_ENABLED ?? 'true') !== 'false',
  aiProvider: (process.env.AI_PROVIDER || 'mock') as 'mock' | 'openai_compatible',
  aiApiBaseUrl: process.env.AI_API_BASE_URL || 'https://api.openai.com/v1',
  aiApiKey: process.env.AI_API_KEY || '',
  aiModel: process.env.AI_MODEL || 'gpt-4o-mini',
  aiEmbeddingModel: process.env.AI_EMBEDDING_MODEL || 'text-embedding-3-small',
  aiMaxTokens: Number(process.env.AI_MAX_TOKENS || 1200),
  aiTimeoutMs: Number(process.env.AI_TIMEOUT_MS || 15000),
  aiCostBudgetDailyUsd: Number(process.env.AI_COST_BUDGET_DAILY_USD || 25),
  aiPromptVersion: process.env.AI_PROMPT_VERSION || 'v1.0.0',
  webhookSigningSecret: process.env.WEBHOOK_SIGNING_SECRET || 'clientsphere-webhook-dev-secret',
  leadCaptureToken: process.env.LEAD_CAPTURE_TOKEN || 'clientsphere-lead-capture-dev-token',
  logLevel: process.env.LOG_LEVEL || 'info',
};

export const featureFlags = {
  aiAssistant: env.aiEnabled,
  aiAgentWorkflows: env.aiEnabled,
  aiRagSearch: env.aiEnabled,
  automationEngine: true,
  externalIntegrationsSandbox: true,
};
