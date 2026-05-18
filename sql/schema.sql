-- ============================================================================
-- PLG Dashboard v2 schema
-- DROP & REPLACE — no important data yet
-- ============================================================================

-- Clean slate
drop view if exists v_recent_actions   cascade;
drop view if exists v_hourly_snapshots cascade;
drop view if exists v_latest_snapshot  cascade;
drop view if exists v_creative_daily   cascade;
drop view if exists v_creative_summary cascade;
drop table if exists actions_log cascade;
drop table if exists budget_changes cascade;
drop table if exists refresh_sessions cascade;
drop table if exists snapshots cascade;

-- ----------------------------------------------------------------------------
-- refresh_sessions
-- one row per dashboard refresh; everything is tied to a session_id
-- ----------------------------------------------------------------------------
create table refresh_sessions (
  id            uuid primary key default gen_random_uuid(),
  captured_at   timestamptz not null default now(),
  account_label text not null,                -- 'A' | 'B'
  account_id    text not null,                -- Meta act_id
  date_preset   text,                         -- 'today','yesterday','last_7d',...
  date_start    date,
  date_end      date,
  source        text not null default 'manual', -- 'manual'|'cron'|'webhook'
  notes         text
);
create index idx_refresh_sessions_captured on refresh_sessions (captured_at desc);

-- ----------------------------------------------------------------------------
-- snapshots
-- one row per (entity, captured_at). Holds the metric values at that moment.
-- level: 'account' | 'campaign' | 'adset'
-- creative_name: NEW in v2. Populated for level='adset' rows via
--                extractCreativeName(entity_name) on the server.
-- ----------------------------------------------------------------------------
create table snapshots (
  id              bigserial primary key,
  session_id      uuid not null references refresh_sessions(id) on delete cascade,
  captured_at     timestamptz not null default now(),
  account_label   text not null,
  level           text not null check (level in ('account','campaign','adset')),
  entity_id       text not null,
  entity_name     text,
  parent_id       text,                       -- for adset: campaign_id; for campaign: account_id
  creative_name   text,                       -- NEW: base name without date suffix (adset rows only)
  status          text,                       -- 'ACTIVE','PAUSED','ARCHIVED',...
  daily_budget    numeric(12,2),              -- dollars (not cents)
  spend           numeric(14,4) default 0,
  impressions     bigint default 0,
  clicks          bigint default 0,
  ctr            numeric(8,4),                -- percentage (e.g. 1.85)
  cpc            numeric(10,4),
  cpm            numeric(10,4),
  -- Everflow-matched columns:
  events          int default 0,
  revenue         numeric(14,4) default 0,
  raw             jsonb                       -- full Meta payload row
);
create index idx_snap_session         on snapshots (session_id);
create index idx_snap_entity_time     on snapshots (entity_id, captured_at desc);
create index idx_snap_level_time      on snapshots (level, captured_at desc);
create index idx_snap_account_time    on snapshots (account_label, captured_at desc);
create index idx_snap_creative_time   on snapshots (creative_name, captured_at desc);

-- ----------------------------------------------------------------------------
-- budget_changes
-- one row per budget mutation, captured both before & after.
-- Used to detect "scaling events" and compute post-change reaction.
-- ----------------------------------------------------------------------------
create table budget_changes (
  id            bigserial primary key,
  changed_at    timestamptz not null default now(),
  account_label text not null,
  adset_id      text not null,
  adset_name    text,
  campaign_id   text,
  old_budget    numeric(12,2),
  new_budget    numeric(12,2),
  source        text not null default 'dashboard',  -- 'dashboard'|'manual'|'rule'
  user_note     text
);
create index idx_budget_changes_adset on budget_changes (adset_id, changed_at desc);
create index idx_budget_changes_time  on budget_changes (changed_at desc);

-- ----------------------------------------------------------------------------
-- actions_log
-- two-phase log of every action the dashboard triggers.
-- phase: 'pending' → 'success'/'error'
-- ----------------------------------------------------------------------------
create table actions_log (
  id            bigserial primary key,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  account_label text not null,
  level         text not null check (level in ('adset','campaign')),
  entity_id     text not null,
  entity_name   text,
  action_type   text not null,                -- 'set_budget'|'pause'|'resume'|...
  payload       jsonb,
  status        text not null default 'pending' check (status in ('pending','success','error')),
  error_message text,
  result        jsonb
);
create index idx_actions_log_entity on actions_log (entity_id, created_at desc);
create index idx_actions_log_time   on actions_log (created_at desc);
create index idx_actions_log_status on actions_log (status, created_at desc);

-- trigger to keep updated_at fresh
create or replace function set_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_actions_log_updated on actions_log;
create trigger trg_actions_log_updated
  before update on actions_log
  for each row execute function set_updated_at();

-- ============================================================================
-- VIEWS
-- ============================================================================

