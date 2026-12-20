require('dotenv').config({ quiet: true });

const required = (name, fallback) => {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') throw new Error(`Missing environment variable ${name}`);
  return v;
};

module.exports = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),
  mongoUri: required('MONGO_URI', 'mongodb://localhost:27017/stocksense?replicaSet=rs0'),
  jwtAccessSecret: required('JWT_ACCESS_SECRET', process.env.NODE_ENV === 'test' ? 'test-access' : undefined),
  jwtRefreshSecret: required('JWT_REFRESH_SECRET', process.env.NODE_ENV === 'test' ? 'test-refresh' : undefined),
  accessTokenTtl: process.env.ACCESS_TOKEN_TTL || '15m',
  refreshTokenTtlDays: Number(process.env.REFRESH_TOKEN_TTL_DAYS || 7),
  receiptHmacSecret: required('RECEIPT_HMAC_SECRET', process.env.NODE_ENV === 'test' ? 'test-receipt' : undefined),
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173').split(',').map((s) => s.trim()),
  publicWebUrl: process.env.PUBLIC_WEB_URL || 'http://localhost:5173',
  aiServiceUrl: process.env.AI_SERVICE_URL || '',
  aiSharedSecret: process.env.AI_SHARED_SECRET || '',
  paymentProvider: process.env.PAYMENT_PROVIDER || 'mock',
  // How long logs are kept (days). MongoDB deletes rows on its own once they pass expiresAt (TTL index).
  // Audit rows for business records (sales, payments, stock, receipts) are kept 6 years, the period Pakistani
  // tax law asks businesses to keep their records; sign-in rows only 1 year. AI chat history 180 days.
  retention: {
    auditDays: Number(process.env.AUDIT_RETENTION_DAYS || 6 * 365),
    auditSecurityDays: Number(process.env.AUDIT_SECURITY_RETENTION_DAYS || 365),
    chatDays: Number(process.env.CHAT_RETENTION_DAYS || 180),
  },
};
