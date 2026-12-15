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
};
