const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');

// The ONLY code that talks to the FastAPI AI service. Clients never call FastAPI directly.
//
// The user's own access token is never forwarded. For each call Node signs a service token that
// lives 60 seconds and carries only what the AI service needs to apply the same access rules
// as Node: who the user is, their permissions, and their data scope (shops / retailer).
// The AI service reads MongoDB as a read-only user and cannot call back into Node.
const ISSUER = 'stocksense-backend';
const AUDIENCE = 'stocksense-ai';
const TTL_S = 60;

class AiUnavailable extends Error {}

function serviceToken(user) {
  if (!env.aiSharedSecret) throw new AiUnavailable('AI_SHARED_SECRET is not set');
  return jwt.sign({
    role: user.roleKey,
    perms: [...user.permissions],
    scope: { data: user.dataScope, locations: user.locationIds, retailer: user.retailerId },
  }, env.aiSharedSecret, { algorithm: 'HS256', expiresIn: TTL_S, issuer: ISSUER, audience: AUDIENCE, subject: user.id, jwtid: crypto.randomUUID() });
}

async function call(user, method, path, { body, query, timeoutMs = 90_000 } = {}) {
  if (!env.aiServiceUrl) throw new AiUnavailable('AI_SERVICE_URL is not set');
  const url = new URL(`${env.aiServiceUrl.replace(/\/$/, '')}${path}`);
  Object.entries(query || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v); });
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serviceToken(user)}` },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new AiUnavailable(`AI service not reachable: ${err.name}`);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new AiUnavailable(typeof data.detail === 'string' ? data.detail : `AI service answered ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return data;
}

/** One assistant turn. history comes from chat_messages, never from the client. */
const chat = (user, { message, history }) => call(user, 'POST', '/chat', { body: { message, history } });
const forecast = (user, query) => call(user, 'GET', '/insights/forecast', { query, timeoutMs: 30_000 });
const reorder = (user, query) => call(user, 'GET', '/insights/reorder', { query, timeoutMs: 30_000 });
const health = () => fetch(`${env.aiServiceUrl.replace(/\/$/, '')}/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json());

module.exports = { chat, forecast, reorder, health, serviceToken, AiUnavailable, ISSUER, AUDIENCE };
