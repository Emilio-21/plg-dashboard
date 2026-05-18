import type { ScalingReaction } from '@/lib/scaling';
import { fmt } from '@/lib/analytics';

interface Props {
  reactions: ScalingReaction[];
  summary?: string;
}

const verdictMap: Record<ScalingReaction['verdict'], { label: string; color: string }> = {
  good:              { label: 'Good',     color: 'var(--green-fg)' },
  neutral:           { label: 'Neutral',  color: 'var(--yellow-fg)' },
  bad:               { label: 'Bad',      color: 'var(--red-fg)' },
  insufficient_data: { label: 'No data',  color: 'var(--muted)' },
};

export default function ScalingTable({ reactions, summary }: Props) {
  if (reactions.length === 0) {
    return (
      <div className="card" style={{ padding: 18, color: 'var(--muted)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>
        No budget changes recorded for this creative yet.
      </div>
    );
  }
  return (
    <div>
      {summary && (
        <div className="display" style={{ fontSize: 16, color: 'var(--fg-2)', marginBottom: 12, fontStyle: 'italic' }}>
          {summary}
        </div>
      )}
      <div className="card" style={{ overflow: 'hidden' }}>
        <div className="reaction" style={{
          fontFamily: 'var(--font-mono)', fontSize: 10.5, letterSpacing: '0.1em',
          textTransform: 'uppercase', color: 'var(--muted)',
          borderBottom: '1px solid var(--hairline-strong)', background: 'var(--bg-2)',
        }}>
          <span>Date</span>
          <span style={{ textAlign: 'right' }}>Δ Budget</span>
          <span style={{ textAlign: 'right' }}>CPE before</span>
          <span style={{ textAlign: 'right' }}>CPE after</span>
          <span style={{ textAlign: 'right' }}>Δ CPE</span>
          <span>Verdict</span>
        </div>
        {reactions.map((r, i) => {
          const v = verdictMap[r.verdict];
          const beforeCpe = r.before.cpe;
          const afterCpe  = r.after.cpe;
          const deltaCpe = (beforeCpe != null && afterCpe != null) ? afterCpe - beforeCpe : null;
          const good = deltaCpe != null && deltaCpe < 0;
          return (
            <div key={i} className="reaction">
              <span className="date">{fmt.date(r.event_at)} {fmt.time(r.event_at)}</span>
              <span
                className={`delta ${r.delta_pct != null && r.delta_pct >= 0 ? 'up' : 'down'}`}
                style={{ justifyContent: 'flex-end', color: r.delta_pct != null && r.delta_pct >= 0 ? 'var(--blue-fg)' : 'var(--muted)' }}
              >
                {r.delta_pct != null
                  ? <>{r.delta_pct >= 0 ? '↑' : '↓'} {fmt.signedPct(r.delta_pct, 0)}</>
                  : '—'}
              </span>
              <span style={{ textAlign: 'right', color: 'var(--muted)' }}>{beforeCpe != null ? fmt.usd(beforeCpe) : '—'}</span>
              <span style={{ textAlign: 'right', color: 'var(--fg)' }}>{afterCpe != null ? fmt.usd(afterCpe) : '—'}</span>
              <span className={`delta ${good ? 'down' : 'up'}`} style={{ justifyContent: 'flex-end' }}>
                {deltaCpe != null
                  ? <>{good ? '↓' : '↑'} {fmt.usd(Math.abs(deltaCpe))}</>
                  : '—'}
              </span>
              <span className="verdict" style={{ color: v.color }}>
                <span style={{
                  display: 'inline-block', width: 6, height: 6, borderRadius: 50,
                  background: v.color, marginRight: 8, verticalAlign: 'middle',
                }} />
                {v.label} <span style={{ color: 'var(--muted)', marginLeft: 6, fontSize: 11 }}>· {r.reasoning}</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
