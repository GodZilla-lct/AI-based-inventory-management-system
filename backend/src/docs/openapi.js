// OpenAPI 3.1 description of the StockSense API, served at /api/docs (Swagger UI) and /api/docs.json.
// Request bodies are generated from the same Zod schemas the routes validate with, so they cannot drift.
const { z } = require('zod');
const authV = require('../modules/auth/auth.validation');
const catalogV = require('../modules/catalog/catalog.validation');
const inventoryV = require('../modules/inventory/inventory.validation');
const saleV = require('../modules/sales/sale.validation');

const toSchema = (schema) => {
  const { $schema, ...rest } = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });
  return rest;
};

// [method, path, tag, summary, permission, bodySchema?, extra?]
function routes() {
  const retailer = require('../modules/parties/retailer.routes').schemas.retailer;
  const supplier = require('../modules/parties/supplier.routes').schemas.supplier;
  const dispatch = require('../modules/dispatch/dispatch.routes').schemas;
  const chat = require('../modules/chat/chat.routes').schemas;
  return [
    ['get', '/health', 'System', 'Health check', null, null, { public: true }],

    ['post', '/auth/login', 'Auth', 'Sign in. Web gets the refresh token as an httpOnly cookie, mobile in the body. Locks after repeated failures.', null, authV.login, { public: true }],
    ['post', '/auth/refresh', 'Auth', 'Swap a refresh token for a new access token (rotating refresh tokens)', null, z.object({ refreshToken: z.string().optional() }), { public: true }],
    ['post', '/auth/logout', 'Auth', 'End this session', null, null, { public: true }],
    ['get', '/auth/me', 'Auth', 'The signed-in user with role and permissions'],
    ['get', '/users', 'Users and roles', 'List users', 'users:read'],
    ['post', '/users', 'Users and roles', 'Create a user', 'users:manage', authV.createUser],
    ['patch', '/users/{id}', 'Users and roles', 'Update a user. A new password or deactivation signs the user out everywhere.', 'users:manage', authV.updateUser],
    ['patch', '/users/{id}/deactivate', 'Users and roles', 'Deactivate a user', 'users:manage'],
    ['get', '/roles', 'Users and roles', 'List roles and their permissions', 'users:read'],
    ['patch', '/roles/{key}', 'Users and roles', 'Edit a role\'s name or permissions', 'users:manage', authV.updateRole],

    ['get', '/categories', 'Catalogue', 'List categories', 'product:read'],
    ['get', '/products', 'Catalogue', 'List products (filters: q, gender, status, season, categoryId, page, limit)', 'product:read'],
    ['get', '/products/{id}', 'Catalogue', 'One product with variants and stock per location', 'product:read'],
    ['post', '/products', 'Catalogue', 'Create a product with explicit variants or a size × colour grid', 'product:write', catalogV.createProduct],
    ['patch', '/products/{id}', 'Catalogue', 'Update a product', 'product:write', catalogV.updateProduct],
    ['post', '/products/{id}/variants', 'Catalogue', 'Add a variant', 'product:write', catalogV.variant],
    ['patch', '/variants/{id}', 'Catalogue', 'Update a variant. Fields left out keep their values.', 'product:write', catalogV.updateVariant],
    ['get', '/variants/search', 'Catalogue', 'Variant search for sale screens (q, locationId)', 'product:read'],

    ['get', '/locations', 'Stock', 'List warehouses and shops', 'location:read'],
    ['post', '/locations', 'Stock', 'Create a location', 'location:write', inventoryV.location],
    ['patch', '/locations/{id}', 'Stock', 'Update a location', 'location:write', inventoryV.location.partial()],
    ['get', '/stock', 'Stock', 'Stock levels, limited to the user\'s locations', 'stock:read'],
    ['get', '/stock/variant/{variantId}', 'Stock', 'Stock of one variant at every location', 'stock:read'],
    ['get', '/stock/movements', 'Stock', 'The append-only stock ledger', 'stock:read'],
    ['post', '/stock/adjustments', 'Stock', 'Adjust stock with a reason', 'stock:adjust', inventoryV.adjust],
    ['post', '/stock/receive', 'Stock', 'Receive goods from a supplier', 'stock:receive', inventoryV.receive],
    ['get', '/stock/transfers', 'Stock', 'List transfers', 'stock:read'],
    ['post', '/stock/transfers', 'Stock', 'Request a transfer between locations', 'transfer:request', inventoryV.transfer],
    ['post', '/stock/transfers/{id}/approve', 'Stock', 'Approve a transfer (moves the stock)', 'transfer:approve'],
    ['post', '/stock/transfers/{id}/reject', 'Stock', 'Reject a transfer', 'transfer:approve'],

    ['get', '/retailers', 'Parties', 'List retailers', 'retailer:read'],
    ['get', '/retailers/{id}', 'Parties', 'One retailer with balance and orders', 'retailer:read'],
    ['post', '/retailers', 'Parties', 'Create a retailer', 'retailer:write', retailer],
    ['patch', '/retailers/{id}', 'Parties', 'Update a retailer', 'retailer:write', retailer.partial()],
    ['get', '/suppliers', 'Parties', 'List suppliers', 'supplier:read'],
    ['get', '/suppliers/{id}', 'Parties', 'One supplier', 'supplier:read'],
    ['post', '/suppliers', 'Parties', 'Create a supplier', 'supplier:write', supplier],
    ['patch', '/suppliers/{id}', 'Parties', 'Update a supplier', 'supplier:write', supplier.partial()],

    ['get', '/sales', 'Sales', 'List sales, limited to the user\'s shops', 'sale:read'],
    ['get', '/sales/{id}', 'Sales', 'One sale with payments, receipts and returns', 'sale:read'],
    ['post', '/sales', 'Sales', 'Shop sale: stock is taken and the payment recorded in one transaction', 'sale:create', saleV.shopSale],
    ['post', '/sales/retailer-orders', 'Sales', 'Wholesale order for a retailer, checked against the credit limit', 'order:create', saleV.retailerOrder],
    ['post', '/sales/{id}/cancel', 'Sales', 'Cancel: restock, refund completed payments, void pending ones', 'sale:cancel', saleV.cancel],
    ['patch', '/sales/{id}/dispatch', 'Sales', 'Move a retailer order through packed, dispatched and delivered', 'dispatch:manage', saleV.dispatch],
    ['post', '/sales/{id}/returns', 'Sales', 'Return items: restock, reduce the balance or refund, issue a credit note', 'sale:return', saleV.saleReturn],
    ['get', '/returns', 'Sales', 'List returns', 'sale:read'],

    ['post', '/sales/{id}/payments', 'Payments', 'Record a payment (idempotent by idempotencyKey)', 'payment:record', saleV.payment],
    ['get', '/payments', 'Payments', 'List payments', 'payment:read'],
    ['post', '/payments/{id}/confirm', 'Payments', 'Confirm or fail a pending payment', 'payment:confirm', saleV.confirm],
    ['post', '/payments/{id}/refund', 'Payments', 'Refund a completed payment. 409 REFUND_EXCEEDS_PAID if a return already paid part of it back.', 'payment:refund', saleV.refund],

    ['get', '/receipts', 'Receipts', 'List receipts and credit notes', 'receipt:read'],
    ['get', '/receipts/{id}', 'Receipts', 'One receipt', 'receipt:read'],
    ['get', '/receipts/verify/{number}', 'Receipts', 'Public check of a receipt\'s HMAC stamp (the QR code links here)', null, null, { public: true }],
    ['get', '/legal/retention', 'Legal', 'How many days audit rows, sign-in rows, AI chat history and sign-in sessions are kept', null, null, { public: true }],

    ['get', '/dispatches', 'Dispatch', 'Dispatch board', 'dispatch:read'],
    ['get', '/dispatches/lanes', 'Dispatch', 'Routes for the live map', 'dispatch:read'],
    ['get', '/dispatches/{id}', 'Dispatch', 'One dispatch with its history', 'dispatch:read'],
    ['patch', '/dispatches/{id}', 'Dispatch', 'Assign a driver and vehicle', 'dispatch:manage', dispatch.assign],
    ['post', '/dispatches/{id}/status', 'Dispatch', 'Move a dispatch to its next status', 'dispatch:manage', dispatch.status],

    ['get', '/notifications', 'Notifications', 'The user\'s alerts (unread=true for unread only)', null],
    ['patch', '/notifications/read-all', 'Notifications', 'Mark all read', null],
    ['patch', '/notifications/{id}/read', 'Notifications', 'Mark one read', null],
    ['post', '/notifications/devices', 'Notifications', 'Register a mobile push token', null],

    ['get', '/dashboard/summary', 'Reports', 'Dashboard figures (Pakistan time)', 'dashboard:read'],
    ['get', '/dashboard/sales-series', 'Reports', 'Daily sales by channel (days, locationId)', 'dashboard:read'],
    ['get', '/dashboard/trends', 'Reports', 'Trending products, last 30 days vs the 30 before', 'dashboard:read'],
    ['get', '/dashboard/reports/sales', 'Reports', 'Sales and gross profit by product, net of returns (from, to as YYYY-MM-DD)', 'dashboard:read'],
    ['get', '/insights/forecast', 'AI', 'Demand forecast from the ai-service (random forest)', 'dashboard:read'],
    ['get', '/insights/reorder', 'AI', 'AI reorder suggestions', 'stock:read'],
    ['post', '/chat', 'AI', 'Ask the assistant. Answers use only read-only template queries.', 'chat:use', chat.ask],
    ['get', '/chat/sessions', 'AI', 'The user\'s chat sessions', 'chat:use'],
    ['get', '/chat/sessions/{id}/messages', 'AI', 'Messages in a session', 'chat:use'],
    ['patch', '/chat/messages/{id}/feedback', 'AI', 'Thumbs up or down on an answer', 'chat:use', z.object({ feedback: z.enum(['up', 'down']) })],
    ['get', '/chat/logs', 'AI', 'Every question, query and answer, for audit', 'audit:read'],

    ['get', '/audit', 'Audit', 'Audit log', 'audit:read'],
    ['get', '/account', 'Retailer account', 'A retailer\'s own orders, payments, refunds, receipts and deliveries', 'account:own'],
  ];
}

