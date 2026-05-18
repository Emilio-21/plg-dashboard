'use client';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts';

export interface IntraDayPoint {
  hour: number;                         // 0-23, fractional ok (e.g. 13.5)
  [day: string]: number | null;         // each key is a date like '05-13'
}

interface Props {
  data: IntraDayPoint[];
  days: string[];                       // ordered list of day keys present in data
  height?: number;
  yFormatter?: (v: number) => string;
  yLabel?: string;
}

// Dark palette — most recent day brightest
const COLORS = [
  'var(--fg)', 'var(--blue-fg)', 'var(--green-fg)', 'var(--yellow-fg)', 'var(--red-fg)', 'var(--muted)', 'var(--dim)',
];

export default function IntraDayOverlay({
  data, days, height = 260, yFormatter, yLabel,
}: Props) {
  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
          <CartesianGrid stroke="var(--hairline)" strokeDasharray="2 4" vertical={false} />
          <XAxis
            dataKey="hour"
            type="number"
            domain={[0, 23]}
            ticks={[0, 4, 8, 12, 16, 20, 23]}
            tick={{ fill: 'var(--muted)', fontSize: 10, fontFamily: 'var(--font-mono)' }}
            tickLine={false}
            axisLine={{ stroke: 'var(--hairline)' }}
            tickFormatter={(h: number) => `${String(Math.floor(h)).padStart(2,'0')}h`}
          />
          <YAxis
            tick={{ fill: 'var(--muted)', fontSize: 10, fontFamily: 'var(--font-mono)' }}
            tickLine={false}
            axisLine={false}
            tickFormatter={yFormatter}
            width={48}
            label={yLabel ? { value: yLabel, angle: -90, position: 'insideLeft', fontSize: 10, fill: 'var(--muted)' } : undefined}
          />
          <Tooltip
            cursor={{ stroke: 'var(--hairline-strong)' }}
            labelFormatter={(h: number) => `${String(Math.floor(h)).padStart(2,'0')}:${String(Math.round((h - Math.floor(h)) * 60)).padStart(2,'0')}`}
            formatter={(v: number | string) => (yFormatter && typeof v === 'number' ? yFormatter(v) : v)}
          />
          <Legend wrapperStyle={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--muted)' }} />
          {days.map((d, i) => (
            <Line
              key={d}
              type="monotone"
              dataKey={d}
              name={d}
              stroke={COLORS[i % COLORS.length]}
              strokeWidth={i === days.length - 1 ? 2 : 1}
              dot={false}
              connectNulls
              isAnimationActive={false}
              opacity={i === days.length - 1 ? 1 : 0.7}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
