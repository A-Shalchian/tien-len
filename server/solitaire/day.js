export const ZONE = 'America/Toronto';

const format = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const HOUR = 3600000;

export function dayOf(at) {
  const parts = Object.fromEntries(format.formatToParts(at).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function addDays(day, n) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

export function startOf(day) {
  let at = Date.parse(`${day}T00:00:00Z`) - 14 * HOUR;
  while (dayOf(at) < day) at += HOUR;
  return at;
}

export const nextMidnight = (now) => startOf(addDays(dayOf(now), 1));
