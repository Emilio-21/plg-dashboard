'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { supabaseAnon } from '@/lib/supabase';
import { decodeCreativeName, extractCreativeName } from '@/lib/creatives';
import { fmt, cpe as calcCpe, roi as calcRoi } from '@/lib/analytics';
import {
  analyzeScalingReaction,
  summarizeReactions,
  type ScalingReaction,
  type SnapshotForScaling,
} from '@/lib/scaling';
import TopBar from '@/components/TopBar';
import StatTile from '@/components/StatTile';
import MetricChart, { type MetricChartPoint } from '@/components/MetricChart';
import IntraDayOverlay, { type IntraDayPoint } from '@/components/IntraDayOverlay';
import HourHeatmap, { type HourCell } from '@/components/HourHeatmap';
import ScalingTable from '@/components/ScalingTable';
import RawTable, { type RawColumn } from '@/components/RawTable';

interface DailyRow {
  creative_name: string;
  day: string;            // YYYY-MM-DD
  instances_that_day: number;
  spend: number;
  events: number;
  clicks: number;
  impressions: number;
  revenue: number;
  cpe: number | null;
  roi: number | null;
}

interface SnapshotRow {
  id: number;
  captured_at: string;    // ISO
  entity_id: string;
  entity_name: string | null;
  parent_id: string | null;
  account_label: string;
  status: string | null;
  daily_budget: number | null;
  spend: number | null;
  clicks: number | null;
  impressions: number | null;
  events: number | null;
  revenue: number | null;
  ctr: number | null;
  cpc: number | null;
}

interface BudgetChangeRow {
  id: number;
  changed_at: string;
  adset_id: string;
  adset_name: string | null;
  campaign_id: string | null;
  old_budget: number | null;
  new_budget: number | null;
}

interface SummaryRow {
  creative_name: string;
  instance_count: number;
  days_active: number;
  first_seen: string | null;
  last_seen: string | null;
  total_spend: number;
  total_events: number;
  total_revenue: number;
  avg_cpe: number | null;
  lifetime_roi: number | null;
}

function ymdChicago(iso: string): string {
  // captured_at is timestamptz from PG; use UTC-shifted-to-Chicago for grouping
  const d = new Date(iso);
  // -6h (CST) / -5h (CDT). For dashboards, approximate with America/Chicago via Intl.
  const fmtParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const y = fmtParts.find(p => p.type === 'year')?.value ?? '0000';
  const m = fmtParts.find(p => p.type === 'month')?.value ?? '00';
  const dd = fmtParts.find(p => p.type === 'day')?.value ?? '00';
  return `${y}-${m}-${dd}`;
}

function hourChicagoFractional(iso: string): number {
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(d);
  const h = Number(parts.find(p => p.type === 'hour')?.value ?? '0');
  const m = Number(parts.find(p => p.type === 'minute')?.value ?? '0');
  // Intl returns '24' for midnight in some locales — clamp
  const hh = h === 24 ? 0 : h;
  return hh + m / 60;
}

