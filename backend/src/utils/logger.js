// Minimal structured logger (swap for Pino later without touching callers).
const log = (level) => (msg, extra) => {
  if (process.env.NODE_ENV === 'test' && level !== 'error') return;
  const line = { t: new Date().toISOString(), level, msg, ...(extra || {}) };
  (level === 'error' ? console.error : console.log)(JSON.stringify(line));
};
module.exports = { info: log('info'), warn: log('warn'), error: log('error') };
