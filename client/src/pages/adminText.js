export const REASONS = {
  signup: 'Welcome chips',
  daily: 'Daily top-ups',
  refill: 'Weekly refills',
  online: 'Online matches',
  admin: 'Admin adjustments',
};

const UNITS = [['day', 86400], ['hour', 3600], ['minute', 60]];

export function ago(locale, value) {
  const seconds = Math.max(0, (Date.now() - new Date(value)) / 1000);
  const [unit, size] = UNITS.find(([, s]) => seconds >= s) || ['minute', 60];
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-Math.floor(seconds / size), unit);
}

export function lasted(t, since) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(since)) / 60000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days) return t('{d}d {h}h', { d: days, h: hours });
  if (hours) return t('{h}h {m}m', { h: hours, m: minutes % 60 });
  return t('{m}m', { m: minutes });
}

export const signed = (locale, amount) => amount.toLocaleString(locale, { signDisplay: 'exceptZero' });

export function size(locale, bytes) {
  const [unit, scale] = bytes >= 1e9 ? ['GB', 1e9] : ['MB', 1e6];
  return `${(bytes / scale).toLocaleString(locale, { maximumFractionDigits: 1 })} ${unit}`;
}
