'use client';

import { useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw, Save, Sparkles } from 'lucide-react';
import TopBar from '@/components/TopBar';
import CampaignCard from '@/components/CampaignCard';
import EverflowPanel from '@/components/EverflowPanel';
import FilterPills from '@/components/FilterPills';
import KpiTile, { type KpiData } from '@/components/KpiTile';
import { useToast } from '@/components/Toast';
import { matchEverflowToAdsets, type EverflowParseResult } from '@/lib/everflow';
import { diagnose, summarizeDiagnoses, type DiagnosisStatus } from '@/lib/diagnosis';
import { cpe as calcCpe, fmt } from '@/lib/analytics';
import { cpeTone, roiTone } from '@/lib/thresholds';
import type { AdsetRowData } from '@/components/AdsetRow';

interface MetaInsightsRow {
  account_id?: string; campaign_id?: string; campaign_name?: string;
  adset_id?: string; adset_name?: string;
  impressions?: string | number; clicks?: string | number; spend?: string | number;
  ctr?: string | number; cpc?: string | number;
  status?: string; effective_status?: string;
  daily_budget?: number | null; lifetime_budget?: number | null;
}
interface AccountBlock { account_label: string; rows: MetaInsightsRow[]; }

type RangePreset = 'today' | 'yesterday' | 'last_3d' | 'last_7d' | 'last_14d' | 'last_30d' | 'maximum';
const RANGE_LABELS: Record<RangePreset, string> = {
  today: 'Today', yesterday: 'Yesterday',
  last_3d: 'Last 3d', last_7d: 'Last 7d',
  last_14d: 'Last 14d', last_30d: 'Last 30d',
  maximum: 'Maximum',
};

function n(v: string | number | undefined): number {
  if (v == null) return 0;
  const x = typeof v === 'string' ? Number(v) : v;
  return Number.isFinite(x) ? x : 0;
}

