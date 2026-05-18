'use client';

export interface HourCell { hour: number; value: number; }

interface Props {
  data: HourCell[];
  label?: string;
  accent?: 'green' | 'yellow' | 'red' | 'blue';
  format?: (v: number) => string;
}

const STOPS: Record<NonNullable<Props['accent']>, string[]> = {
  green:  ['oklch(0.18 0.02 150 / 0.4)', 'oklch(0.42 0.10 150 / 0.85)', 'oklch(0.72 0.16 150)'],
  yellow: ['oklch(0.18 0.02 88 / 0.4)',  'oklch(0.44 0.10 88 / 0.85)',  'oklch(0.78 0.16 88)'],
  red:    ['oklch(0.18 0.02 25 / 0.4)',  'oklch(0.42 0.12 25 / 0.85)',  'oklch(0.68 0.20 25)'],
  blue:   ['oklch(0.18 0.02 245 / 0.4)', 'oklch(0.42 0.10 245 / 0.85)', 'oklch(0.74 0.15 245)'],
};

export default function HourHeatmap({ data, label, accent = 'blue', format }: Props) {
  const byHour = new Map<number, number>();
  for (const c of data) byHour.set(c.hour, (byHour.get(c.hour) || 0) + c.value);
  const hours = Array.from({ length: 24 }, (_, i) => byHour.get(i) || 0);
  const max = Math.max(...hours, 1e-9);
  const stops = STOPS[accent];

  const colorFor = (v: number) => {
    const t = v / max;
    if (t <= 0.05) return 'var(--bg-2)';
    if (t < 0.4) return stops[0];
    if (t < 0.85) return stops[1];
    return stops[2];
  };

  return (
    <div className="chart-wrap" style={{ padding: '16px 16px 14px' }}>
      <div className="chart-head" style={{ marginBottom: 12 }}>
        <h3 style={{ fontSize: 15 }}>{label || 'Hour-of-day'}</h3>
        <div className="legend">
          <span style={{ color: 'var(--muted)' }}>0</span>
          <div style={{ display: 'flex', height: 8, width: 60, borderRadius: 2, overflow: 'hidden' }}>
            {[0.1, 0.3, 0.5, 0.7, 0.9].map((t) => (
              <div key={t} style={{ flex: 1, background: colorFor(t * max) }} />
            ))}
          </div>
          <span style={{ color: 'var(--muted)' }}>{format ? format(max) : max.toFixed(0)}</span>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(24, minmax(0,1fr))', gap: 2 }}>
        {hours.map((v, h) => (
          <div
            key={h}
            style={{
              aspectRatio: '1 / 1.2',
              borderRadius: 2,
              background: colorFor(v),
              display: 'grid', placeItems: 'center',
              color: v / max > 0.5 ? 'rgba(0,0,0,0.78)' : 'rgba(255,255,255,0.78)',
              fontFamily: 'var(--font-mono)', fontSize: 9, fontWeight: 500,
            }}
            title={`${String(h).padStart(2, '0')}:00 — ${format ? format(v) : v.toFixed(2)}`}
          >
            {String(h).padStart(2, '0')}
          </div>
        ))}
      </div>
    </div>
  );
}
