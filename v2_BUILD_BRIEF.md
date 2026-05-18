# v2 Build Brief — Creative-level analytics & ad-vs-lander diagnosis

> Active work item. After completing, delete this file or rename to `v2_DONE.md`.

## What v1 currently does (already in repo)

- `/` Live — campaigns + adsets table, inline budget edits, pause/resume, Everflow paste, auto-snapshot on refresh
- `/history` — pattern history at adset level (THIS IS BEING REMOVED)
- `/adset/[id]` — drill-down for a single adset
- `/actions` — log of all write actions
- All API routes: `/api/meta/insights`, `/api/meta/adset/[id]/budget`, `/api/meta/adset/[id]/status`, `/api/meta/campaign/[id]/status`, `/api/snapshots`
- Supabase schema in `sql/schema.sql`

Build passes. v1 is functional.

## Why v2 exists

Two pieces of context that break v1's assumptions:

### 1. Daily campaign lifecycle
- Every day = brand new campaign, runs 8am–4pm CST
- Winning adsets get duplicated into new campaign next day → same creative, new adset_id
- Adset naming: `{creative_name} - MM/DD` (e.g. `GURL ATM V4 - 05/13`)
- **Implication**: tracking by `adset_id` gives only 8h of history. Useless for cross-day patterns. Must track by **creative base name**.

### 2. Ad-vs-lander diagnosis
- High CTR + High CPE = ad attracts but lander fails to convert
- Low CTR = ad fails (lander irrelevant)
- Need at-a-glance visual to know which is broken

### 3. Scaling reaction is the killer feature
- "When I bump budget +50%, does CPE hold or explode?"
- Window of interest: 2 hours post-change
- For each creative, show pattern across all its scaling events

## Decisions already locked (do NOT re-ask)

| Topic | Decision |
|-------|----------|
| Creative naming pattern | `Name - MM/DD` suffix (regex-strippable) |
| Diagnosis UI | Badge per row + diagnostic columns |
| Scaling reaction window | 2 hours (configurable via `THRESHOLDS.scalingReactionWindowMin`) |
| CTR threshold | good ≥1.5%, bad <0.8% |
| CPC threshold | good ≤$0.80, bad >$1.50 |
| CPE threshold | good ≤$5, bad ≥$10 (existing) |
| Drop `/history`? | YES — replace with `/creatives` |
| Schema migration? | No — drop and replace, no important data yet |
| Bulk operations? | NO — individual actions only |

## Implementation plan (in order)

### Step 1: SQL schema v2

Replace `sql/schema.sql` entirely. Changes from v1:

1. Add column to `snapshots`:
   ```sql
   creative_name text  -- populated by API route from extractCreativeName(entity_name)
   ```
2. Add index:
   ```sql
   create index idx_snap_creative_time on snapshots (creative_name, captured_at desc);
   ```
3. Add view `v_creative_summary`:
   ```sql
   create view v_creative_summary as
   select
     creative_name,
     count(distinct entity_id)                              as instance_count,
     count(distinct date_trunc('day', captured_at))         as days_active,
     min(captured_at)                                        as first_seen,
     max(captured_at)                                        as last_seen,
     max(spend)                                              as lifetime_spend,
     max(ef_events)                                          as lifetime_events,
     max(ef_revenue)                                         as lifetime_revenue,
     case when sum(spend) > 0 then sum(ef_revenue - spend) / sum(spend) * 100 else null end as lifetime_roi,
     case when max(ef_events) > 0 then sum(spend) / max(ef_events) else null end as lifetime_avg_cpe
   from snapshots
   where level = 'adset' and creative_name is not null
   group by creative_name;
   ```
   Note: this is a rough sketch. The challenge is that `snapshots.spend` is cumulative-per-day, so you need to take MAX per adset_id then SUM across adsets. Adjust the SQL to handle that correctly.

4. Add view `v_creative_daily`: one row per (creative_name, date) with EOD aggregates. Use a CTE that picks the last snapshot per (creative_name, entity_id, day).

