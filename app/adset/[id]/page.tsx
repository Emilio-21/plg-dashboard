'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { supabaseAnon } from '@/lib/supabase';
import { extractCreativeName, encodeCreativeName } from '@/lib/creatives';
import { diagnose } from '@/lib/diagnosis';
import {
  fmt,
  cpe as calcCpe,
  roi as calcRoi,
  detectScalingEvents,
  getRec,
} from '@/lib/analytics';
import TopBar from '@/components/TopBar';
import StatTile from '@/components/StatTile';
import MetricChart, { type MetricChartPoint, type MetricChartEvent } from '@/components/MetricChart';
import DiagnosisBadge from '@/components/DiagnosisBadge';
import BudgetEditor from '@/components/BudgetEditor';
import RawTable, { type RawColumn } from '@/components/RawTable';
import PowerToggle from '@/components/PowerToggle';
import RecBlock from '@/components/RecBlock';

interface SnapshotRow {
  id: number;
  captured_at: string;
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
  old_budget: number | null;
  new_budget: number | null;
}

interface ActionRow {
  id: number;
  created_at: string;
  updated_at: string;
  entity_id: string;
  entity_name: string | null;
  action_type: string;
  status: string;
  error_message: string | null;
  payload: Record<string, unknown> | null;
}

function timeHM(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}

