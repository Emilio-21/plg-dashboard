/**
 * Diagnosis: ad-vs-lander semáforo for an adset.
 *
 * The core insight (per Emilio's framing):
 *   - Low CTR  → AD problem (creative isn't catching attention)
 *   - High CTR + High CPE → LANDER problem (people click but don't convert)
 *   - High CTR + Low CPE  → HEALTHY
 *   - Low CTR + High CPE  → BOTH BROKEN
 */

import { THRESHOLDS } from './thresholds';

export type DiagnosisStatus =
  | 'healthy'
  | 'lander_problem'
  | 'ad_problem'
  | 'both_broken'
  | 'too_early'
  | 'paused';

export type DiagnosisColor = 'gain' | 'warn' | 'loss' | 'muted' | 'info';

export interface Diagnosis {
  status: DiagnosisStatus;
  label: string;        // human-friendly label
  emoji: string;        // 🟢 🟡 🔴 ⚪ ⏸
  color: DiagnosisColor;
  reasoning: string;    // short explanation referencing the actual numbers
}

export interface DiagnosisInput {
  status?: string | null;        // Meta status: ACTIVE | PAUSED | ...
  spend?: number | null;
  ctr?: number | null;           // percentage (e.g. 1.85)
  cpe?: number | null;           // dollars
  events?: number | null;
}

function fmtPct(v: number | null | undefined): string {
  return v == null || Number.isNaN(v) ? '—' : `${v.toFixed(2)}%`;
}
function fmtUsd(v: number | null | undefined): string {
  return v == null || Number.isNaN(v) ? '—' : `$${v.toFixed(2)}`;
}

export function diagnose(input: DiagnosisInput): Diagnosis {
  const { status, spend, ctr, cpe, events } = input;

  // 1. Paused
  if (status && status !== 'ACTIVE') {
    return {
      status: 'paused',
      label: 'Paused',
      emoji: '⏸',
      color: 'muted',
      reasoning: `Adset status is ${status}`,
    };
  }

  // 2. Too early to judge
  if ((spend ?? 0) < THRESHOLDS.minSpendForJudgment) {
    return {
      status: 'too_early',
      label: 'Too early',
      emoji: '⚪',
      color: 'muted',
      reasoning: `Only ${fmtUsd(spend ?? 0)} spent — need ≥ ${fmtUsd(THRESHOLDS.minSpendForJudgment)} to evaluate`,
    };
  }

  const ctrVal = ctr ?? 0;
  const cpeVal = cpe;            // can be null if zero events
  const hasEvents = (events ?? 0) > 0;

  const ctrGood = ctrVal >= THRESHOLDS.ctr.good;
  const ctrBad  = ctrVal <  THRESHOLDS.ctr.bad;

  // CPE classification — if no events yet we treat CPE as "bad" because money in / nothing out
  const cpeGood = hasEvents && cpeVal != null && cpeVal <= THRESHOLDS.cpe.good;
  const cpeBad  = !hasEvents || (cpeVal != null && cpeVal >= THRESHOLDS.cpe.bad);

  // 3. Ad problem dominates — if the ad isn't getting clicks, CPE is meaningless noise
  if (ctrBad) {
    if (cpeBad) {
      return {
        status: 'both_broken',
        label: 'Both broken',
        emoji: '🔴',
        color: 'loss',
        reasoning: `CTR ${fmtPct(ctrVal)} is below ${fmtPct(THRESHOLDS.ctr.bad)} AND CPE ${fmtUsd(cpeVal)} ≥ ${fmtUsd(THRESHOLDS.cpe.bad)} — ad and lander both failing`,
      };
    }
    return {
      status: 'ad_problem',
      label: 'Ad problem',
      emoji: '🔴',
      color: 'loss',
      reasoning: `CTR ${fmtPct(ctrVal)} is below ${fmtPct(THRESHOLDS.ctr.bad)} — creative isn't catching attention`,
    };
  }

  // 4. Healthy ad — now look at the lander signal (CPE)
  if (ctrGood) {
    if (cpeGood) {
      return {
        status: 'healthy',
        label: 'Healthy',
        emoji: '🟢',
        color: 'gain',
        reasoning: `CTR ${fmtPct(ctrVal)} ≥ ${fmtPct(THRESHOLDS.ctr.good)} and CPE ${fmtUsd(cpeVal)} ≤ ${fmtUsd(THRESHOLDS.cpe.good)} — ad and lander both performing`,
      };
    }
    if (cpeBad) {
      return {
        status: 'lander_problem',
        label: 'Lander problem',
        emoji: '🟡',
        color: 'warn',
        reasoning: `CTR ${fmtPct(ctrVal)} is good but CPE ${fmtUsd(cpeVal)} ≥ ${fmtUsd(THRESHOLDS.cpe.bad)} — clicks land but don't convert`,
      };
    }
    // CTR good, CPE neutral — call it healthy (mid-zone is fine)
    return {
      status: 'healthy',
      label: 'Healthy',
      emoji: '🟢',
      color: 'gain',
      reasoning: `CTR ${fmtPct(ctrVal)} is good and CPE ${fmtUsd(cpeVal)} is acceptable`,
    };
  }

  // 5. CTR is in the neutral band (between bad and good)
  if (cpeBad) {
    return {
      status: 'lander_problem',
      label: 'Lander suspect',
      emoji: '🟡',
      color: 'warn',
      reasoning: `CTR ${fmtPct(ctrVal)} is mediocre and CPE ${fmtUsd(cpeVal)} is high — lander likely under-converting`,
    };
  }
  // mid-zone CTR + ok CPE → healthy enough
  return {
    status: 'healthy',
    label: 'Healthy',
    emoji: '🟢',
    color: 'gain',
    reasoning: `CTR ${fmtPct(ctrVal)} and CPE ${fmtUsd(cpeVal)} are within acceptable range`,
  };
}

/** Aggregate diagnosis for a list of adsets — counts by status. */
export function summarizeDiagnoses(items: DiagnosisInput[]): Record<DiagnosisStatus, number> {
  const out: Record<DiagnosisStatus, number> = {
    healthy: 0, lander_problem: 0, ad_problem: 0, both_broken: 0, too_early: 0, paused: 0,
  };
  for (const it of items) out[diagnose(it).status]++;
  return out;
}
