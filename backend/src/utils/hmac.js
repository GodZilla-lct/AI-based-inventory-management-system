const crypto = require('crypto');
const env = require('../config/env');

// Canonical JSON: keys sorted recursively so the same data always produces the same signature.
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  return JSON.stringify(value);
}

const sign = (payload, secret = env.receiptHmacSecret) =>
  crypto.createHmac('sha256', secret).update(canonical(payload)).digest('hex');

const safeEqual = (a, b) => {
  const ba = Buffer.from(String(a), 'hex');
  const bb = Buffer.from(String(b), 'hex');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
};

module.exports = { canonical, sign, safeEqual };
