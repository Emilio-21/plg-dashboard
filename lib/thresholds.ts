/**
 * THRESHOLDS — single source of truth for evaluating creative health.
 *
 * Values match Emilio's lead-gen B2C insurance Meta Ads economics:
 *  - CTR: standard paid-social lead-gen ranges
 *  - CPC: typical U.S. insurance vertical
 *  - CPE: his existing operational rule ($5 good / $10 bad)
 */
export const THRESHOLDS = {
  ctr: { good: 1.5, bad: 0.8 },           // percentage points (1.5 = 1.5%)
  cpc: { good: 0.80, bad: 1.50 },         // dollars
  cpe: { good: 5, bad: 10 },              // dollars
  roi: { scale: 25, pause: -30 },         // percent — preserved from v1 rule engine
  minSpendForJudgment: 20,                // need ≥ $20 spend before we trust the diagnosis
  minSpendForPauseRule: 50,               // existing v1 rule: don't pause below $50 spent
  scalingReactionWindowMin: 120,          // 2-hour window post budget change
  scalingReactionMinSamples: 2,           // need at least 2 snapshots each side
  scaling: {
    goodCpeRatio: 1.1,                    // ≤ 1.1 → CPE held
    neutralCpeRatio: 1.4,                 // ≤ 1.4 → slight increase, acceptable
                                          // > 1.4 → bad
  },

  /** UI-only display tone thresholds — what color a number tints in tables.
   *  Distinct from the rule-engine cutoffs above so we can tune visuals
   *  without changing scale/pause/hold logic.
   *
   *  CPE: ≤$4 exceptional, $5–$6 average, >$6 dangerous.
   *  ROI: ≥100% good, 50–100% acceptable, <50% dangerous. */
  display: {
    cpe: { good: 4, warn: 6 },
    roi: { good: 100, warn: 50 },
  },
} as const;

export type Tone = 'pos' | 'warn' | 'neg' | 'dim' | '';

export function cpeTone(cpe: number | null | undefined): Tone {
  if (cpe == null || !Number.isFinite(cpe)) return 'dim';
  if (cpe <= THRESHOLDS.display.cpe.good) return 'pos';
  if (cpe <= THRESHOLDS.display.cpe.warn) return 'warn';
  return 'neg';
}

export function roiTone(roi: number | null | undefined): Tone {
  if (roi == null || !Number.isFinite(roi)) return 'dim';
  if (roi >= THRESHOLDS.display.roi.good) return 'pos';
  if (roi >= THRESHOLDS.display.roi.warn) return 'warn';
  return 'neg';
}

export type Verdict = 'good' | 'neutral' | 'bad' | 'insufficient_data';

/** Helper: classify a single metric against (good, bad) thresholds.
 *  Returns 'good' | 'neutral' | 'bad'. Direction is auto: if bad > good
 *  (e.g. CPE, CPC) higher is worse; otherwise (e.g. CTR) higher is better.
 */
export function classify(
  value: number | null | undefined,
  thresholds: { good: number; bad: number }
): 'good' | 'neutral' | 'bad' | 'unknown' {
  if (value === null || value === undefined || Number.isNaN(value)) return 'unknown';
  const higherIsWorse = thresholds.bad > thresholds.good;
  if (higherIsWorse) {
    if (value <= thresholds.good) return 'good';
    if (value >= thresholds.bad) return 'bad';
    return 'neutral';
  } else {
    if (value >= thresholds.good) return 'good';
    if (value <= thresholds.bad) return 'bad';
    return 'neutral';
  }
}
