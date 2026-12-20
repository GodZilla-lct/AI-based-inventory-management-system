// Business days are Pakistan days (Asia/Karachi, UTC+5, no daylight saving), whatever the server's own timezone.
// Before this, "today" followed the server clock and a report date like 2026-12-01 began at 05:00 in Pakistan.
const DAY = 864e5;
const PK_OFFSET = 5 * 36e5;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Midnight in Pakistan at the start of the Pakistan day that contains `d`. */
const startOfDayPK = (d = new Date()) => new Date(Math.floor((new Date(d).getTime() + PK_OFFSET) / DAY) * DAY - PK_OFFSET);

/** Midnight in Pakistan on the 1st of the Pakistan month that contains `d`. */
function startOfMonthPK(d = new Date()) {
  const pk = new Date(new Date(d).getTime() + PK_OFFSET);
  return new Date(Date.UTC(pk.getUTCFullYear(), pk.getUTCMonth(), 1) - PK_OFFSET);
}

/** Midnight in Pakistan for a YYYY-MM-DD string. */
function pkDate(str) {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) - PK_OFFSET);
}

/**
 * A report range from query strings. Plain dates are whole Pakistan days, and `to` includes its whole day.
 * Returns { from, to } where `to` is exclusive.
 */
function reportRange({ from, to } = {}, defaultDays = 30) {
  const f = from ? (DATE_ONLY.test(from) ? pkDate(from) : new Date(from)) : new Date(Date.now() - defaultDays * DAY);
  let t;
  if (!to) t = new Date(Date.now() + 1);
  else if (DATE_ONLY.test(to)) t = new Date(pkDate(to).getTime() + DAY);
  else t = new Date(new Date(to).getTime() + 1);
  return { from: f, to: t };
}

module.exports = { DAY, PK_OFFSET, startOfDayPK, startOfMonthPK, pkDate, reportRange };
