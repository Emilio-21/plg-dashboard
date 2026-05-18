/**
 * Analytics helpers preserved from v1 + small v2 additions.
 *
 *   - fmt.*     formatting helpers (USD, percent, integer, etc.)
 *   - withDeltas: enrich a time series with delta-vs-previous values
 *   - detectScalingEvents: from a budget_changes list, build event markers
 *   - getRec: v1 rule engine (scale/pause/hold) — preserved for the live page
 */

import { THRESHOLDS } from './thresholds';

// ---- fmt --------------------------------------------------------------------

export const fmt = {
  usd(v: number | string | null | undefined, digits: number = 2): string {
    if (v == null) return '—';
    const n = typeof v === 'string' ? Number(v) : v;
    if (!Number.isFinite(n)) return '—';
    return `$${n.toFixed(digits)}`;
  },
  pct(v: number | null | undefined, digits: number = 2): string {
    if (v == null || !Number.isFinite(v)) return '—';
    return `${v.toFixed(digits)}%`;
  },
  int(v: number | string | null | undefined): string {
    if (v == null) return '—';
    const n = typeof v === 'string' ? Number(v) : v;
    if (!Number.isFinite(n)) return '—';
    return Math.round(n).toLocaleString('en-US');
  },
  num(v: number | string | null | undefined, digits: number = 2): string {
    if (v == null) return '—';
    const n = typeof v === 'string' ? Number(v) : v;
    if (!Number.isFinite(n)) return '—';
    return n.toFixed(digits);
  },
  signedPct(v: number | null | undefined, digits: number = 1): string {
    if (v == null || !Number.isFinite(v)) return '—';
    const sign = v > 0 ? '+' : '';
    return `${sign}${v.toFixed(digits)}%`;
  },
  date(s: string | null | undefined): string {
    if (!s) return '—';
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit' });
  },
  time(s: string | null | undefined): string {
    if (!s) return '—';
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString('en-US', {
      hour: '2-digit', minute: '2-digit', hour12: false,
    });
  },
  dateTime(s: string | null | undefined): string {
    if (!s) return '—';
    return `${fmt.date(s)} ${fmt.time(s)}`;
  },
};

// ---- ROI / CPE --------------------------------------------------------------

export function cpe(spend: number | null | undefined, events: number | null | undefined): number | null {
  if (!spend || !events || events <= 0) return null;
  return spend / events;
}
export function roi(spend: number | null | undefined, revenue: number | null | undefined): number | null {
  if (!spend || spend <= 0 || revenue == null) return null;
  return ((revenue - spend) / spend) * 100;
}

// ---- withDeltas -------------------------------------------------------------

export interface WithDeltasRow<T> {
  prev: T | null;
  current: T;
  deltaPct: (key: keyof T) => number | null;
}
export function withDeltas<T extends Record<string, unknown>>(
  rows: T[],
): WithDeltasRow<T>[] {
  return rows.map((current, i) => {
    const prev = i > 0 ? rows[i - 1] : null;
    return {
      prev,
      current,
      deltaPct: (key: keyof T) => {
        if (!prev) return null;
        const a = Number(prev[key]);
        const b = Number(current[key]);
        if (!Number.isFinite(a) || !Number.isFinite(b) || a === 0) return null;
        return ((b - a) / Math.abs(a)) * 100;
      },
    };
  });
}

// ---- Scaling event detection -----------------------------------------------

export interface BudgetChangeLike {
  changed_at: string;
  adset_id: string;
  old_budget?: number | null;
  new_budget?: number | null;
}

export interface ScalingEvent {
  at: string;
  adset_id: string;
  delta_pct: number | null;
  label: string;
}

/** Convert budget_changes rows to chart-friendly event markers. */
export function detectScalingEvents(
  changes: BudgetChangeLike[],
  opts: { minDeltaPct?: number } = {},
): ScalingEvent[] {
  const minDelta = opts.minDeltaPct ?? 10;
  return changes
    .map(c => {
      const o = c.old_budget ?? 0;
      const n = c.new_budget ?? 0;
      const delta = o > 0 ? ((n - o) / o) * 100 : null;
      return { at: c.changed_at, adset_id: c.adset_id, delta_pct: delta, raw: c };
    })
    .filter(e => e.delta_pct != null && Math.abs(e.delta_pct) >= minDelta)
    .map(e => ({
      at: e.at,
      adset_id: e.adset_id,
      delta_pct: e.delta_pct,
      label: `${e.delta_pct! > 0 ? '+' : ''}${e.delta_pct!.toFixed(0)}%`,
    }));
}

// ---- Recommendation rule (v1 preserved) ------------------------------------

export type Recommendation = 'scale' | 'pause' | 'hold';

export function getRec(input: {
  status?: string | null;
  spend?: number | null;
  cpe?: number | null;
  roi?: number | null;
}): Recommendation {
  const { status, spend = 0, cpe: cpeVal, roi: roiVal } = input;
  if (status && status !== 'ACTIVE') return 'hold';

  // Scale: ROI ≥ 25 AND CPE ≤ $5
  if ((roiVal ?? -Infinity) >= THRESHOLDS.roi.scale &&
      cpeVal != null && cpeVal <= THRESHOLDS.cpe.good) {
    return 'scale';
  }
  // Pause: ROI ≤ -30 OR (CPE ≥ $10 AND spend ≥ $50)
  if ((roiVal ?? Infinity) <= THRESHOLDS.roi.pause) return 'pause';
  if (cpeVal != null && cpeVal >= THRESHOLDS.cpe.bad &&
      (spend ?? 0) >= THRESHOLDS.minSpendForPauseRule) {
    return 'pause';
  }
  return 'hold';
}