export default function CreativeDetailPage({ params }: { params: { name: string } }) {
  const decodedName = decodeCreativeName(params.name);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<SummaryRow | null>(null);
  const [daily, setDaily] = useState<DailyRow[]>([]);
  const [snapshots, setSnapshots] = useState<SnapshotRow[]>([]);
  const [budgetChanges, setBudgetChanges] = useState<BudgetChangeRow[]>([]);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      setLoading(true);
      setError(null);

      try {
        const sb = supabaseAnon();

        // 1) summary (one row from view)
        const { data: sumData, error: sumErr } = await sb
          .from('v_creative_summary')
          .select('*')
          .eq('creative_name', decodedName)
          .maybeSingle();
        if (sumErr) throw sumErr;

        // 2) daily aggregates
        const { data: dailyData, error: dailyErr } = await sb
          .from('v_creative_daily')
          .select('*')
          .eq('creative_name', decodedName)
          .order('day', { ascending: true });
        if (dailyErr) throw dailyErr;

        // 3) all adset snapshots for this creative (intra-day curves + scaling windows)
        const { data: snapData, error: snapErr } = await sb
          .from('snapshots')
          .select('id, captured_at, entity_id, entity_name, parent_id, account_label, status, daily_budget, spend, clicks, impressions, events, revenue, ctr, cpc')
          .eq('level', 'adset')
          .eq('creative_name', decodedName)
          .order('captured_at', { ascending: true })
          .limit(5000);
        if (snapErr) throw snapErr;

        // 4) budget_changes — pull all then filter by adset_id ∈ snapshot adset_ids
        const adsetIds = Array.from(new Set((snapData ?? []).map(s => s.entity_id)));
        let bcRows: BudgetChangeRow[] = [];
        if (adsetIds.length > 0) {
          const { data: bcData, error: bcErr } = await sb
            .from('budget_changes')
            .select('id, changed_at, adset_id, adset_name, campaign_id, old_budget, new_budget')
            .in('adset_id', adsetIds)
            .order('changed_at', { ascending: true });
          if (bcErr) throw bcErr;
          bcRows = (bcData ?? []) as BudgetChangeRow[];
        }

        if (cancelled) return;
        setSummary((sumData as SummaryRow | null) ?? null);
        setDaily((dailyData ?? []) as DailyRow[]);
        setSnapshots((snapData ?? []) as SnapshotRow[]);
        setBudgetChanges(bcRows);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [decodedName]);

  // Derived: campaigns touched
  const campaignsTouched = useMemo(() => {
    const set = new Set<string>();
    for (const s of snapshots) {
      if (s.parent_id) set.add(s.parent_id);
    }
    return set.size;
  }, [snapshots]);

  // Derived: scaling reactions per budget_change
  const reactions: ScalingReaction[] = useMemo(() => {
    return budgetChanges.map(bc => {
      const adsetSnaps: SnapshotForScaling[] = snapshots
        .filter(s => s.entity_id === bc.adset_id)
        .map(s => ({
          captured_at: s.captured_at,
          spend: s.spend ?? 0,
          events: s.events ?? 0,
        }));
      return analyzeScalingReaction(
        adsetSnaps,
        bc.changed_at,
        undefined, // use default window
        { old_budget: bc.old_budget, new_budget: bc.new_budget },
      );
    });
  }, [budgetChanges, snapshots]);

  const scalingSummary = useMemo(() => summarizeReactions(reactions), [reactions]);

  // Derived: CPE daily line chart
  const cpeDailyPoints: MetricChartPoint[] = useMemo(() => {
    return daily.map(d => ({
      t: d.day,
      CPE: d.cpe == null ? null : Number(d.cpe),
    }));
  }, [daily]);

  // Derived: intra-day overlay — bin spend & events per hour per day, compute CPE
  const intraDay = useMemo<{ data: IntraDayPoint[]; days: string[] }>(() => {
    // Map: day -> hour(int 0-23) -> {spend, events}
    const byDay = new Map<string, Map<number, { spend: number; events: number }>>();
    for (const s of snapshots) {
      const day = ymdChicago(s.captured_at);
      const hr = Math.floor(hourChicagoFractional(s.captured_at));
      if (!byDay.has(day)) byDay.set(day, new Map());
      const dayMap = byDay.get(day)!;
      if (!dayMap.has(hr)) dayMap.set(hr, { spend: 0, events: 0 });
      // Note: snapshots are cumulative-within-day from Meta. To approximate hourly delta
      // we'd need to take the *last* snapshot per hour, not sum. Simpler: take MAX
      // (cumulative metric → last reading of the hour is the max).
      const cell = dayMap.get(hr)!;
      cell.spend = Math.max(cell.spend, Number(s.spend ?? 0));
      cell.events = Math.max(cell.events, Number(s.events ?? 0));
    }

    // Now convert to per-hour deltas (subtract previous hour's value within the day)
    // and compute CPE per hour.
    const days = Array.from(byDay.keys()).sort(); // ascending
    const dayKeys = days.map(d => d.slice(5)); // 'MM-DD'

    // Build hourly buckets for plotting
    const points: IntraDayPoint[] = [];
    for (let h = 0; h < 24; h++) {
      const row: IntraDayPoint = { hour: h };
      for (let i = 0; i < days.length; i++) {
        const day = days[i];
        const dayKey = dayKeys[i];
        const dayMap = byDay.get(day)!;
        // cumulative spend/events up to AND including hour h
        let lastSpend = 0;
        let lastEvents = 0;
        let prevSpend = 0;
        let prevEvents = 0;
        // Find latest reading at or before hour h
        for (let k = 0; k <= h; k++) {
          if (dayMap.has(k)) {
            const cell = dayMap.get(k)!;
            lastSpend = cell.spend;
            lastEvents = cell.events;
          }
        }
        // For "instantaneous CPE up to this hour", just use cumulative spend / events
        const cpeHere = lastEvents > 0 ? lastSpend / lastEvents : null;
        row[dayKey] = cpeHere;
        prevSpend = lastSpend;
        prevEvents = lastEvents;
      }
      points.push(row);
    }

    return { data: points, days: dayKeys };
  }, [snapshots]);

  // Derived: hour heatmaps (spend, events, revenue) — aggregated across all days
  const hourCells = useMemo<{
    spend: HourCell[];
    events: HourCell[];
    revenue: HourCell[];
  }>(() => {
    // For each (entity_id, day), take MAX values (cumulative), then take HOURLY DELTAS
    // by subtracting prev-hour-max from current-hour-max within the day.
    // Then aggregate by hour across all (entity, day) pairs.
    const byEntityDayHour = new Map<string, Map<number, { spend: number; events: number; revenue: number }>>();
    for (const s of snapshots) {
      const day = ymdChicago(s.captured_at);
      const hr = Math.floor(hourChicagoFractional(s.captured_at));
      const k = `${s.entity_id}|${day}`;
      if (!byEntityDayHour.has(k)) byEntityDayHour.set(k, new Map());
      const m = byEntityDayHour.get(k)!;
      const cur = m.get(hr) ?? { spend: 0, events: 0, revenue: 0 };
      cur.spend = Math.max(cur.spend, Number(s.spend ?? 0));
      cur.events = Math.max(cur.events, Number(s.events ?? 0));
      cur.revenue = Math.max(cur.revenue, Number(s.revenue ?? 0));
      m.set(hr, cur);
    }

    const spendByHour = new Array(24).fill(0);
    const eventsByHour = new Array(24).fill(0);
    const revenueByHour = new Array(24).fill(0);

    for (const [, hourMap] of byEntityDayHour) {
      const hours = Array.from(hourMap.keys()).sort((a, b) => a - b);
      let prevSpend = 0;
      let prevEvents = 0;
      let prevRevenue = 0;
      for (const h of hours) {
        const cur = hourMap.get(h)!;
        const dSpend = Math.max(0, cur.spend - prevSpend);
        const dEvents = Math.max(0, cur.events - prevEvents);
        const dRevenue = Math.max(0, cur.revenue - prevRevenue);
        spendByHour[h] += dSpend;
        eventsByHour[h] += dEvents;
        revenueByHour[h] += dRevenue;
        prevSpend = cur.spend;
        prevEvents = cur.events;
        prevRevenue = cur.revenue;
      }
    }

    const toCells = (arr: number[]): HourCell[] =>
      arr.map((value, hour) => ({ hour, value }));

    return {
      spend: toCells(spendByHour),
      events: toCells(eventsByHour),
      revenue: toCells(revenueByHour),
    };
  }, [snapshots]);

  // Derived: instances table — one row per (creative, day) with EOD stats
  const instances = useMemo(() => {
    return daily.map(d => {
      const scalingThatDay = budgetChanges.filter(bc => ymdChicago(bc.changed_at) === d.day).length;
      const reactionsThatDay = reactions.filter(r => ymdChicago(r.event_at) === d.day);
      const goodCt = reactionsThatDay.filter(r => r.verdict === 'good').length;
      const badCt = reactionsThatDay.filter(r => r.verdict === 'bad').length;
      let verdict = '—';
      if (reactionsThatDay.length > 0) {
        if (badCt > goodCt) verdict = '✗ bad';
        else if (goodCt > 0 && badCt === 0) verdict = '✓ good';
        else verdict = '~ mixed';
      }
      return {
        day: d.day,
        instances: d.instances_that_day,
        spend: Number(d.spend),
        events: Number(d.events),
        revenue: Number(d.revenue),
        cpe: d.cpe == null ? null : Number(d.cpe),
        roi: d.roi == null ? null : Number(d.roi),
        scalingEvents: scalingThatDay,
        verdict,
      };
    });
  }, [daily, budgetChanges, reactions]);

  // Raw table rows
  type RawRow = {
    captured_at: string;
    account_label: string;
    entity_id: string;
    entity_name: string;
    status: string;
    daily_budget: number | null;
    spend: number;
    clicks: number;
    impressions: number;
    ctr: number | null;
    cpc: number | null;
    events: number;
    revenue: number;
    cpe: number | null;
    roi: number | null;
  };
  const rawRows: RawRow[] = useMemo(() => snapshots.map(s => {
    const sp = Number(s.spend ?? 0);
    const ev = Number(s.events ?? 0);
    const rv = Number(s.revenue ?? 0);
    return {
      captured_at: s.captured_at,
      account_label: s.account_label,
      entity_id: s.entity_id,
      entity_name: s.entity_name ?? '',
      status: s.status ?? '',
      daily_budget: s.daily_budget == null ? null : Number(s.daily_budget),
      spend: sp,
      clicks: Number(s.clicks ?? 0),
      impressions: Number(s.impressions ?? 0),
      ctr: s.ctr == null ? null : Number(s.ctr),
      cpc: s.cpc == null ? null : Number(s.cpc),
      events: ev,
      revenue: rv,
      cpe: calcCpe(sp, ev),
      roi: calcRoi(sp, rv),
    };
  }), [snapshots]);

  const rawColumns: RawColumn<RawRow>[] = [
    { key: 'captured_at', label: 'Captured', format: r => <span className="font-mono text-[11px]">{fmt.dateTime(r.captured_at)}</span> },
    { key: 'account_label', label: 'Acct' },
    { key: 'entity_id', label: 'Adset ID', format: r => <span className="font-mono text-[11px]">{r.entity_id}</span> },
    { key: 'entity_name', label: 'Adset name' },
    { key: 'status', label: 'Status' },
    { key: 'daily_budget', label: 'Budget', align: 'right', format: r => r.daily_budget == null ? '—' : fmt.usd(r.daily_budget) },
    { key: 'spend', label: 'Spend', align: 'right', format: r => fmt.usd(r.spend) },
    { key: 'clicks', label: 'Clicks', align: 'right', format: r => fmt.int(r.clicks) },
    { key: 'impressions', label: 'Impr.', align: 'right', format: r => fmt.int(r.impressions) },
    { key: 'ctr', label: 'CTR', align: 'right', format: r => r.ctr == null ? '—' : fmt.pct(r.ctr) },
    { key: 'cpc', label: 'CPC', align: 'right', format: r => r.cpc == null ? '—' : fmt.usd(r.cpc) },
    { key: 'events', label: 'Events', align: 'right', format: r => fmt.int(r.events) },
    { key: 'revenue', label: 'Revenue', align: 'right', format: r => fmt.usd(r.revenue) },
    { key: 'cpe', label: 'CPE', align: 'right', format: r => r.cpe == null ? '—' : fmt.usd(r.cpe) },
    { key: 'roi', label: 'ROI', align: 'right', format: r => r.roi == null ? '—' : fmt.signedPct(r.roi) },
  ];

  const crumbs = [
    { label: 'PLG' },
    { label: 'Creatives', href: '/creatives' },
    { label: decodedName },
  ];

  if (loading) {
    return (
      <>
        <TopBar crumbs={crumbs} />
        <div className="view"><div style={{ padding: 40, color: 'var(--muted)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>Loading creative…</div></div>
      </>
    );
  }
  if (error) {
    return (
      <>
        <TopBar crumbs={crumbs} />
        <div className="view"><div style={{ padding: 40, color: 'var(--red-fg)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>Error: {error}</div></div>
      </>
    );
  }
  if (!summary) {
    return (
      <>
        <TopBar crumbs={crumbs} />
        <div className="view">
          <div className="page-head">
            <div>
              <div className="eyebrow">Creative</div>
              <h1><em>No data yet</em></h1>
              <div className="meta">
                No snapshots found for <strong style={{ color: 'var(--fg-2)' }}>&quot;{decodedName}&quot;</strong>.
              </div>
            </div>
          </div>
          <Link href="/creatives" className="btn">← Back to creatives</Link>
        </div>
      </>
    );
  }

  const totalSpend = Number(summary.total_spend ?? 0);
  const totalRevenue = Number(summary.total_revenue ?? 0);
  const lifetimeCpe = summary.avg_cpe == null ? null : Number(summary.avg_cpe);
  const lifetimeRoi = summary.lifetime_roi == null ? null : Number(summary.lifetime_roi);
  const scalingEventsCount = budgetChanges.length;
  const goodScales = reactions.filter(r => r.verdict === 'good').length;
  const badScales  = reactions.filter(r => r.verdict === 'bad').length;
  const neutScales = reactions.filter(r => r.verdict === 'neutral').length;
  const roiTone: 'pos' | 'neg' | '' = lifetimeRoi == null ? '' : lifetimeRoi >= 0 ? 'pos' : 'neg';

  return (
    <>
      <TopBar crumbs={crumbs} />
      <div className="view">
        <div className="page-head">
          <div>
            <div className="eyebrow">Library · Creative drill-down</div>
            <h1>
              <span className="mono" style={{ fontSize: 32, letterSpacing: '-0.03em' }}>{decodedName}</span>
              <em style={{ marginLeft: 12, fontSize: 26 }}>· lifetime</em>
            </h1>
            <div className="meta">
              <span>{summary.days_active}d active · {summary.instance_count} instances · {campaignsTouched} campaigns</span>
              <span style={{ color: 'var(--dim)' }}>·</span>
              <span>first {summary.first_seen ?? '—'}</span>
              <span style={{ color: 'var(--dim)' }}>·</span>
              <span>last {summary.last_seen ?? '—'}</span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Link href="/creatives" className="btn">← Back</Link>
          </div>
        </div>

        <div className="stat-grid">
          <StatTile label="Days active"      value={String(summary.days_active)} sub={`${summary.instance_count} instances`} />
          <StatTile label="Lifetime spend"   value={fmt.usd(totalSpend)} sub={`${fmt.int(Number(summary.total_events ?? 0))} events`} />
          <StatTile label="Lifetime revenue" value={fmt.usd(totalRevenue)} />
          <StatTile label="Avg CPE"          value={lifetimeCpe == null ? '—' : fmt.usd(lifetimeCpe)} />
          <StatTile label="Lifetime ROI"     value={lifetimeRoi == null ? '—' : fmt.signedPct(lifetimeRoi)} sub={lifetimeRoi != null && lifetimeRoi >= 0 ? 'profit' : 'loss'} tone={roiTone} />
          <StatTile label="Scale events"     value={String(scalingEventsCount)} sub={`${goodScales} good · ${neutScales} neutral · ${badScales} bad`} />
        </div>

        <div className="section-head">
          <h2>Scaling reactions</h2>
          <span className="sub">/ what happened to CPE when budget changed · 2h window</span>
        </div>
        <ScalingTable reactions={reactions} summary={scalingSummary} />

        <div className="divider-row" />

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <div className="chart-wrap">
            <div className="chart-head">
              <h3>CPE daily (EOD close)</h3>
              <div className="legend"><span style={{ color: 'var(--muted)' }}>{daily.length} day{daily.length === 1 ? '' : 's'}</span></div>
            </div>
            {cpeDailyPoints.length > 0 ? (
              <MetricChart data={cpeDailyPoints} series={[{ key: 'CPE', label: 'CPE', color: 'var(--fg)' }]} yFormatter={(v) => fmt.usd(v)} height={220} />
            ) : (
              <div style={{ padding: 24, color: 'var(--muted)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>No daily data yet</div>
            )}
          </div>
          <div className="chart-wrap">
            <div className="chart-head">
              <h3>CPE intra-day overlay</h3>
              <div className="legend"><span style={{ color: 'var(--muted)' }}>most recent brightest</span></div>
            </div>
            {intraDay.days.length > 0 ? (
              <IntraDayOverlay data={intraDay.data} days={intraDay.days} yFormatter={(v) => fmt.usd(v)} yLabel="CPE" height={220} />
            ) : (
              <div style={{ padding: 24, color: 'var(--muted)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>No intra-day data yet</div>
            )}
          </div>
        </div>

        <div className="section-head">
          <h2>Hour-of-day heatmaps</h2>
          <span className="sub">/ when this creative actually performs</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>
          <HourHeatmap data={hourCells.spend}   label="Spend"   accent="blue"   format={(v) => fmt.usd(v)} />
          <HourHeatmap data={hourCells.events}  label="Events"  accent="green"  format={(v) => fmt.int(v)} />
          <HourHeatmap data={hourCells.revenue} label="Revenue" accent="yellow" format={(v) => fmt.usd(v)} />
        </div>

        <div className="section-head">
          <h2>Daily instances</h2>
          <span className="sub">/ end-of-day aggregates per day</span>
        </div>
        <div className="card" style={{ overflow: 'auto' }}>
          <table className="tbl">
            <thead>
              <tr>
                <th>Day</th>
                <th className="num">Instances</th>
                <th className="num">Spend</th>
                <th className="num">Events</th>
                <th className="num">Revenue</th>
                <th className="num">CPE</th>
                <th className="num">ROI</th>
                <th className="num">Scaling</th>
                <th className="num">Verdict</th>
              </tr>
            </thead>
            <tbody>
              {instances.length === 0 ? (
                <tr><td colSpan={9} style={{ textAlign: 'center', color: 'var(--muted)', padding: 24 }}>No daily data</td></tr>
              ) : instances.slice().reverse().map((row, i) => (
                <tr key={i}>
                  <td>{row.day}</td>
                  <td className="num">{row.instances}</td>
                  <td className="num">{fmt.usd(row.spend)}</td>
                  <td className="num">{fmt.int(row.events)}</td>
                  <td className="num">{fmt.usd(row.revenue)}</td>
                  <td className="num">{row.cpe == null ? '—' : fmt.usd(row.cpe)}</td>
                  <td className={`num ${row.roi != null ? (row.roi >= 0 ? 'pos' : 'neg') : ''}`}>{row.roi == null ? '—' : fmt.signedPct(row.roi)}</td>
                  <td className="num">{row.scalingEvents > 0 ? row.scalingEvents : '—'}</td>
                  <td className="num" style={{ color: row.verdict.startsWith('✓') ? 'var(--green-fg)' : row.verdict.startsWith('✗') ? 'var(--red-fg)' : 'var(--muted)' }}>
                    {row.verdict}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="section-head">
          <h2>Raw snapshots</h2>
          <span className="sub">/ export-ready · CSV download</span>
        </div>
        <RawTable
          rows={rawRows as unknown as Record<string, unknown>[]}
          columns={rawColumns as unknown as RawColumn<Record<string, unknown>>[]}
          csvFilename={`creative-${decodedName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-snapshots.csv`}
        />
      </div>
    </>
  );
}
