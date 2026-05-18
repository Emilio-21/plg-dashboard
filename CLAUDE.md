# CLAUDE.md

This file gives Claude Code persistent context about this project. Read it at the start of every session.

## Project: PLG Dashboard

A Next.js 14 web app for **Pacific Lead Group's** Meta Ads + Everflow workflow. Replaces two older local HTML dashboards with one unified tool deployed to Vercel.

**Owner**: Emilio (paid media manager at PLG). Lead-gen for U.S. insurance carriers.

## Tech stack (do not deviate)

- **Next.js 14** App Router, TypeScript
- **Tailwind CSS** (custom theme in `tailwind.config.js`)
- **Supabase** (Postgres + RLS) for snapshots, actions log, history
- **Recharts** for all charts
- **date-fns**, **clsx**, **lucide-react** for utilities
- Deployed to **Vercel** with env vars

## Architecture principles (must preserve)

1. **Meta access token is server-only**. Lives in `process.env.META_ACCESS_TOKEN_*` and is read only inside `lib/meta.ts` which has `import 'server-only'`. Browser never sees it. Every Meta call is proxied through `/api/meta/*` route handlers.

2. **Two Supabase clients**:
   - `supabase` (anon key) — used in client components, READS only, RLS allows `select` only
   - `getSupabaseAdmin()` (service role key) — server-side only, bypasses RLS, used in route handlers for writes

3. **Two-phase action logging**: every write (budget update, pause, resume) inserts a `pending` row into `actions_log` BEFORE calling Meta, then updates it to `success` or `error` AFTER. This lets `/actions` page show what Meta rejected and why.

4. **Budget unit conversion**: Meta API expects daily_budget in minor units (cents for USD). All internal code uses dollars. Convert to cents only at the moment of the API call in `lib/meta.ts`.

5. **Everflow extension contract**: Emilio's browser extension pastes data into a textarea in this format and we must not break it:
   ```
   GURL ATM V4,45.50,12
   DRIVE THRU V2,80.00,18
   __OFFER__,OfferName,123.45,30
   __TOTAL__,123.45
   ```
   `lib/everflow.ts` parses this — do not change the format.

6. **Two Meta accounts supported**: `META_*_1` is required, `META_*_2` is optional. Code in `lib/meta.ts` already handles 1 or 2 accounts. Don't hardcode account counts.

## Design system (must preserve)

Custom warm/editorial aesthetic. All in `tailwind.config.js` + `app/globals.css`:

**Colors** (Tailwind names):
- `cream` #faf8f3 — page background
- `paper` #f5f4ee — secondary background, soft cards
- `ink` #1d1d1b — primary text, dark UI
- `sub` #444441 — secondary text
- `muted` #9b9b95 — tertiary text, labels
- `line` #e5e3da — borders
- `gain` #15803d — green (positive ROI, healthy, scale)
- `loss` #b91c1c — red (negative ROI, pause, broken)
- `warn` #92400e — amber (warning, lander problem)
- `info` #1e40af — blue (info, budget, account labels)

**Fonts**:
- `font-sans` — system-ui (body)
- `font-display` — Fraunces (headings, hero numbers)
- `font-mono` — JetBrains Mono (numbers, code)

**Rules**:
- Use `tabular` class for any numeric display (tabular-nums)
- Numbers use `font-mono` or `font-display` not sans
- Headings use `display` class for letter-spacing tightest
- Animations: only `animate-fade-in`, `animate-slide-up`, `animate-pulse-soft` (defined in tailwind config)
- Never use emojis as primary UI — use them sparingly as accents (✓ ✕ ⏸ ▶ ↺ 📊 📡)
- Buttons use `.btn` + variant: `.btn-primary`, `.btn-ghost`, `.btn-danger`, `.btn-good`
- Cards use `.card` (white bg, rounded, bordered) or `.card-soft` (paper bg)
- Pills use `.pill` + variant: `.pill-on`, `.pill-off`, `.pill-warn`, `.pill-info`, `.pill-loss`

## Code conventions

- **TypeScript strict mode is OFF** (`tsconfig.json`). Use types when natural, don't fight the compiler over `any` on Meta API responses.
- **Server components by default**, client components only when needed (state, hooks, event handlers) — mark with `'use client'`
- **API routes** all have `export const dynamic = 'force-dynamic'` and `export const runtime = 'nodejs'`
- **No bulk operations** in actions — individual 1-button-1-change only (Emilio's explicit preference)
- **Confirmation modals** for any destructive or campaign-level action
- **Toast notifications** for success/error feedback (via `useToast()` hook from `components/Toast.tsx`)
- **Recommendation rules** (in `lib/analytics.ts` `getRec()`):
  - SCALE if ROI ≥ 25% AND CPE ≤ $5
  - PAUSE if ROI ≤ -30% OR (CPE ≥ $10 AND spend ≥ $50)
  - HOLD otherwise
  - Need spend ≥ $20 to evaluate (return 'hold' below that)

## Critical domain knowledge

**Daily campaign lifecycle**: Every day is a NEW campaign running 8am–4pm CST. At end of day, winning adsets are duplicated into a new campaign for the next day. Same creative = different adset_id every day.

**Adset naming**: `{creative_base_name} - {MM/DD}`. Example: `GURL ATM V4 - 05/13`. The base name (`GURL ATM V4`) is what stays constant across days. This is critical for cross-day analytics.

**The key metrics question Emilio asks every day**:
1. Which adsets to scale (high ROI, low CPE)?
2. Which to pause (broken)?
3. When I scale, will CPE hold or explode?
4. Is the ad failing or the lander failing?

**Ad vs lander diagnosis** (thresholds in `lib/thresholds.ts`):
- Healthy: CTR ≥ 1.5% AND CPE ≤ $5
- Lander problem: CTR ≥ 1.5% (ad works) BUT CPE ≥ $10 (lander doesn't convert)
- Ad problem: CTR < 0.8% (ad doesn't attract)
- Both broken: CTR < 0.8% AND CPE ≥ $10
- Too early: spend < $20 (no judgment yet)

## Communication style with Emilio

- Mixed **Spanish/English** is the norm
- Direct, humor-friendly tone
- Prefer concrete examples over abstract explanations
- He wants **complete file replacements, not diffs**, when delivering code
- Make sensible defaults instead of asking — only ask when there's a genuine fork in the road
- Use `ask_user_input_v0` (if available) sparingly, max one or two questions

## Workflow expectations

- **Verify builds**: run `npx tsc --noEmit` and `npx next build` (with placeholder env vars) before declaring "done"
- **Commit history**: not required during dev sessions — Emilio reviews and commits manually
- **File modifications**: when changing a file, show the full new version, not just the diff (unless the file is huge)
- **Tests**: no test suite. Manual verification via build + visual review.

## Env vars (see `.env.example`)

```
META_ACCESS_TOKEN_1, META_ACCOUNT_ID_1, META_ACCOUNT_LABEL_1    # required
META_ACCESS_TOKEN_2, META_ACCOUNT_ID_2, META_ACCOUNT_LABEL_2    # optional
NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY          # client-safe
SUPABASE_SERVICE_ROLE_KEY                                         # server-only
```

For local build verification use placeholder values:
```bash
NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co \
NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder \
SUPABASE_SERVICE_ROLE_KEY=placeholder \
META_ACCESS_TOKEN_1=placeholder \
META_ACCOUNT_ID_1=000 \
META_ACCOUNT_LABEL_1=A \
npx next build
```

## When in doubt

Re-read `v2_BUILD_BRIEF.md` (if present) for the active work item. Otherwise ask Emilio with a concrete proposal — never just open-ended "what do you want?"
