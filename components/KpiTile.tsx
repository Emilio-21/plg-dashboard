'use client';
import { LineChart, Line, ResponsiveContainer } from 'recharts';
import { ArrowUp, ArrowDown } from 'lucide-react';

export interface KpiData {
  key: string;
  label: string;
  value: string;            // pre-formatted (e.g. "$805.82")
  unit?: string;
  delta?: number | null;    // % change vs prior period
  /** true = lower is better (CPE, CPC). false = higher is better. */
  lowerIsBetter?: boolean;
  /** Tints the big value number. Use for CPE/ROI threshold colors. */
  tone?: 'pos' | 'warn' | 'neg' | 'dim' | '';
  series?: Array<{ v: number }>;
}

const TONE_COLOR: Record<string, string> = {
  pos:  'var(--green-fg)',
  warn: 'var(--yellow-fg)',
  neg:  'var(--red-fg)',
  dim:  'var(--muted)',
  '':   'var(--fg)',
};

interface Props { kpi: KpiData; }

export default function KpiTile({ kpi }: Props) {
  const delta = kpi.delta ?? null;
  const series = kpi.series && kpi.series.length > 0 ? kpi.series : null;
  const positive = delta != null && delta >= 0;
  const isGood = delta == null ? true : (kpi.lowerIsBetter ? !positive : positive);
  const stroke = isGood ? 'var(--green-fg)' : 'var(--red-fg)';

  return (
    <div className="kpi">
      <span className="kpi-label">{kpi.label}</span>
      <div className="kpi-value" style={{ color: TONE_COLOR[kpi.tone || ''] }}>
        {kpi.value}
        {kpi.unit && <span className="unit">{kpi.unit}</span>}
      </div>
      {delta != null && (
        <span className={`kpi-delta ${isGood ? 'up' : 'down'}`}>
          {positive ? <ArrowUp size={11} /> : <ArrowDown size={11} />}
          {Math.abs(delta).toFixed(1)}%
          <span style={{ color: 'var(--muted)' }}> vs prev</span>
        </span>
      )}
      {series && (
        <div className="kpi-chart">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series} margin={{ top: 6, right: 6, bottom: 0, left: 6 }}>
              <Line
                type="monotone"
                dataKey="v"
                stroke={stroke}
                strokeWidth={1.5}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
