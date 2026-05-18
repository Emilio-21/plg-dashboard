/**
 * Scaling reaction analysis.
 *
 * Question we're answering: "When budget went up at time T, did CPE hold or explode?"
 *
 * Approach:
 *   - Take a window of W minutes (default 120 = 2h) BEFORE T and AFTER T.
 *   - Within each window, sum spend and events from the snapshots that fall inside.
 *   - Compute CPE = spend / events for each side.
 *   - Verdict = ratio of after/before CPE.
 */

import { THRESHOLDS, type Verdict } from './thresholds';

export interface SnapshotForScaling {
  captured_at: string;        // ISO timestamp
  spend: number | string | null | undefined;
  events: number | null | undefined;
}

export interface ScalingReactionWindow {
  spend: number;
  events: number;
  cpe: number | null;
  samples: number;
}

export interface ScalingReaction {
  event_at: string;
  old_budget: number | null;
  new_budget: number | null;
  delta_pct: number | null;
  before: ScalingReactionWindow;
  after: ScalingReactionWindow;
  cpe_ratio: number | null;      // after.cpe / before.cpe
  verdict: Verdict;
  reasoning: string;
}

function toNum(v: number | string | null | undefined): number {
  if (v == null) return 0;
  const n = typeof v === 'string' ? Number(v) : v;
  return Number.isFinite(n) ? n : 0;
}

function aggregateWindow(
  snaps: SnapshotForScaling[],
  fromMs: number,
  toMs: number,
): ScalingReactionWindow {
  let spend = 0;
  let events = 0;
  let samples = 0;
  for (const s of snaps) {
    const t = new Date(s.captured_at).getTime();
    if (t >= fromMs && t <= toMs) {
      spend  += toNum(s.spend);
      events += toNum(s.events);
      samples++;
    }
  }
  const cpe = events > 0 ? spend / events : null;
  return { spend, events, cpe, samples };
}

export function analyzeScalingReaction(
  snapshots: SnapshotForScaling[],
  scalingEventAt: string,
  windowMin: number = THRESHOLDS.scalingReactionWindowMin,
  opts?: { old_budget?: number | null; new_budget?: number | null },
): ScalingReaction {
  const eventMs = new Date(scalingEventAt).getTime();
  const ms = windowMin * 60_000;

  const before = aggregateWindow(snapshots, eventMs - ms, eventMs);
  const after  = aggregateWindow(snapshots, eventMs,      eventMs + ms);

  const old_budget = opts?.old_budget ?? null;
  const new_budget = opts?.new_budget ?? null;
  const delta_pct =
    old_budget != null && new_budget != null && old_budget > 0
      ? ((new_budget - old_budget) / old_budget) * 100
      : null;

  const minSamples = THRESHOLDS.scalingReactionMinSamples;

  if (before.samples < minSamples || after.samples < minSamples) {
    return {
      event_at: scalingEventAt,
      old_budget, new_budget, delta_pct,
      before, after,
      cpe_ratio: null,
      verdict: 'insufficient_data',
      reasoning: `Need ≥${minSamples} snapshots in each ${windowMin}min window — got ${before.samples} before / ${after.samples} after`,
    };
  }

  // Special case: events died after scaling
  if (before.events > 0 && after.events === 0) {
    return {
      event_at: scalingEventAt,
      old_budget, new_budget, delta_pct,
      before, after,
      cpe_ratio: null,
      verdict: 'bad',
      reasoning: `Scaling killed events: ${before.events} before → 0 after`,
    };
  }

  if (before.cpe == null || after.cpe == null) {
    return {
      event_at: scalingEventAt,
      old_budget, new_budget, delta_pct,
      before, after,
      cpe_ratio: null,
      verdict: 'insufficient_data',
      reasoning: 'No events on one side of the window — CPE not defined',
    };
  }

  const ratio = after.cpe / before.cpe;
  const { goodCpeRatio, neutralCpeRatio } = THRESHOLDS.scaling;

  let verdict: Verdict;
  let reasoning: string;

  const beforeStr = `$${before.cpe.toFixed(2)}`;
  const afterStr  = `$${after.cpe.toFixed(2)}`;
  const ratioStr  = `${ratio.toFixed(2)}×`;
  const deltaStr  = delta_pct != null ? ` on +${delta_pct.toFixed(0)}% budget` : '';

  if (ratio <= goodCpeRatio) {
    verdict = 'good';
    reasoning = `CPE held: ${beforeStr} → ${afterStr} (${ratioStr})${deltaStr}`;
  } else if (ratio <= neutralCpeRatio) {
    verdict = 'neutral';
    reasoning = `CPE drifted up slightly: ${beforeStr} → ${afterStr} (${ratioStr})${deltaStr}`;
  } else {
    verdict = 'bad';
    reasoning = `CPE exploded: ${beforeStr} → ${afterStr} (${ratioStr})${deltaStr}`;
  }

  return {
    event_at: scalingEventAt,
    old_budget, new_budget, delta_pct,
    before, after,
    cpe_ratio: ratio,
    verdict,
    reasoning,
  };
}

/** Build a one-line summary for a list of reactions (used in /creatives/[name]).
 *  Example: "Scales well up to +50%, breaks above". */
export function summarizeReactions(reactions: ScalingReaction[]): string {
  const usable = reactions.filter(r => r.verdict !== 'insufficient_data' && r.delta_pct != null);
  if (usable.length === 0) return 'No scaling events with enough data';

  const goodMax = Math.max(
    ...usable.filter(r => r.verdict === 'good').map(r => r.delta_pct!),
    -Infinity
  );
  const badMin = Math.min(
    ...usable.filter(r => r.verdict === 'bad').map(r => r.delta_pct!),
    Infinity
  );

  if (goodMax === -Infinity && badMin === Infinity) return 'Mixed results, no clear pattern';
  if (goodMax === -Infinity) return `Scaling has only hurt so far (worst: +${badMin.toFixed(0)}%)`;
  if (badMin === Infinity) return `Scales well so far (up to +${goodMax.toFixed(0)}%)`;
  if (goodMax < badMin) return `Scales well up to +${goodMax.toFixed(0)}%, breaks at +${badMin.toFixed(0)}%`;
  return `Inconsistent — held at +${goodMax.toFixed(0)}% but broke at +${badMin.toFixed(0)}%`;
}
