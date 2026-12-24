import { useState } from 'react';
import { useLang } from '../i18n/index.jsx';

function niceMax(max) {
  if (max <= 4) return Math.max(2, max + (max % 2));
  const unit = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 4, 5, 6, 8, 10].map((n) => n * unit).find((n) => n >= max);
}

function stepWithKeys(event, last, set) {
  const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (!move) return;
  event.preventDefault();
  set((now) => Math.min(last, Math.max(0, (now ?? last + (move < 0 ? 1 : 0)) + move)));
}

export function DayChart({ title, days, series }) {
  const { t, locale } = useLang();
  const [picked, setPicked] = useState(null);
  const n = (value) => value.toLocaleString(locale);
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const max = niceMax(Math.max(0, ...days.map((d) => sum(d.counts))));
  const totals = series.map((_, i) => sum(days.map((d) => d.counts[i])));
  const date = (day) => new Date(`${day}T00:00:00`).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
  const shown = picked === null ? null : days[picked];
  const values = shown ? shown.counts : totals;
  const played = days.filter((d) => sum(d.counts) > 0).reverse();

  return (
    <figure className="st-card ad-chart">
      <figcaption>
        <span className="st-strong">{title}</span>
        <span className="ad-chart-when">{shown ? date(shown.day) : t('Last 30 days')}</span>
      </figcaption>
      <ul className="ad-legend">
        {series.map((label, i) => (
          <li key={label}>
            {series.length > 1 && <span className={`ad-key ad-fill-${i}`} />}
            <span>{t(label)}</span>
            <strong>{n(values[i])}</strong>
          </li>
        ))}
      </ul>
      <div
        className="ad-plot"
        role="img"
        tabIndex={0}
        aria-label={`${title}. ${series.map((label, i) => `${t(label)}: ${n(values[i])}`).join(', ')}. ${shown ? date(shown.day) : t('Last 30 days')}`}
        onKeyDown={(e) => stepWithKeys(e, days.length - 1, setPicked)}
        onBlur={() => setPicked(null)}
        onPointerLeave={() => setPicked(null)}
      >
        <span className="ad-grid ad-grid-top">{n(max)}</span>
        <span className="ad-grid ad-grid-mid">{n(max / 2)}</span>
        {days.map((d, i) => (
          <div
            key={d.day}
            className={`ad-col ${picked === i ? 'ad-col-on' : ''}`}
            onPointerEnter={() => setPicked(i)}
            onPointerDown={() => setPicked(i)}
          >
            {d.counts.map((count, s) => count > 0 && (
              <span key={series[s]} className={`ad-seg ad-fill-${s}`} style={{ height: `${(count / max) * 100}%` }} />
            ))}
          </div>
        ))}
      </div>
      <div className="ad-days">
        <span>{date(days[0].day)}</span>
        <span>{t('Today')}</span>
      </div>
      {played.length > 0 && (
        <details className="ad-more">
          <summary>{t('Show as a table')}</summary>
          <div className="ad-scroll">
            <table className="st-table">
              <thead>
                <tr>
                  <th className="st-left">{t('Day')}</th>
                  {series.map((label) => <th key={label}>{t(label)}</th>)}
                </tr>
              </thead>
              <tbody>
                {played.map((d) => (
                  <tr key={d.day}>
                    <td className="st-left">{date(d.day)}</td>
                    {d.counts.map((count, i) => <td key={series[i]}>{n(count)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </figure>
  );
}

const LEVELS = { warn: 'Over 70%', high: 'Over 90%' };

export function Meter({ label, meter, value, note }) {
  const { t, locale } = useLang();
  const share = meter.used / meter.limit;
  const percent = share.toLocaleString(locale, { style: 'percent', maximumFractionDigits: share < 0.1 ? 1 : 0 });
  return (
    <div className={`ad-meter ad-${meter.level}`}>
      <div className="ad-meter-head">
        <span className="st-strong">{label}</span>
        {meter.level !== 'ok' && <span className="ad-warn">{t(LEVELS[meter.level])}</span>}
        <span className="ad-meter-share">{percent}</span>
      </div>
      <div className="ad-track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
        <span style={{ width: `${Math.min(100, share * 100)}%` }} />
      </div>
      <p className="st-small st-muted">
        {value}
        {meter.estimate && <span className="ad-tag">{t('Estimate')}</span>}
      </p>
      {note && <p className="st-small st-muted">{note}</p>}
    </div>
  );
}

export function BalanceChart({ entries }) {
  const { t, locale } = useLang();
  const [picked, setPicked] = useState(null);
  const points = [...entries].reverse().map((e) => ({ at: new Date(e.at).getTime(), balance: e.balance }));
  if (points.length < 2) return null;
  const start = points[0].at;
  const span = Math.max(1, Date.now() - start);
  const max = niceMax(Math.max(...points.map((p) => p.balance)));
  const x = (at) => ((at - start) / span) * 100;
  const y = (balance) => 100 - (balance / max) * 100;
  const line = points.map((p, i) => (i ? `H${x(p.at)}V${y(p.balance)}` : `M0 ${y(p.balance)}`)).join('');
  const point = points[picked ?? points.length - 1];
  const nearest = (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = start + ((event.clientX - box.left) / box.width) * span;
    setPicked(Math.max(0, points.findLastIndex((p) => p.at <= at)));
  };
  const when = (at) => new Date(at).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
  const label = t('{n} chips', { n: point.balance.toLocaleString(locale) });

  return (
    <figure className="ad-chart">
      <figcaption>
        <span className="st-strong">{t('Balance')}</span>
        <span className="ad-chart-when">{picked === null ? label : `${when(point.at)}: ${label}`}</span>
      </figcaption>
      <div
        className="ad-plot ad-plot-line"
        role="img"
        tabIndex={0}
        aria-label={`${t('Balance')}. ${when(point.at)}: ${label}`}
        onPointerMove={nearest}
        onPointerDown={nearest}
        onPointerLeave={() => setPicked(null)}
        onBlur={() => setPicked(null)}
        onKeyDown={(e) => stepWithKeys(e, points.length - 1, setPicked)}
      >
        <span className="ad-grid ad-grid-top">{max.toLocaleString(locale)}</span>
        <span className="ad-grid ad-grid-mid">{(max / 2).toLocaleString(locale)}</span>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path className="ad-area" d={`${line}H100V100H0Z`} />
          <path className="ad-line" d={`${line}H100`} />
        </svg>
        <span className="ad-dot" style={{ left: `${picked === null ? 100 : x(point.at)}%`, top: `${y(point.balance)}%` }} />
      </div>
      <div className="ad-days">
        <span>{when(start)}</span>
        <span>{t('Today')}</span>
      </div>
    </figure>
  );
}
