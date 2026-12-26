import path from 'node:path';
import express from 'express';
import cors from 'cors';
import compression from 'compression';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import pinoHttpModule from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { corsAllowedOrigins, env } from './config/env.js';
import { logger } from './config/logger.js';
import { openApiSpec } from './config/openapi.js';
import {
  errorHandler,
  generalRateLimiter,
  noSqlSanitizeMiddleware,
  notFoundHandler,
  originValidationMiddleware,
  requestIdMiddleware,
} from './middleware/index.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { usersRouter } from './modules/users/users.routes.js';
import { settingsRouter } from './modules/settings/settings.routes.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { categoriesRouter } from './modules/categories/categories.routes.js';
import { servicesRouter } from './modules/services/services.routes.js';
import { customersRouter } from './modules/customers/customers.routes.js';
import { receiptsRouter } from './modules/receipts/receipts.routes.js';
import { paymentsRouter } from './modules/payments/payments.routes.js';
import { duesRouter } from './modules/dues/dues.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { reportsRouter } from './modules/reports/reports.routes.js';
import { postersRouter } from './modules/posters/posters.routes.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(requestIdMiddleware);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: ["'self'", ...corsAllowedOrigins],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/+$/, '');
        if (corsAllowedOrigins.includes(normalized)) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS policy'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-CSRF-Token',
        'X-Requested-With',
        'Idempotency-Key',
        'X-Request-Id',
      ],
      exposedHeaders: ['X-Request-Id', 'Content-Disposition'],
    }),
  );

  app.use(cookieParser());
  app.use(compression());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.use(noSqlSanitizeMiddleware);
  app.use(originValidationMiddleware);
  app.use(generalRateLimiter);

  if (env.NODE_ENV !== 'test') {
    const pinoHttp = (pinoHttpModule as unknown as { default?: typeof pinoHttpModule }).default ?? pinoHttpModule;
    app.use(
      (pinoHttp as unknown as (opts: unknown) => express.RequestHandler)({
        logger,
        genReqId: (req: express.Request) => req.requestId,
      }),
    );
  }

  // Notice: New uploaded branding logos are stored as base64 data URIs in MongoDB.
  // Keeping `/uploads` mounted only serves any legacy local files in development.
  const uploadsPath = path.resolve(process.cwd(), env.UPLOAD_DIR);
  app.use(
    '/uploads',
    express.static(uploadsPath, {
      dotfiles: 'ignore',
      index: false,
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'public, max-age=86400');
      },
    }),
  );

  // Health check
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'shree-ram-hallmark-api', timestamp: new Date().toISOString() });
  });

  // OpenAPI / Swagger docs — restricted to non-production environments only
  if (env.NODE_ENV !== 'production') {
    app.get('/api/docs.json', (_req, res) => res.json(openApiSpec));
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));
  }

  // Versioned REST API v1
  const v1 = express.Router();
  v1.use('/auth', authRouter);
  v1.use('/users', usersRouter);
  v1.use('/settings', settingsRouter);
  v1.use('/audit-logs', auditRouter);
  v1.use('/categories', categoriesRouter);
  v1.use('/services', servicesRouter);
  v1.use('/customers', customersRouter);
  v1.use('/receipts', receiptsRouter);
  v1.use('/payments', paymentsRouter);
  v1.use('/dues', duesRouter);
  v1.use('/dashboard', dashboardRouter);
  v1.use('/reports', reportsRouter);
  v1.use('/posters', postersRouter);

  app.use(env.API_PREFIX, v1);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
