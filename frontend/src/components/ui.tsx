import type { ReactNode } from 'react';
import { UNAVAILABLE } from '../lib';

export function Card({ title, children, right, className = '' }: { title?: string; children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <section className={`card p-4 ${className}`}>
      {title && <div className="flex items-center justify-between mb-3"><h3 className="text-sm font-semibold tracking-wide" style={{ color: 'var(--muted)' }}>{title.toUpperCase()}</h3>{right}</div>}
      {children}
    </section>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: string }) {
  return (
    <div className="card p-4">
      <div className="text-[11px] font-semibold tracking-wider" style={{ color: 'var(--muted)' }}>{label.toUpperCase()}</div>
      <div className="text-2xl font-bold mt-1" style={{ color: tone || 'var(--text)' }}>{value}</div>
      {sub && <div className="text-xs mt-1" style={{ color: 'var(--muted)' }}>{sub}</div>}
    </div>
  );
}

export const V = ({ v, suffix = '' }: { v: string | number | null | undefined; suffix?: string }) =>
  <>{v === null || v === undefined ? <span style={{ color: 'var(--muted)' }}>{UNAVAILABLE}</span> : `${v}${suffix}`}</>;

export function Badge({ text, color = '#38bdf8' }: { text: string; color?: string }) {
  return <span className="chip" style={{ color, borderColor: color + '55', background: color + '14' }}>{text}</span>;
}

export function severityColor(s: string) {
  return s === 'critical' ? '#f87171' : s === 'warning' ? '#fbbf24' : s === 'ok' ? '#34d399' : '#38bdf8';
}

export function Empty({ text }: { text: string }) {
  return <div className="text-sm py-6 text-center" style={{ color: 'var(--muted)' }}>{text}</div>;
}

export function Gauge({ score }: { score: number | null }) {
  const r = 52, c = 2 * Math.PI * r;
  const pct = score === null ? 0 : score / 100;
  const color = score === null ? '#64748b' : score >= 80 ? '#22d3ee' : score >= 55 ? '#fbbf24' : '#f87171';
  return (
    <div className="relative w-[140px] h-[140px] mx-auto">
      <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
        <circle cx="70" cy="70" r={r} fill="none" stroke="rgba(100,116,139,.25)" strokeWidth="11" />
        <circle cx="70" cy="70" r={r} fill="none" stroke={color} strokeWidth="11" strokeLinecap="round"
          strokeDasharray={`${c * pct} ${c}`} style={{ transition: 'stroke-dasharray .6s ease' }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-4xl font-extrabold">{score ?? '—'}</span>
        <span className="text-[10px] tracking-widest" style={{ color: 'var(--muted)' }}>{score === null ? 'UNAVAILABLE' : '/ 100'}</span>
      </div>
    </div>
  );
}

export function Bar({ value, max = 100, color = '#22d3ee' }: { value: number | null; max?: number; color?: string }) {
  return (
    <div className="h-2 rounded-full overflow-hidden" style={{ background: 'rgba(100,116,139,.25)' }}>
      <div className="h-full rounded-full" style={{ width: `${value === null ? 0 : Math.min(100, (value / max) * 100)}%`, background: `linear-gradient(90deg, ${color}88, ${color})`, transition: 'width .5s' }} />
    </div>
  );
}