5. Keep everything else: `refresh_sessions`, `budget_changes` table + trigger, `actions_log`, RLS policies, `v_latest_snapshot`, `v_hourly_snapshots`, `v_recent_actions`, the `last()` aggregate.

### Step 2: New libraries

**`lib/thresholds.ts`** (NEW):
```ts
export const THRESHOLDS = {
  ctr: { good: 1.5, bad: 0.8 },
  cpc: { good: 0.80, bad: 1.50 },
  cpe: { good: 5, bad: 10 },
  minSpendForJudgment: 20,
  scalingReactionWindowMin: 120,
};
```

**`lib/creatives.ts`** (NEW):
```ts
import { Snapshot } from './supabase';

export function extractCreativeName(adsetName: string): string {
  if (!adsetName) return '';
  return adsetName.replace(/\s*-\s*\d{1,2}\/\d{1,2}(\/\d{2,4})?\s*$/, '').trim();
}

export function groupSnapshotsByCreative(snaps: Snapshot[]): Record<string, Snapshot[]> {
  const out: Record<string, Snapshot[]> = {};
  for (const s of snaps) {
    const key = s.creative_name || extractCreativeName(s.entity_name || '');
    if (!key) continue;
    (out[key] ||= []).push(s);
  }
  return out;
}

// URL-encode creative name for routing (must round-trip)
export function encodeCreativeName(name: string): string {
  return encodeURIComponent(name);
}
export function decodeCreativeName(slug: string): string {
  return decodeURIComponent(slug);
}
```

**`lib/diagnosis.ts`** (NEW):
```ts
import { THRESHOLDS } from './thresholds';

export type DiagnosisStatus = 'healthy' | 'lander_problem' | 'ad_problem' | 'both_broken' | 'too_early' | 'paused';

export type Diagnosis = {
  status: DiagnosisStatus;
  label: string;
  emoji: string;       // 🟢 🟡 🟠 🔴 ⚪ ⏸
  color: 'gain' | 'warn' | 'loss' | 'muted' | 'info';
  reasoning: string;
};

export function diagnose(adset: any): Diagnosis {
  const status = adset.effective_status ?? adset.status;
  if (status !== 'ACTIVE') {
    return { status: 'paused', label: 'Paused', emoji: '⏸', color: 'muted', reasoning: 'Adset is paused' };
  }

  const insights = adset.insights?.data?.[0] || {};
  const spend = parseFloat(insights.spend ?? adset.spend ?? 0);
  const imp = parseInt(insights.impressions ?? adset.impressions ?? 0);
  const clicks = parseInt(insights.clicks ?? adset.clicks ?? 0);
  const ctr = imp > 0 ? (clicks / imp) * 100 : null;
  const cpe = adset._cpe ?? adset.cpe;

  if (spend < THRESHOLDS.minSpendForJudgment) {
    return { status: 'too_early', label: 'Too early', emoji: '⚪', color: 'muted',
             reasoning: `Spend $${spend.toFixed(2)} below $${THRESHOLDS.minSpendForJudgment} judgment threshold` };
  }

  const ctrGood = ctr !== null && ctr >= THRESHOLDS.ctr.good;
  const ctrBad  = ctr !== null && ctr <  THRESHOLDS.ctr.bad;
  const cpeBad  = cpe !== null && cpe >= THRESHOLDS.cpe.bad;
  const cpeGood = cpe !== null && cpe <= THRESHOLDS.cpe.good;

  if (ctrBad && cpeBad) {
    return { status: 'both_broken', label: 'Both broken', emoji: '🔴', color: 'loss',
             reasoning: `CTR ${ctr?.toFixed(2)}% too low AND CPE $${cpe?.toFixed(2)} too high — kill it` };
  }
  if (ctrGood && cpeBad) {
    return { status: 'lander_problem', label: 'Lander problem', emoji: '🟡', color: 'warn',
             reasoning: `CTR ${ctr?.toFixed(2)}% is good but CPE $${cpe?.toFixed(2)} too high — lander not converting` };
  }
  if (ctrBad) {
    return { status: 'ad_problem', label: 'Ad problem', emoji: '🟠', color: 'warn',
             reasoning: `CTR ${ctr?.toFixed(2)}% too low — ad not attracting (lander can't help)` };
  }
  if (cpeGood) {
    return { status: 'healthy', label: 'Healthy', emoji: '🟢', color: 'gain',
             reasoning: `CTR ${ctr?.toFixed(2)}% and CPE $${cpe?.toFixed(2)} both in range` };
  }
  // In-between zone — call it healthy but with a softer reasoning
  return { status: 'healthy', label: 'OK', emoji: '🟢', color: 'gain',
           reasoning: `Metrics within acceptable range` };
}
```

**`lib/scaling.ts`** (NEW):
```ts
import { Snapshot } from './supabase';
import { THRESHOLDS } from './thresholds';