export default function LivePage() {
  const { toast } = useToast();
  const [range, setRange] = useState<RangePreset>('today');
  const [diagFilter, setDiagFilter] = useState<DiagnosisStatus | 'all'>('all');
  const [accounts, setAccounts] = useState<AccountBlock[]>([]);
  const [everflow, setEverflow] = useState<EverflowParseResult>({ offer: null, totalRevenue: 0, totalEvents: 0, rows: [] });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<string | null>(null);

  const loadInsights = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('date_preset', range);
      params.set('level', 'adset');
      const res = await fetch(`/api/meta/insights?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to load insights');
      setAccounts(data.accounts || []);
      setLastRefresh(new Date().toISOString());
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Failed to load', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadInsights(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [range]);

  const allAdsetRows: AdsetRowData[] = useMemo(() => {
    const out: AdsetRowData[] = [];
    for (const blk of accounts) {
      const adInput = blk.rows
        .filter(r => r.adset_id && r.adset_name)
        .map(r => ({ adset_id: r.adset_id as string, adset_name: r.adset_name as string }));
      const { matched } = matchEverflowToAdsets(everflow, adInput);
      const ef: Record<string, { events: number; revenue: number }> = {};
      for (const m of matched) ef[m.adsetId] = { events: m.events, revenue: m.revenue };
      for (const r of blk.rows) {
        if (!r.adset_id) continue;
        const m = ef[r.adset_id] || { events: 0, revenue: 0 };
        out.push({
          account_label: blk.account_label,
          adset_id: r.adset_id,
          adset_name: r.adset_name || '',
          campaign_id: r.campaign_id,
          status: r.effective_status || r.status || 'ACTIVE',
          daily_budget: r.daily_budget ?? null,
          spend: n(r.spend),
          impressions: n(r.impressions),
          clicks: n(r.clicks),
          ctr: n(r.ctr),
          cpc: n(r.cpc),
          events: m.events,
          revenue: m.revenue,
        });
      }
    }
    return out;
  }, [accounts, everflow]);

  const campaignCards = useMemo(() => {
    const byCampaign: Record<string, {
      campaign_id: string; campaign_name: string; account_label: string; adsets: AdsetRowData[];
    }> = {};
    const filtered = allAdsetRows.filter(r => {
      if (diagFilter === 'all') return true;
      const cpe = calcCpe(r.spend, r.events);
      const dx = diagnose({ status: r.status, spend: r.spend ?? 0, ctr: r.ctr, cpe, events: r.events });
      return dx.status === diagFilter;
    });
    const nameMap: Record<string, string> = {};
    for (const blk of accounts) for (const r of blk.rows) if (r.campaign_id && r.campaign_name) nameMap[r.campaign_id] = r.campaign_name;
    for (const r of filtered) {
      const cid = r.campaign_id || 'unknown';
      if (!byCampaign[cid]) {
        byCampaign[cid] = {
          campaign_id: cid,
          campaign_name: nameMap[cid] || '(unknown campaign)',
          account_label: r.account_label,
          adsets: [],
        };
      }
      byCampaign[cid].adsets.push(r);
    }
    return Object.values(byCampaign).sort((a, b) =>
      b.adsets.reduce((s, x) => s + (x.spend ?? 0), 0) -
      a.adsets.reduce((s, x) => s + (x.spend ?? 0), 0),
    );
  }, [allAdsetRows, accounts, diagFilter]);

  const totals = useMemo(() => {
    const acc = allAdsetRows.reduce((a, r) => {
      a.spend       += r.spend ?? 0;
      a.events      += r.events ?? 0;
      a.revenue     += r.revenue ?? 0;
      a.clicks      += r.clicks ?? 0;
      a.impressions += r.impressions ?? 0;
      return a;
    }, { spend: 0, events: 0, revenue: 0, clicks: 0, impressions: 0 });
    if (everflow.totalRevenue > acc.revenue) acc.revenue = everflow.totalRevenue;
    if (everflow.totalEvents  > acc.events)  acc.events  = everflow.totalEvents;
    return acc;
  }, [allAdsetRows, everflow]);

  const cpeVal = totals.events > 0 ? totals.spend / totals.events : null;
  const roiVal = totals.spend > 0 ? ((totals.revenue - totals.spend) / totals.spend) * 100 : null;
  const ctrVal = totals.impressions > 0 ? (totals.clicks / totals.impressions) * 100 : null;
  const cpcVal = totals.clicks > 0 ? totals.spend / totals.clicks : null;
  const profitVal = totals.revenue - totals.spend;

  const diagSummary = useMemo(() => summarizeDiagnoses(allAdsetRows.map(r => ({
    status: r.status, spend: r.spend ?? 0, ctr: r.ctr, cpe: calcCpe(r.spend, r.events), events: r.events,
  }))), [allAdsetRows]);

  const filterCounts = { all: allAdsetRows.length, ...diagSummary };

  const kpis: KpiData[] = [
    { key: 'spend',   label: 'Spend',   value: fmt.usd(totals.spend),        delta: null, lowerIsBetter: true },
    { key: 'revenue', label: 'Revenue', value: fmt.usd(totals.revenue),      delta: null },
    { key: 'profit',  label: 'Profit',  value: `${profitVal < 0 ? '-' : ''}${fmt.usd(Math.abs(profitVal))}`, delta: null, tone: profitVal > 0 ? 'pos' : profitVal < 0 ? 'neg' : 'dim' },
    { key: 'roi',     label: 'ROI',     value: fmt.signedPct(roiVal),        delta: null, tone: roiTone(roiVal) },
    { key: 'events',  label: 'Events',  value: fmt.int(totals.events),       delta: null },
    { key: 'cpe',     label: 'CPE',     value: fmt.usd(cpeVal),              delta: null, lowerIsBetter: true, tone: cpeTone(cpeVal) },
    { key: 'ctr',     label: 'CTR',     value: fmt.pct(ctrVal),              delta: null },
    { key: 'cpc',     label: 'CPC',     value: fmt.usd(cpcVal),              delta: null, lowerIsBetter: true },
  ];

  const saveSnapshot = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/snapshots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ datePreset: range, everflow: { parsed: everflow } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Snapshot failed');
      toast(`Snapshot saved (${data.adsetRows} adsets)`, 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Snapshot failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const activeCount = allAdsetRows.filter(r => r.status === 'ACTIVE').length;
  const refreshedLabel = lastRefresh
    ? new Date(lastRefresh).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })
    : '—';

  return (
    <>
      <TopBar crumbs={[{ label: 'PLG' }, { label: 'Live' }]} />
      <div className="view">
        <div className="page-head">
          <div>
            <div className="eyebrow">Live · refreshed {refreshedLabel}</div>
            <h1>Today, <em>at a glance</em></h1>
            <div className="meta">
              <span className="live-dot" />
              <span>{activeCount} active · {campaignCards.length} campaigns</span>
              <span style={{ color: 'var(--dim)' }}>·</span>
              <span>{fmt.int(totals.events)} events · {fmt.usd(totals.spend)} spend</span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn" type="button"><Download size={13} /> Export</button>
            <RangeMenu value={range} onChange={setRange} />
            <button className="btn" type="button" onClick={loadInsights} disabled={loading}>
              <RefreshCw size={13} /> {loading ? 'Loading…' : 'Refresh'}
            </button>
            <button className="btn primary" type="button" onClick={saveSnapshot} disabled={saving || loading || allAdsetRows.length === 0}>
              <Save size={13} /> {saving ? 'Saving…' : 'Save snapshot'}
            </button>
          </div>
        </div>

        <EverflowPanel onParsed={(p) => setEverflow(p)} />

        <div style={{ marginTop: 20 }}>
          <div className="kpi-grid">
            {kpis.map(k => <KpiTile key={k.key} kpi={k} />)}
          </div>
        </div>

        <div className="section-head">
          <h2>Campaigns &amp; adsets</h2>
          <span className="sub">/ live · grouped by campaign · click to expand</span>
        </div>

        <FilterPills active={diagFilter} counts={filterCounts} onChange={setDiagFilter} />

        <div style={{ marginTop: 14 }}>
          {campaignCards.map(c => (
            <CampaignCard key={c.campaign_id} campaign={c} onChanged={loadInsights} />
          ))}
          {campaignCards.length === 0 && (
            <div className="card" style={{ padding: 32, textAlign: 'center', color: 'var(--muted)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>
              <Sparkles size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />
              {loading ? 'Loading…' : 'No data for this filter'}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function RangeMenu({ value, onChange }: { value: RangePreset; onChange: (v: RangePreset) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ position: 'relative' }}>
      <button type="button" className="btn" onClick={() => setOpen(o => !o)}>
        {RANGE_LABELS[value]}
      </button>
      {open && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => setOpen(false)} />
          <div style={{
            position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 41,
            background: 'var(--surface)', border: '1px solid var(--hairline-strong)',
            borderRadius: 6, padding: 4, minWidth: 140, boxShadow: 'var(--shadow-2)',
          }}>
            {(Object.keys(RANGE_LABELS) as RangePreset[]).map(k => (
              <button
                key={k}
                type="button"
                onClick={() => { onChange(k); setOpen(false); }}
                style={{
                  display: 'block', width: '100%', textAlign: 'left',
                  padding: '6px 10px', fontSize: 12.5,
                  color: value === k ? 'var(--fg)' : 'var(--fg-2)',
                  background: value === k ? 'var(--elevated)' : 'transparent',
                  borderRadius: 4,
                }}
                onMouseEnter={e => { (e.target as HTMLElement).style.background = 'var(--surface-2)'; }}
                onMouseLeave={e => { (e.target as HTMLElement).style.background = value === k ? 'var(--elevated)' : 'transparent'; }}
              >
                {RANGE_LABELS[k]}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
