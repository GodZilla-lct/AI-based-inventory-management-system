const env = require('../config/env');

// The ONLY code that talks to the FastAPI AI service. Clients never call FastAPI directly;
// Node forwards the user's own token so FastAPI's data calls go back through Node's permission checks.
async function chat({ message, history, accessToken, user }) {
  if (!env.aiServiceUrl) {
    return {
      available: false,
      reply: 'The assistant is not connected yet (Phase 2). For now, check stock on the Stock screen.',
    };
  }
  const res = await fetch(`${env.aiServiceUrl.replace(/\/$/, '')}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shared-Secret': env.aiSharedSecret, Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ message, history, user: { id: user.id, role: user.roleKey } }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) return { available: false, reply: 'The assistant could not answer right now. Please try again.' };
  const data = await res.json();
  return { available: true, reply: data.reply, sources: data.sources };
}

module.exports = { chat };