export type ScalingReaction = {
  event_at: string;
  entity_id: string;
  entity_name: string;
  old_budget: number;
  new_budget: number;
  delta_pct: number;
  before: { spend: number; events: number; cpe: number | null; samples: number };
  after:  { spend: number; events: number; cpe: number | null; samples: number };
  cpe_ratio: number | null;
  verdict: 'good' | 'neutral' | 'bad' | 'insufficient_data';
  reasoning: string;
};

export function analyzeScalingReaction(
  snapshots: Snapshot[],
  scalingEvent: { at: string; old_budget: number; new_budget: number; entity_id: string; entity_name: string },
  windowMin: number = THRESHOLDS.scalingReactionWindowMin
): ScalingReaction {
  const eventTime = new Date(scalingEvent.at).getTime();
  const windowMs = windowMin * 60 * 1000;
  const beforeStart = eventTime - windowMs;
  const afterEnd    = eventTime + windowMs;

  // Filter snapshots in the windows for THIS adset
  const sameAdset = snapshots.filter(s => s.entity_id === scalingEvent.entity_id);
  const beforeSnaps = sameAdset.filter(s => {
    const t = new Date(s.captured_at).getTime();
    return t >= beforeStart && t <= eventTime;
  }).sort((a, b) => new Date(a.captured_at).getTime() - new Date(b.captured_at).getTime());
  const afterSnaps = sameAdset.filter(s => {
    const t = new Date(s.captured_at).getTime();
    return t > eventTime && t <= afterEnd;
  }).sort((a, b) => new Date(a.captured_at).getTime() - new Date(b.captured_at).getTime());

  const delta_pct = scalingEvent.old_budget > 0
    ? ((scalingEvent.new_budget - scalingEvent.old_budget) / scalingEvent.old_budget) * 100
    : 0;

  if (beforeSnaps.length < 2 || afterSnaps.length < 2) {
    return {
      event_at: scalingEvent.at, entity_id: scalingEvent.entity_id, entity_name: scalingEvent.entity_name,
      old_budget: scalingEvent.old_budget, new_budget: scalingEvent.new_budget, delta_pct,
      before: { spend: 0, events: 0, cpe: null, samples: beforeSnaps.length },
      after:  { spend: 0, events: 0, cpe: null, samples: afterSnaps.length },
      cpe_ratio: null, verdict: 'insufficient_data',
      reasoning: `Need ≥2 snapshots in each ${windowMin}min window (have ${beforeSnaps.length} before, ${afterSnaps.length} after)`,
    };
  }

  // Marginal deltas in each window: last - first
  const bSpend  = beforeSnaps[beforeSnaps.length-1].spend       - beforeSnaps[0].spend;
  const bEvents = beforeSnaps[beforeSnaps.length-1].ef_events   - beforeSnaps[0].ef_events;
  const aSpend  = afterSnaps[afterSnaps.length-1].spend         - afterSnaps[0].spend;
  const aEvents = afterSnaps[afterSnaps.length-1].ef_events     - afterSnaps[0].ef_events;
  const bCpe = bEvents > 0 ? bSpend / bEvents : null;
  const aCpe = aEvents > 0 ? aSpend / aEvents : null;
  const ratio = (bCpe !== null && aCpe !== null && bCpe > 0) ? aCpe / bCpe : null;

  let verdict: ScalingReaction['verdict'];
  let reasoning: string;

  if (ratio === null) {
    if (aEvents === 0 && bEvents > 0) {
      verdict = 'bad';
      reasoning = `Scaling killed events: ${bEvents} → 0 in ${windowMin}min`;
    } else {
      verdict = 'insufficient_data';
      reasoning = 'No events tracked in one or both windows';
    }
  } else if (ratio <= 1.1) {
    verdict = 'good';
    reasoning = `CPE held: $${bCpe!.toFixed(2)} → $${aCpe!.toFixed(2)} (${((ratio-1)*100).toFixed(0)}%)`;
  } else if (ratio <= 1.4) {
    verdict = 'neutral';
    reasoning = `CPE rose modestly: $${bCpe!.toFixed(2)} → $${aCpe!.toFixed(2)} (+${((ratio-1)*100).toFixed(0)}%)`;
  } else {
    verdict = 'bad';
    reasoning = `CPE exploded: $${bCpe!.toFixed(2)} → $${aCpe!.toFixed(2)} (+${((ratio-1)*100).toFixed(0)}%)`;
  }

  return {
    event_at: scalingEvent.at, entity_id: scalingEvent.entity_id, entity_name: scalingEvent.entity_name,
    old_budget: scalingEvent.old_budget, new_budget: scalingEvent.new_budget, delta_pct,
    before: { spend: bSpend, events: bEvents, cpe: bCpe, samples: beforeSnaps.length },
    after:  { spend: aSpend, events: aEvents, cpe: aCpe, samples: afterSnaps.length },
    cpe_ratio: ratio, verdict, reasoning,
  };
}
```

### Step 3: Update `app/api/snapshots/route.ts`

In the `buildRows()` function inside the file, when building each adset-level row, add:
```ts
creative_name: extractCreativeName(a.name || ''),
```
And `import { extractCreativeName } from '@/lib/creatives';` at the top.

For campaign-level rows, leave `creative_name` as `null`.

### Step 4: New `components/DiagnosisBadge.tsx`

```tsx
'use client';
import { Diagnosis } from '@/lib/diagnosis';
import clsx from 'clsx';

