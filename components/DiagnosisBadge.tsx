'use client';
import type { Diagnosis, DiagnosisStatus } from '@/lib/diagnosis';

const DX_CLASS: Record<DiagnosisStatus, string> = {
  healthy:         'healthy',
  lander_problem:  'lander',
  ad_problem:      'ad',
  both_broken:     'both',
  too_early:       'early',
  paused:          'paused',
};

interface Props {
  diagnosis: Diagnosis;
  compact?: boolean;
}

export default function DiagnosisBadge({ diagnosis, compact }: Props) {
  const cls = DX_CLASS[diagnosis.status] || 'early';
  return (
    <span className={`dx ${cls}`} title={diagnosis.reasoning}>
      <span className="dx-dot" />
      {!compact && diagnosis.label}
    </span>
  );
}
