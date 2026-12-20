const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const { rateLimit } = require('express-rate-limit');
const env = require('./config/env');
const { authenticate } = require('./middleware/auth');
const { notFound, errorHandler } = require('./middleware/error');
const { authRouter, usersRouter } = require('./modules/auth/auth.routes');
const { receiptRouter, receiptPublicRouter } = require('./modules/receipts/receipt.routes');

function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: env.corsOrigins, credentials: true }));
  app.use(express.json({ limit: '200kb' }));
  app.use(cookieParser());
  app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: env.nodeEnv === 'test' ? 100000 : 600, standardHeaders: true, legacyHeaders: false }));

  app.get('/api/v1/health', (_req, res) => res.json({ success: true, data: { status: 'ok', time: new Date() }, error: null }));

  // API docs (Swagger UI). The spec is built once from the route list and the Zod validators.
  const swaggerUi = require('swagger-ui-express');
  const spec = require('./docs/openapi').buildSpec();
  app.get('/api/docs.json', (_req, res) => res.json(spec));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(spec, { customSiteTitle: 'StockSense API' }));

  // Public
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/receipts', receiptPublicRouter); // GET /receipts/verify/:number
  // How long each kind of record is kept, for the Privacy policy page (public: it is the same for everyone).
  app.get('/api/v1/legal/retention', (_req, res) => {
    const env = require('./config/env');
    res.set('Cache-Control', 'public, max-age=3600');
    res.json({ success: true, data: { ...env.retention, sessionDays: env.refreshTokenTtlDays }, error: null });
  });

  // Everything below needs a valid access token; each route then checks one permission string.
  const api = express.Router();
  api.use(authenticate);
  api.use('/', usersRouter); // /users, /roles
  api.use('/', require('./modules/catalog/catalog.routes')); // /products, /variants, /categories
  api.use('/', require('./modules/inventory/inventory.routes')); // /locations, /stock/*
  api.use('/retailers', require('./modules/parties/retailer.routes'));
  api.use('/suppliers', require('./modules/parties/supplier.routes'));
  api.use('/', require('./modules/sales/sale.routes')); // /sales, /payments
  api.use('/dispatches', require('./modules/dispatch/dispatch.routes'));
  api.use('/receipts', receiptRouter);
  api.use('/notifications', require('./modules/notifications/notification.routes'));
  api.use('/dashboard', require('./modules/dashboard/dashboard.routes'));
  api.use('/audit', require('./modules/audit/audit.routes'));
  api.use('/account', require('./modules/account/account.routes'));
  api.use('/chat', require('./modules/chat/chat.routes'));
  api.use('/insights', require('./modules/insights/insights.routes')); // AI forecasts and reorder suggestions
  app.use('/api/v1', api);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