export default function DiagnosisBadge({ diagnosis, size = 'sm' }: { diagnosis: Diagnosis; size?: 'sm' | 'md' }) {
  const classes = {
    gain:  'bg-winBg text-gain border-green-200',
    warn:  'bg-warnBg text-warn border-yellow-200',
    loss:  'bg-loseBg text-loss border-red-200',
    muted: 'bg-paper text-muted border-line',
    info:  'bg-infoBg text-info border-blue-200',
  }[diagnosis.color];

  return (
    <span
      title={diagnosis.reasoning}
      className={clsx(
        'inline-flex items-center gap-1 rounded-full border font-semibold whitespace-nowrap',
        classes,
        size === 'sm' ? 'text-[10px] px-1.5 py-0.5' : 'text-[11px] px-2 py-1',
      )}
    >
      <span>{diagnosis.emoji}</span>
      <span>{diagnosis.label}</span>
    </span>
  );
}
```

### Step 5: Modify `components/AdsetRow.tsx`

Add a column for diagnosis badge (insert between the name column and budget column, OR as a wider replacement for the existing rec badge). Use `diagnose(adset)` from `lib/diagnosis.ts`.

Also add a link to `/creatives/{encoded}` next to the existing `/adset/{id}` link:
```tsx
<Link href={`/creatives/${encodeCreativeName(extractCreativeName(adset.name))}`}
      className="..." title="View creative lifetime">📈</Link>
