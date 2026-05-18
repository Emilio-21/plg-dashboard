'use client';
import type { Recommendation } from '@/lib/analytics';

interface Props { rec: Recommendation; conf?: number; }

const CLS: Record<Recommendation, { cls: string; label: string }> = {
  scale: { cls: 'rec-scale', label: 'SCALE' },
  pause: { cls: 'rec-pause', label: 'PAUSE' },
  hold:  { cls: 'rec-hold',  label: 'HOLD'  },
};

export default function RecBlock({ rec, conf }: Props) {
  const { cls, label } = CLS[rec] || CLS.hold;
  return (
    <div className={`rec-block ${cls}`}>
      <span className="rec-label">{label}</span>
      {conf != null && <span className="rec-conf">{conf}% conf</span>}
    </div>
  );
}
