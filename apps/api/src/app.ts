import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { checkRedisHealth } from './config/redis.js';
import { correlationMiddleware } from './middleware/correlation.js';
import { errorHandler } from './utils/errors.js';
import { getDb } from './db/client.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { leadsRouter } from './modules/leads/leads.routes.js';
import { contactsRouter } from './modules/contacts/contacts.routes.js';
import { companiesRouter } from './modules/companies/companies.routes.js';
import { opportunitiesRouter } from './modules/opportunities/opportunities.routes.js';
import { activitiesRouter } from './modules/activities/activities.routes.js';
import { importsRouter } from './modules/imports/imports.routes.js';
import { automationsRouter } from './modules/automations/automations.routes.js';
import { analyticsRouter } from './modules/analytics/analytics.routes.js';
import { integrationsRouter } from './modules/integrations/integrations.routes.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { aiRouter } from './modules/ai/ai.routes.js';
import { openApiSpec } from './openapi/spec.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = env.corsOrigin
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/$/, '');
        if (allowedOrigins.includes(normalized)) return callback(null, true);
        return callback(null, false);
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '5mb' }));
  app.use(correlationMiddleware);

  if (env.nodeEnv !== 'test') {
    app.use(
      rateLimit({
        windowMs: 60 * 1000,
        max: 300,
        standardHeaders: true,
        legacyHeaders: false,
      })
    );
  }

  // Health & Readiness endpoints
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'clientsphere-api', timestamp: new Date().toISOString() });
  });

  app.get('/ready', async (_req, res) => {
    try {
      const db = await getDb();
      await db.query('SELECT 1');
      const redis = await checkRedisHealth();
      if (env.requireRedis && redis !== 'connected') {
        return res.status(503).json({ status: 'not_ready', database: db.mode, redis });
      }
      res.json({ status: 'ready', database: db.mode, redis });
    } catch {
      res.status(503).json({ status: 'not_ready' });
    }
  });

  // Swagger / OpenAPI Documentation
  app.get('/api/docs.json', (_req, res) => res.json(openApiSpec));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  // Versioned API v1
  const v1 = express.Router();
  v1.use('/auth', authRouter);
  v1.use('/leads', leadsRouter);
  v1.use('/contacts', contactsRouter);
  v1.use('/companies', companiesRouter);
  v1.use('/opportunities', opportunitiesRouter);
  v1.use('/activities', activitiesRouter);
  v1.use('/imports', importsRouter);
  v1.use('/automations', automationsRouter);
  v1.use('/analytics', analyticsRouter);
  v1.use('/integrations', integrationsRouter);
  v1.use('/admin', adminRouter);
  v1.use('/ai', aiRouter);

  app.use('/api/v1', v1);

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Endpoint not found.' } });
  });

  app.use(errorHandler);
  return app;
}