```

### Step 6: New page `app/creatives/page.tsx`

Master table of creatives. Query `v_creative_summary` from Supabase. Show:
- Status today: cross-reference `v_latest_snapshot` to find today's active instance, run `diagnose()` on it, show badge. If no active today, show ⏸.
- Creative name (link to `/creatives/{encoded}`)
- Days active
- Instances
- Lifetime spend
- Lifetime CPE avg
- Last 3 days CPE avg + trend arrow vs lifetime
- Lifetime ROI
- Scaling events count (query `budget_changes` joined to `snapshots.creative_name`)

Sort by `last_seen desc`. Use existing design system, `card`, `tabular`, etc.

### Step 7: New page `app/creatives/[name]/page.tsx`

Drill-down. Sections:

1. **Header**: creative name, days active, "X instances across Y campaigns" (count distinct campaign_id where creative_name matches)
2. **Stats tiles** (6 cards): days, lifetime spend, lifetime revenue, lifetime CPE, lifetime ROI, scaling events count
3. **Scaling reactions table** — for each `budget_changes` row for any adset with this creative_name, run `analyzeScalingReaction()` and display in a table with columns: Date, Time, Budget change (with delta %), CPE before→after, Verdict badge, Reasoning. After the table, show a summary insight derived from all verdicts ("Scales well up to +X%, breaks above...").
4. **Charts cross-day**:
   - CPE daily: one point per day (use `v_creative_daily` view)
   - CPE intra-day overlay: each day's curve plotted with hour-of-day on X axis, separate Line per day, faint colors for older days
   - Three hour-of-day heatmaps (spend, events, revenue) — aggregating all days. Reuse `HourHeatmap.tsx` but pass aggregated data.
5. **Instances table**: one row per (creative_name, day) with EOD stats
6. **Raw table + CSV export** — reuse `RawTable.tsx` but feed it cross-day snapshots filtered by creative_name

### Step 8: New components

- **`components/IntraDayOverlay.tsx`** — Recharts LineChart, multiple Line series (one per day), X axis = hour-of-day (0-24), Y axis = CPE. Use `Object.entries(groupedByDate)` to render each.
- **`components/ScalingReactionTable.tsx`** — renders a list of `ScalingReaction` objects as a styled table

### Step 9: Delete `/history`

- Remove `app/history/page.tsx`
- Remove `components/EntitySelector.tsx` (no longer used) — or keep if still used somewhere, check first
- Update `components/NavBar.tsx` to replace History with Creatives:
  ```ts
  const TABS = [
    { href: '/',           label: 'Live'      },
    { href: '/creatives',  label: 'Creatives' },
    { href: '/actions',    label: 'Actions'   },
  ];
  ```

### Step 10: Modify `app/adset/[id]/page.tsx`

In the breadcrumb section, add a link to the parent creative:
```tsx
<Link href={`/creatives/${encodeCreativeName(extractCreativeName(latest.entity_name))}`}>
  See lifetime for "{extractCreativeName(latest.entity_name)}" →
</Link>
```

### Step 11: Verify build

```bash
npx tsc --noEmit
NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co \
NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder \
SUPABASE_SERVICE_ROLE_KEY=placeholder \
META_ACCESS_TOKEN_1=placeholder \
META_ACCOUNT_ID_1=000 \
META_ACCOUNT_LABEL_1=A \
npx next build
```

Both must pass with zero errors before declaring done. Fix any errors in place.

## Definition of done

- All Step checkboxes complete
- `npx tsc --noEmit` clean
- `npx next build` succeeds
- README.md updated to reflect new routes
- This file (`v2_BUILD_BRIEF.md`) renamed to `v2_DONE.md` or deleted
- Commit with message: `feat: v2 — creative-level analytics + ad-vs-lander diagnosis`

## Things to be careful with

- **Don't break the Everflow paste format** in `lib/everflow.ts`
- **Don't expose Meta token to client** — keep `import 'server-only'` in `lib/meta.ts`
- **Don't add bulk operations** — Emilio said no
- **Don't drop the v1 SQL views** (`v_latest_snapshot`, `v_hourly_snapshots`, `v_recent_actions`) — they're still used
- **The `creative_name` regex** assumes ` - MM/DD` suffix. Test with edge cases: `GURL ATM V4 - 5/9`, `GURL ATM V4 - 05/13/25`, `GURL ATM V4` (no suffix → returns unchanged), `GURL - ATM V4` (dash in middle → must not strip)
- **URL encoding** of creative names — `GURL ATM V4` becomes `GURL%20ATM%20V4` in the URL. Always use `encodeCreativeName`/`decodeCreativeName` helpers.