-- v_creative_summary
-- One row per creative_name. Lifetime aggregates across all adset instances.
-- Source: latest snapshot per (adset_id, day) so we approximate EOD numbers
-- without double-counting intra-day snapshots.
create or replace view v_creative_summary as
with eod as (
  -- pick the last snapshot of each adset per day (latest captured_at)
  select distinct on (s.entity_id, (s.captured_at at time zone 'America/Chicago')::date)
    s.entity_id,
    (s.captured_at at time zone 'America/Chicago')::date as day,
    s.creative_name,
    s.spend,
    s.clicks,
    s.impressions,
    s.events,
    s.revenue,
    s.captured_at,
    s.account_label
  from snapshots s
  where s.level = 'adset'
    and s.creative_name is not null
    and s.creative_name <> ''
  order by s.entity_id, (s.captured_at at time zone 'America/Chicago')::date, s.captured_at desc
)
select
  creative_name,
  count(distinct entity_id)::int               as instance_count,
  count(distinct day)::int                     as days_active,
  min(day)                                     as first_seen,
  max(day)                                     as last_seen,
  sum(spend)::numeric(14,4)                    as total_spend,
  sum(events)::bigint                          as total_events,
  sum(clicks)::bigint                          as total_clicks,
  sum(impressions)::bigint                     as total_impressions,
  sum(revenue)::numeric(14,4)                  as total_revenue,
  case when sum(events) > 0
       then (sum(spend) / sum(events))::numeric(14,4)
       else null end                           as avg_cpe,
  case when sum(spend) > 0
       then ((sum(revenue) - sum(spend)) / sum(spend) * 100)::numeric(10,2)
       else null end                           as lifetime_roi,
  (select count(*) from snapshots s2
     where s2.creative_name = eod.creative_name) as snapshot_count
from eod
group by creative_name;

-- v_creative_daily
-- One row per (creative_name, day). Aggregates across all instances that day.
create or replace view v_creative_daily as
with eod as (
  select distinct on (s.entity_id, (s.captured_at at time zone 'America/Chicago')::date)
    s.entity_id,
    (s.captured_at at time zone 'America/Chicago')::date as day,
    s.creative_name,
    s.spend, s.clicks, s.impressions, s.events, s.revenue,
    s.account_label
  from snapshots s
  where s.level = 'adset'
    and s.creative_name is not null
    and s.creative_name <> ''
  order by s.entity_id, (s.captured_at at time zone 'America/Chicago')::date, s.captured_at desc
)
select
  creative_name,
  day,
  count(distinct entity_id)::int   as instances_that_day,
  sum(spend)::numeric(14,4)        as spend,
  sum(events)::bigint              as events,
  sum(clicks)::bigint              as clicks,
  sum(impressions)::bigint         as impressions,
  sum(revenue)::numeric(14,4)      as revenue,
  case when sum(events) > 0
       then (sum(spend) / sum(events))::numeric(14,4)
       else null end                as cpe,
  case when sum(spend) > 0
       then ((sum(revenue) - sum(spend)) / sum(spend) * 100)::numeric(10,2)
       else null end                as roi
from eod
group by creative_name, day
order by creative_name, day desc;

-- ----------------------------------------------------------------------------
-- last() aggregate — picks the last non-null value by sort order.
-- Preserved from v1 for ad-hoc queries (e.g. last spend per adset per day).
-- ----------------------------------------------------------------------------
create or replace function public.last_agg(anyelement, anyelement)
returns anyelement language sql immutable strict as $$
  select $2;
$$;

drop aggregate if exists public.last(anyelement);
create aggregate public.last(anyelement) (
  sfunc    = public.last_agg,
  stype    = anyelement
);

-- ----------------------------------------------------------------------------
-- v_latest_snapshot — most recent snapshot per entity_id.
-- Drives the Live page's "current state" view.
-- ----------------------------------------------------------------------------
create or replace view v_latest_snapshot as
select distinct on (entity_id)
  *
from snapshots
order by entity_id, captured_at desc;

-- ----------------------------------------------------------------------------
-- v_hourly_snapshots — last snapshot per (entity_id, hour bucket).
-- Used for hour-of-day charts and intra-day overlays.
-- ----------------------------------------------------------------------------
create or replace view v_hourly_snapshots as
select distinct on (entity_id, date_trunc('hour', captured_at))
  date_trunc('hour', captured_at) as hour,
  *
from snapshots
order by entity_id, date_trunc('hour', captured_at), captured_at desc;

-- ----------------------------------------------------------------------------
-- v_recent_actions — last 200 actions joined with their entity name.
-- Drives the /actions page.
-- ----------------------------------------------------------------------------
create or replace view v_recent_actions as
select
  a.id, a.created_at, a.updated_at, a.account_label, a.level,
  a.entity_id, a.entity_name, a.action_type, a.payload,
  a.status, a.error_message, a.result
from actions_log a
order by a.created_at desc
limit 200;

-- ============================================================================
-- RLS
-- anon: read-only on snapshots, refresh_sessions, budget_changes, actions_log
-- service-role: bypasses RLS (used by API routes)
-- ============================================================================
alter table snapshots         enable row level security;
alter table refresh_sessions  enable row level security;
alter table budget_changes    enable row level security;
alter table actions_log       enable row level security;

drop policy if exists anon_read_snapshots on snapshots;
drop policy if exists anon_read_refresh   on refresh_sessions;
drop policy if exists anon_read_budgets   on budget_changes;
drop policy if exists anon_read_actions   on actions_log;

create policy anon_read_snapshots on snapshots
  for select to anon using (true);
create policy anon_read_refresh   on refresh_sessions
  for select to anon using (true);
create policy anon_read_budgets   on budget_changes
  for select to anon using (true);
create policy anon_read_actions   on actions_log
  for select to anon using (true);

-- service_role can do anything (default — no policy needed when bypass is on)

-- Done.
