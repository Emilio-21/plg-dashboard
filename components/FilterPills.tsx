'use client';
import type { DiagnosisStatus } from '@/lib/diagnosis';

interface Tone { label: string; tone: 'green' | 'yellow' | 'red' | 'gray' | 'blue'; }
const TONE: Record<DiagnosisStatus | 'all', Tone> = {
  all:            { label: 'All',            tone: 'gray'   },
  healthy:        { label: 'Healthy',        tone: 'green'  },
  lander_problem: { label: 'Lander',         tone: 'yellow' },
  ad_problem:     { label: 'Ad',             tone: 'red'    },
  both_broken:    { label: 'Both',           tone: 'red'    },
  too_early:      { label: 'Too early',      tone: 'gray'   },
  paused:         { label: 'Paused',         tone: 'gray'   },
};

const ORDER: (DiagnosisStatus | 'all')[] = [
  'all', 'healthy', 'lander_problem', 'ad_problem', 'both_broken', 'too_early', 'paused',
];

interface Props {
  active: DiagnosisStatus | 'all';
  counts: Partial<Record<DiagnosisStatus, number>> & { all?: number };
  onChange: (next: DiagnosisStatus | 'all') => void;
  extras?: React.ReactNode;
}

export default function FilterPills({ active, counts, onChange, extras }: Props) {
  return (
    <div className="filter-bar" role="tablist" aria-label="Diagnosis filter">
      {ORDER.map(key => {
        const { label, tone } = TONE[key];
        const n = counts[key as DiagnosisStatus] ?? counts.all ?? 0;
        return (
          <button
            key={key}
            type="button"
            className={`pill tone-${tone}`}
            aria-pressed={active === key}
            onClick={() => onChange(key)}
          >
            {key !== 'all' && <span className="dot" />}
            <span>{label}</span>
            <span className="count">{n}</span>
          </button>
        );
      })}
      {extras && <><span className="sep" />{extras}</>}
    </div>
  );
}
