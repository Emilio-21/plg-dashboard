# PLG Dashboard v2

Unified Next.js 14 + Tailwind + Supabase + Recharts dashboard for Pacific Lead Group's Meta Ads operation. Built for Emilio.

This is **v2** — a major redesign around the realization that **adset IDs are useless across days**. Every 8-hour campaign duplicates its winning adsets into new IDs the next morning, so the only stable identifier is the **creative name** (the adset name with the `- MM/DD` suffix stripped).

---

## What's new in v2

| Area | v1 | v2 |
|---|---|---|
| Cross-day analysis | `/history` page tracking by adset_id | **`/creatives` page** tracking by creative name |
| Adset rows | recommendation badge only | **diagnosis badge** (ad vs lander vs both) + rec |
| Drill-down | `/adset/[id]` only | `/adset/[id]` (today) **+ `/creatives/[name]`** (lifetime) |
| Scaling reactions | implicit in charts | **explicit table** with verdicts per budget change |
| Schema | basic | adds `creative_name` column + `v_creative_summary` & `v_creative_daily` views |

---

## Stack

- **Next.js 14** (app router) on **Vercel**
- **Tailwind** with custom warm-cream editorial design tokens
- **Supabase** for snapshot history, budget changes, and action log
- **Recharts** for charts
- **Meta Graph API v19.0** for live data and mutations

---

## Setup

### 1. Install

```bash
npm install
```

### 2. Supabase project