export default function AdsetDetailPage({ params }: { params: { id: string } }) {
  const adsetId = params.id;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [snapshots, setSnapshots] = useState<SnapshotRow[]>([]);
  const [budgetChanges, setBudgetChanges] = useState<BudgetChangeRow[]>([]);
  const [actions, setActions] = useState<ActionRow[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const sb = supabaseAnon();

        const { data: snapData, error: snapErr } = await sb
          .from('snapshots')
          .select('id, captured_at, entity_id, entity_name, parent_id, account_label, status, daily_budget, spend, clicks, impressions, events, revenue, ctr, cpc')
          .eq('level', 'adset')
          .eq('entity_id', adsetId)
          .order('captured_at', { ascending: true })
          .limit(2000);
        if (snapErr) throw snapErr;

        const { data: bcData, error: bcErr } = await sb
          .from('budget_changes')
          .select('id, changed_at, adset_id, adset_name, old_budget, new_budget')
          .eq('adset_id', adsetId)
          .order('changed_at', { ascending: true });
        if (bcErr) throw bcErr;

        const { data: actData, error: actErr } = await sb
          .from('actions_log')
          .select('id, created_at, updated_at, entity_id, entity_name, action_type, status, error_message, payload')
          .eq('entity_id', adsetId)
          .order('created_at', { ascending: false })
          .limit(100);
        if (actErr) throw actErr;

        if (cancelled) return;
        setSnapshots((snapData ?? []) as SnapshotRow[]);
        setBudgetChanges((bcData ?? []) as BudgetChangeRow[]);
        setActions((actData ?? []) as ActionRow[]);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [adsetId]);

  // Latest snapshot = "current state"
  const latest = snapshots.length > 0 ? snapshots[snapshots.length - 1] : null;

  // Derived: name + creative
  const adsetName = latest?.entity_name ?? snapshots[0]?.entity_name ?? '';
  const campaignId = latest?.parent_id ?? snapshots[0]?.parent_id ?? '';
  const accountLabel = latest?.account_label ?? snapshots[0]?.account_label ?? 'A';
  const creativeName = extractCreativeName(adsetName);
  const creativeUrl = `/creatives/${encodeCreativeName(creativeName)}`;

  // Cumulative metrics → use the latest reading
  const latestSpend = Number(latest?.spend ?? 0);
  const latestEvents = Number(latest?.events ?? 0);
  const latestRevenue = Number(latest?.revenue ?? 0);
  const latestClicks = Number(latest?.clicks ?? 0);
  const latestImpressions = Number(latest?.impressions ?? 0);
  const latestCtr = latest?.ctr == null ? null : Number(latest.ctr);
  const latestCpe = calcCpe(latestSpend, latestEvents);
  const latestRoi = calcRoi(latestSpend, latestRevenue);

  const dx = useMemo(() => diagnose({
    status: latest?.status ?? null,
    spend: latestSpend,
    ctr: latestCtr,
    cpe: latestCpe,
    events: latestEvents,
  }), [latest?.status, latestSpend, latestCtr, latestCpe, latestEvents]);

  const rec = useMemo(() => getRec({
    status: latest?.status ?? null,
    spend: latestSpend,
    cpe: latestCpe,
    roi: latestRoi,
  }), [latest?.status, latestSpend, latestCpe, latestRoi]);

  // Chart data — convert cumulative spend/events into per-snapshot CPE
  const chartPoints: MetricChartPoint[] = useMemo(() => snapshots.map(s => {
    const sp = Number(s.spend ?? 0);
    const ev = Number(s.events ?? 0);
    return {
      t: s.captured_at,
      Spend: sp,
      Events: ev,
      CPE: ev > 0 ? sp / ev : null,
    };
  }), [snapshots]);

  // Scaling event markers
  const scalingMarkers: MetricChartEvent[] = useMemo(() => {
    return detectScalingEvents(budgetChanges).map(ev => ({
      at: ev.at,
      label: `Δ ${ev.label}`,
      color: '#92400e',
    }));
  }, [budgetChanges]);

  // Action event markers
  const actionMarkers: MetricChartEvent[] = useMemo(() => {
    return actions
      .filter(a => a.status === 'success')
      .map(a => ({
        at: a.updated_at,
        label: a.action_type,
        color: '#1e40af',
      }));
  }, [actions]);

  // Raw table
  type RawRow = {
    captured_at: string;
    status: string;
    daily_budget: number | null;
    spend: number;
    clicks: number;
    impressions: number;
    ctr: number | null;
    events: number;
    revenue: number;
    cpe: number | null;
    roi: number | null;
  };
  const rawRows: RawRow[] = snapshots.map(s => {
    const sp = Number(s.spend ?? 0);
    const ev = Number(s.events ?? 0);
    const rv = Number(s.revenue ?? 0);
    return {
      captured_at: s.captured_at,
      status: s.status ?? '',
      daily_budget: s.daily_budget == null ? null : Number(s.daily_budget),
      spend: sp,
      clicks: Number(s.clicks ?? 0),
      impressions: Number(s.impressions ?? 0),
      ctr: s.ctr == null ? null : Number(s.ctr),
      events: ev,
      revenue: rv,
      cpe: calcCpe(sp, ev),
      roi: calcRoi(sp, rv),
    };
  });

  const rawColumns: RawColumn<RawRow>[] = [
    { key: 'captured_at', label: 'Time', format: r => <span className="font-mono text-[11px]">{fmt.dateTime(r.captured_at)}</span> },
    { key: 'status', label: 'Status' },
    { key: 'daily_budget', label: 'Budget', align: 'right', format: r => r.daily_budget == null ? '—' : fmt.usd(r.daily_budget) },
    { key: 'spend', label: 'Spend', align: 'right', format: r => fmt.usd(r.spend) },
    { key: 'clicks', label: 'Clicks', align: 'right', format: r => fmt.int(r.clicks) },
    { key: 'impressions', label: 'Impr.', align: 'right', format: r => fmt.int(r.impressions) },
    { key: 'ctr', label: 'CTR', align: 'right', format: r => r.ctr == null ? '—' : fmt.pct(r.ctr) },
    { key: 'events', label: 'Events', align: 'right', format: r => fmt.int(r.events) },
    { key: 'revenue', label: 'Revenue', align: 'right', format: r => fmt.usd(r.revenue) },
    { key: 'cpe', label: 'CPE', align: 'right', format: r => r.cpe == null ? '—' : fmt.usd(r.cpe) },
    { key: 'roi', label: 'ROI', align: 'right', format: r => r.roi == null ? '—' : fmt.signedPct(r.roi) },
  ];

  const crumbs = [
    { label: 'PLG' },
    { label: 'Live', href: '/' },
    { label: adsetName || `Adset ${adsetId}` },
  ];

  if (loading) {
    return (
      <>
        <TopBar crumbs={crumbs} />
        <div className="view"><div style={{ padding: 40, color: 'var(--muted)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>Loading adset…</div></div>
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
  if (snapshots.length === 0) {
    return (
      <>
        <TopBar crumbs={crumbs} />
        <div className="view">
          <div className="page-head">
            <div>
              <div className="eyebrow">Adset</div>
              <h1><em>No data</em></h1>
              <div className="meta">No snapshots for <strong style={{ color: 'var(--fg-2)' }}>{adsetId}</strong>.</div>
            </div>
          </div>
          <Link href="/" className="btn">← Back to Live</Link>
        </div>
      </>
    );
  }

  return (
    <>
      <TopBar crumbs={crumbs} />
      <div className="view">
        <div className="page-head">
          <div>
            <div className="eyebrow">Adset · today</div>
            <h1>
              <span className="mono" style={{ fontSize: 28, letterSpacing: '-0.03em' }}>{adsetName || `Adset ${adsetId}`}</span>
            </h1>
            <div className="meta">
              <DiagnosisBadge diagnosis={dx} />
              <span style={{ color: 'var(--dim)' }}>·</span>
              <span>account {accountLabel}</span>
              <span style={{ color: 'var(--dim)' }}>·</span>
              <span>id {adsetId}</span>
              {creativeName && (
                <>
                  <span style={{ color: 'var(--dim)' }}>·</span>
                  <Link href={creativeUrl} style={{ color: 'var(--blue-fg)' }}>
                    Lifetime: &quot;{creativeName}&quot; →
                  </Link>
                </>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <RecBlock rec={rec} />
            <PowerToggle
              accountLabel={accountLabel}
              adsetId={adsetId}
              adsetName={adsetName || adsetId}
              status={latest?.status}
            />
            {latest && latest.daily_budget != null && (
              <div style={{ textAlign: 'right' }}>
                <div className="label-eyebrow" style={{ marginBottom: 4 }}>Budget / day</div>
                <BudgetEditor
                  accountLabel={accountLabel}
                  adsetId={adsetId}
                  adsetName={adsetName || adsetId}
                  currentBudget={Number(latest.daily_budget)}
                />
              </div>
            )}
          </div>
        </div>

        <div className="stat-grid">
          <StatTile label="Spend"   value={fmt.usd(latestSpend)} />
          <StatTile label="Events"  value={fmt.int(latestEvents)} sub={`${fmt.int(latestClicks)} clicks`} />
          <StatTile label="Revenue" value={fmt.usd(latestRevenue)} />
          <StatTile label="CTR"     value={latestCtr == null ? '—' : fmt.pct(latestCtr)} sub={`${fmt.int(latestImpressions)} impr.`} />
          <StatTile label="CPE"     value={latestCpe == null ? '—' : fmt.usd(latestCpe)} />
          <StatTile label="ROI"     value={latestRoi == null ? '—' : fmt.signedPct(latestRoi)} sub={latestRoi != null && latestRoi >= 0 ? 'profit' : 'loss'} tone={latestRoi == null ? '' : latestRoi >= 0 ? 'pos' : 'neg'} />
        </div>

        <div className="section-head">
          <h2>CPE over time</h2>
          <span className="sub">/ {snapshots.length} snapshots · {scalingMarkers.length} scaling · {actionMarkers.length} actions</span>
        </div>
        <div className="chart-wrap">
          <MetricChart
            data={chartPoints}
            series={[{ key: 'CPE', label: 'CPE', color: 'var(--fg)' }]}
            scalingEvents={scalingMarkers}
            actionEvents={actionMarkers}
            yFormatter={(v) => fmt.usd(v)}
            xFormatter={(v) => timeHM(v)}
            height={260}
          />
        </div>

        <div className="section-head">
          <h2>Spend &amp; events (cumulative)</h2>
        </div>
        <div className="chart-wrap">
          <MetricChart
            data={chartPoints}
            series={[
              { key: 'Spend', label: 'Spend', color: 'var(--fg)' },
              { key: 'Events', label: 'Events', color: 'var(--blue-fg)' },
            ]}
            scalingEvents={scalingMarkers}
            actionEvents={actionMarkers}
            xFormatter={(v) => timeHM(v)}
            height={220}
          />
        </div>

        {budgetChanges.length > 0 && (
          <>
            <div className="section-head"><h2>Budget changes</h2></div>
            <div className="card" style={{ overflow: 'hidden' }}>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th className="num">From</th>
                    <th className="num">To</th>
                    <th className="num">Δ</th>
                  </tr>
                </thead>
                <tbody>
                  {budgetChanges.slice().reverse().map(bc => {
                    const o = bc.old_budget == null ? null : Number(bc.old_budget);
                    const n = bc.new_budget == null ? null : Number(bc.new_budget);
                    const dPct = (o != null && n != null && o > 0) ? ((n - o) / o) * 100 : null;
                    return (
                      <tr key={bc.id}>
                        <td>{fmt.dateTime(bc.changed_at)}</td>
                        <td className="num">{o == null ? '—' : fmt.usd(o)}</td>
                        <td className="num">{n == null ? '—' : fmt.usd(n)}</td>
                        <td className={`num ${dPct != null && dPct >= 0 ? 'pos' : 'neg'}`}>
                          {dPct == null ? '—' : `${dPct >= 0 ? '+' : ''}${dPct.toFixed(0)}%`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {actions.length > 0 && (
          <>
            <div className="section-head"><h2>Recent actions</h2></div>
            <div className="card" style={{ overflow: 'hidden' }}>
              <table className="tbl">
                <thead>
                  <tr><th>Time</th><th>Action</th><th>Status</th><th>Note</th></tr>
                </thead>
                <tbody>
                  {actions.map(a => (
                    <tr key={a.id}>
                      <td>{fmt.dateTime(a.updated_at)}</td>
                      <td className="mono">{a.action_type}</td>
                      <td style={{ color: a.status === 'success' ? 'var(--green-fg)' : a.status === 'error' ? 'var(--red-fg)' : 'var(--muted)' }}>
                        {a.status}
                      </td>
                      <td className="mono" style={{ fontSize: 11, color: 'var(--muted)', maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {a.error_message || (a.payload ? JSON.stringify(a.payload) : '—')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div className="section-head"><h2>Raw snapshots</h2></div>
        <RawTable
          rows={rawRows as unknown as Record<string, unknown>[]}
          columns={rawColumns as unknown as RawColumn<Record<string, unknown>>[]}
          csvFilename={`adset-${adsetId}-snapshots.csv`}
        />
      </div>
    </>
  );
}
