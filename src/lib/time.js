// Time helpers. The ledger stores readable local times ("2026-11-23 14:05:00")
// in the agency's time zone (Europe/Riga by default), so people can read the sheet.

export const TIMEZONE = process.env.AGENCY_TIMEZONE || 'Europe/Riga';

function parts(date, timeZone) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const out = {};
  for (const p of fmt.formatToParts(date)) out[p.type] = p.value;
  return out;
}

/** Date -> "YYYY-MM-DD HH:mm:ss" in the agency time zone. */
export function formatLocal(date = new Date(), timeZone = TIMEZONE) {
  const p = parts(date, timeZone);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

/** Date -> "YYYY-MM-DD" in the agency time zone. */
export function localDay(date = new Date(), timeZone = TIMEZONE) {
  return formatLocal(date, timeZone).slice(0, 10);
}

/** "YYYY-MM-DD HH:mm[:ss]" in the agency time zone -> Date. Returns null if unparseable. */
export function parseLocal(str, timeZone = TIMEZONE) {
  if (!str) return null;
  const m = String(str).trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!m) return null;
  const [, y, mo, d, h = '00', mi = '00', s = '00'] = m;
  const asUtc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  // Find the zone's offset at that moment, then shift. Two passes handle DST edges.
  let guess = asUtc;
  for (let i = 0; i < 2; i++) {
    const p = parts(new Date(guess), timeZone);
    const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    guess += asUtc - shown;
  }
  return new Date(guess);
}

/** Milliseconds -> "3 h 20 min" style text. */
export function formatDuration(ms) {
  if (ms == null || Number.isNaN(ms)) return '-';
  const totalMin = Math.round(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h >= 24) {
    const d = Math.floor(h / 24);
    return `${d} d ${h % 24} h`;
  }
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}