Create a **new dedicated Supabase project** (don't share with other PLG tools). Then in the SQL editor, run the entire `sql/schema.sql`. This is a **drop & replace** — it will wipe any existing tables named `snapshots`, `refresh_sessions`, `budget_changes`, `actions_log`.

If you're migrating from v1: v1 was never deployed with real data, so this is safe.

### 3. Environment variables

Copy `.env.example` to `.env.local` and fill in:

```bash
# Meta — account 1 (required)
META_ACCESS_TOKEN_1=EAAB...
META_ACCOUNT_ID_1=123456789           # act_ prefix not needed
META_ACCOUNT_LABEL_1=A                # any short label

# Meta — account 2 (optional)
META_ACCESS_TOKEN_2=
META_ACCOUNT_ID_2=
META_ACCOUNT_LABEL_2=B

# Meta Graph API version (optional, defaults to v19.0)
META_GRAPH_VERSION=v19.0

# Supabase
NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...
SUPABASE_SERVICE_ROLE_KEY=eyJ...      # server-only, never expose
```

**Security**: the Meta access token and Supabase service-role key live only in server-side code (API routes + `lib/meta.ts` which has `import 'server-only'`). They never reach the browser.

### 4. Run locally

```bash
npm run dev
```

Open http://localhost:3000

### 5. Deploy

Push to GitHub, import to Vercel, paste the env vars into Vercel project settings. Done.

---

## Pages

| Route | Purpose |
|---|---|
| `/` | **Live** — today's campaigns, adsets with diagnosis badges, Everflow paste, save snapshot |
| `/creatives` | **Master table** of all creatives ever seen (sortable, lifetime stats) |
| `/creatives/[name]` | **Drill-down** for one creative across all its adset instances |
| `/adset/[id]` | **Today's drill-down** for one adset, with CPE chart + scaling/action markers |
| `/actions` | **Action log** — every dashboard mutation, two-phase logged |

---

## Diagnosis logic

For each active adset with at least `$20` spend:

| CTR | CPE | Diagnosis |
|---|---|---|
| ≥1.5% | ≤$5 | 🟢 healthy |
| ≥1.5% | ≥$10 | 🟡 lander problem (ad attracts but doesn't convert) |
| <0.8% | ≥$10 | 🔴 both broken |
| <0.8% | any | 🔴 ad problem (can't trust CPE at low CTR) |
| otherwise | | 🟢 healthy (in-between zone) |

Below `$20` spend → ⚪ too early to judge. Inactive → ⏸ paused.

Thresholds are in `lib/thresholds.ts`.

---

## Scaling reaction logic

For each budget change, we look at a `±2h` window around the change time:

- Sum spend & events in the **before** window → `cpe_before`
- Sum spend & events in the **after** window → `cpe_after`
- `ratio = cpe_after / cpe_before`

| Ratio | Verdict |
|---|---|
| ≤ 1.1 | ✓ good (CPE held) |
| ≤ 1.4 | ~ neutral (slight increase) |
| > 1.4 | ✗ bad (CPE exploded) |
| events died after | ✗ bad ("scaling killed events") |
| <2 samples either side | — insufficient data |

Logic is in `lib/scaling.ts`. The `/creatives/[name]` page shows all reactions in a table plus a summary line like "Scales well up to +50%, breaks above".

---

## Architecture

```
plg-dashboard-v2/
├── app/
│   ├── page.tsx               → / Live
│   ├── creatives/page.tsx     → /creatives master
│   ├── creatives/[name]/page.tsx → /creatives/X drill-down
│   ├── adset/[id]/page.tsx    → /adset/X drill-down (today)
│   ├── actions/page.tsx       → /actions log
│   ├── api/
│   │   ├── meta/insights/route.ts
│   │   ├── meta/adset/[id]/budget/route.ts
│   │   ├── meta/adset/[id]/status/route.ts
│   │   ├── meta/campaign/[id]/status/route.ts
│   │   └── snapshots/route.ts → persists snapshot rows + populates creative_name
│   ├── globals.css
│   └── layout.tsx
├── lib/
│   ├── meta.ts          → server-only Graph API client
│   ├── supabase.ts      → anon + admin clients
│   ├── analytics.ts     → fmt, cpe, roi, withDeltas, detectScalingEvents, getRec
│   ├── everflow.ts      → paste parser
│   ├── creatives.ts     → extractCreativeName, encode/decode for URLs
│   ├── diagnosis.ts     → diagnose() → semáforo classification
│   ├── scaling.ts       → analyzeScalingReaction()
│   └── thresholds.ts    → all numeric thresholds in one place
├── components/
│   ├── NavBar / Toast / ConfirmModal
│   ├── DiagnosisBadge   → semáforo emoji + label
│   ├── CreativeRow      → /creatives row
│   ├── AdsetRow         → / Live row (with diagnosis badge)
│   ├── CampaignCard
│   ├── BudgetEditor
│   ├── MetricChart      → Recharts line, supports scalingEvents + actionEvents
│   ├── HourHeatmap
│   ├── IntraDayOverlay  → all days overlaid on hour-of-day X axis
│   ├── ScalingTable     → reactions table with verdicts
│   ├── StatTile / TotalsGrid
│   ├── DateRangePicker / FilterChips
│   ├── EverflowPanel
│   └── RawTable         → generic table + CSV export
├── sql/schema.sql       → run in Supabase SQL editor
├── tailwind.config.js
├── package.json
├── tsconfig.json
└── .env.example
```

---

## Daily workflow (Emilio)

1. Morning: campaign launches at 8am CST with date-suffixed adset names (`GURL ATM V4 - 05/13`).
2. Hit `/` every ~15min, click **Save snapshot** to record state.
3. Paste Everflow extension output into the Everflow panel to attach revenue/event counts.
4. Watch diagnosis badges — yellow means the lander is the problem, red means the ad.
5. Bump budgets via inline editor on rows where the diagnosis is healthy and ROI is rising.
6. After a budget change, check `/creatives/[name]` in 2h to see the reaction verdict.
7. EOD: review `/creatives` to pick winners to duplicate into tomorrow's campaign.

---

## Notes

- All EOD aggregation uses `America/Chicago` timezone (campaigns run 8am–4pm CST).
- Snapshots are cumulative-within-day from Meta. Hourly deltas are derived client-side by subtracting prev-hour reading.
- Budget stored in **dollars** in Supabase, converted to **cents** only when calling the Meta API.
- **Adset naming convention** (Emilio's real format):
  `E-{creator}-{video}-V{ver}-{MMDD}-{dup#}-{notes}`
  Example: `E-C01-Sus-Flexer-V2-0514-1-NOTAS` → creative key `C01-Sus-Flexer-V2`
  The regex in `lib/creatives.ts` strips `E-` prefix and cuts at the first MMDD token (month must be 01-12 so years like `2024` in video names won't be mistaken for dates). The duplicate number and notes always live AFTER the date, so they get cut in the same operation.
  Defensively also handles legacy `Name - MM/DD` format with spaces around the dash.
- No auth: URL obscurity. The Meta token is server-side anyway, so the worst a leaked URL exposes is read-only Supabase data via RLS-permitted anon queries.

---

## Future ideas (not implemented)

- Bulk actions (intentionally skipped — Emilio prefers individual)
- Cron-triggered automatic snapshots (currently manual button)
- Slack/email alerts on bad scaling reactions
- Multi-user auth with per-account RLS