const envelope = {
  type: 'object',
  properties: {
    success: { type: 'boolean' },
    data: {},
    error: { type: ['object', 'null'], properties: { code: { type: 'string' }, message: { type: 'string' }, details: {} } },
    meta: { type: 'object' },
  },
};

function buildSpec() {
  const paths = {};
  for (const [method, path, tag, summary, permission, body, extra = {}] of routes()) {
    const params = [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({ name, in: 'path', required: true, schema: { type: 'string' } }));
    const op = {
      tags: [tag],
      summary,
      ...(permission ? { description: `Needs the \`${permission}\` permission.` } : {}),
      ...(params.length ? { parameters: params } : {}),
      ...(body ? { requestBody: { required: true, content: { 'application/json': { schema: toSchema(body) } } } } : {}),
      ...(extra.public ? { security: [] } : {}),
      responses: {
        200: { description: 'OK', content: { 'application/json': { schema: { $ref: '#/components/schemas/Envelope' } } } },
        ...(method === 'post' ? { 201: { description: 'Created' } } : {}),
        400: { description: 'Validation failed' },
        ...(extra.public ? {} : { 401: { description: 'Not signed in' }, 403: { description: 'Missing permission or outside the user\'s scope' } }),
        409: { description: 'Conflict (state transition, idempotency key reuse, stock or credit limit)' },
      },
    };
    paths[path] = { ...(paths[path] || {}), [method]: op };
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'StockSense API',
      version: '1.0.0',
      description: 'Inventory, sales and payments for a clothing brand. Money is in paisa (1 PKR = 100 paisa). '
        + 'Every response uses the `{ success, data, error, meta }` envelope. Sign in with POST /auth/login and use the access token as a Bearer token.',
    },
    servers: [{ url: '/api/v1' }],
    security: [{ bearerAuth: [] }],
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      schemas: { Envelope: envelope },
    },
    paths,
  };
}

module.exports = { buildSpec };
