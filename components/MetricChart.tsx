'use client';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine,
} from 'recharts';

export interface MetricChartPoint {
  t: string;        // ISO or display label
  [k: string]: string | number | null;
}
export interface MetricChartEvent {
  at: string;
  label?: string;
  color?: string;
}

interface Props {
  data: MetricChartPoint[];
  series: { key: string; label: string; color?: string }[];
  height?: number;
  scalingEvents?: MetricChartEvent[];
  actionEvents?: MetricChartEvent[];
  yFormatter?: (v: number) => string;
  xFormatter?: (v: string) => string;
}

const DEFAULT_COLORS = [
  'var(--fg)', 'var(--blue-fg)', 'var(--yellow-fg)', 'var(--green-fg)', 'var(--red-fg)', 'var(--muted)',
];

export default function MetricChart({
  data, series, height = 220, scalingEvents = [], actionEvents = [],
  yFormatter, xFormatter,
}: Props) {
  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
          <CartesianGrid stroke="var(--hairline)" strokeDasharray="2 4" vertical={false} />
          <XAxis
            dataKey="t"
            tickFormatter={xFormatter}
            tick={{ fill: 'var(--muted)', fontSize: 10, fontFamily: 'var(--font-mono)' }}
            tickLine={false}
            axisLine={{ stroke: 'var(--hairline)' }}
          />
          <YAxis
            tick={{ fill: 'var(--muted)', fontSize: 10, fontFamily: 'var(--font-mono)' }}
            tickFormatter={yFormatter}
            tickLine={false}
            axisLine={false}
            width={48}
          />
          <Tooltip
            cursor={{ stroke: 'var(--hairline-strong)' }}
            labelFormatter={xFormatter}
            formatter={(v: number | string) => (yFormatter && typeof v === 'number' ? yFormatter(v) : v)}
          />
          {series.map((s, i) => (
            <Line
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color || DEFAULT_COLORS[i % DEFAULT_COLORS.length]}
              strokeWidth={1.5}
              dot={false}
              connectNulls
              isAnimationActive={false}
            />
          ))}
          {scalingEvents.map((e, i) => (
            <ReferenceLine
              key={`s${i}`}
              x={e.at}
              stroke={e.color || 'var(--blue-fg)'}
              strokeDasharray="3 3"
              label={{ value: e.label || '⚡', position: 'top', fontSize: 10, fill: 'var(--blue-fg)' }}
            />
          ))}
          {actionEvents.map((e, i) => (
            <ReferenceLine
              key={`a${i}`}
              x={e.at}
              stroke={e.color || 'var(--yellow-fg)'}
              strokeDasharray="2 4"
              label={{ value: e.label || '●', position: 'top', fontSize: 10, fill: 'var(--yellow-fg)' }}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
