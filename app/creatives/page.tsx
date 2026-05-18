'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Search, Download, ChevronRight } from 'lucide-react';
import TopBar from '@/components/TopBar';
import DiagnosisBadge from '@/components/DiagnosisBadge';
import { supabaseAnon } from '@/lib/supabase';
import { diagnose, type Diagnosis } from '@/lib/diagnosis';
import { extractCreativeName, encodeCreativeName } from '@/lib/creatives';
import { cpe as calcCpe, fmt } from '@/lib/analytics';
import { cpeTone, roiTone } from '@/lib/thresholds';

type SortKey = 'last_seen' | 'total_spend' | 'days_active' | 'avg_cpe' | 'lifetime_roi' | 'creative_name' | 'instance_count' | 'scaling_events_count';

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

interface DailyRow {
  creative_name: string;
  day: string;
  cpe: number | null;
  spend: number;
  events: number;
}

interface TodaySnapshot {
  entity_id: string;
  entity_name: string | null;
  status: string | null;
  spend: number | null;
  ctr: number | null;
  events: number | null;
  creative_name: string | null;
}

interface BudgetChangeRow { adset_id: string; adset_name: string | null; }

interface CreativeRow extends SummaryRow {
  last3_cpe: number | null;
  scaling_events_count: number;
  today_diagnosis: Diagnosis | null;
}

export default function CreativesPage() {
  const [summaries, setSummaries] = useState<SummaryRow[]>([]);
  const [daily, setDaily] = useState<DailyRow[]>([]);
  const [todays, setTodays] = useState<TodaySnapshot[]>([]);
  const [scalingByCreative, setScalingByCreative] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('total_spend');
  const [sortDir, setSortDir] = useState<'asc'|'desc'>('desc');
  const [search, setSearch] = useState('');

  useEffect(() => {
    (async () => {
      const sb = supabaseAnon();
      setLoading(true);
      try {
        const [s, d, t, b] = await Promise.all([
          sb.from('v_creative_summary').select('*'),
          sb.from('v_creative_daily').select('creative_name, day, cpe, spend, events').order('day', { ascending: false }),
          sb.from('snapshots')
            .select('entity_id, entity_name, status, spend, ctr, events, creative_name, captured_at')
            .eq('level', 'adset')
            .gte('captured_at', new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString())
            .order('captured_at', { ascending: false }),
          sb.from('budget_changes').select('adset_id, adset_name'),
        ]);
        if (s.error) throw s.error;
        if (d.error) throw d.error;
        if (t.error) throw t.error;
        if (b.error) throw b.error;
        setSummaries((s.data || []) as SummaryRow[]);
        setDaily((d.data || []) as DailyRow[]);
        const latest: Record<string, TodaySnapshot> = {};
        for (const r of ((t.data || []) as TodaySnapshot[])) if (!latest[r.entity_id]) latest[r.entity_id] = r;
        setTodays(Object.values(latest));
        const counts: Record<string, number> = {};
        for (const row of ((b.data || []) as BudgetChangeRow[])) {
          const name = extractCreativeName(row.adset_name || '');
          if (!name) continue;
          counts[name] = (counts[name] || 0) + 1;
        }
        setScalingByCreative(counts);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const last3CpeByCreative = useMemo(() => {
    const grouped: Record<string, { spend: number; events: number }> = {};
    const cutoff = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
    for (const d of daily) {
      if (d.day >= cutoff) {
        const g = grouped[d.creative_name] ||= { spend: 0, events: 0 };
        g.spend  += d.spend ?? 0;
        g.events += d.events ?? 0;
      }
    }
    const out: Record<string, number | null> = {};
    for (const [k, v] of Object.entries(grouped)) {
      out[k] = v.events > 0 ? v.spend / v.events : null;
    }
    return out;
  }, [daily]);

  const todayDiagByCreative = useMemo(() => {
    const out: Record<string, Diagnosis> = {};
    const byCreative: Record<string, TodaySnapshot> = {};
    for (const t of todays) {
      const cn = t.creative_name || extractCreativeName(t.entity_name || '');
      if (!cn) continue;
      const existing = byCreative[cn];
      if (!existing || (t.spend ?? 0) > (existing.spend ?? 0)) byCreative[cn] = t;
    }
    for (const [cn, t] of Object.entries(byCreative)) {
      out[cn] = diagnose({
        status: t.status, spend: t.spend ?? 0, ctr: t.ctr,
        cpe: calcCpe(t.spend, t.events), events: t.events,
      });
    }
    return out;
  }, [todays]);

  const rows: CreativeRow[] = useMemo(() => summaries.map(s => ({
    ...s,
    total_spend: Number(s.total_spend) || 0,
    total_events: Number(s.total_events) || 0,
    total_revenue: Number(s.total_revenue) || 0,
    avg_cpe: s.avg_cpe != null ? Number(s.avg_cpe) : null,
    lifetime_roi: s.lifetime_roi != null ? Number(s.lifetime_roi) : null,
    last3_cpe: last3CpeByCreative[s.creative_name] ?? null,
    scaling_events_count: scalingByCreative[s.creative_name] || 0,
    today_diagnosis: todayDiagByCreative[s.creative_name] || null,
  })), [summaries, last3CpeByCreative, scalingByCreative, todayDiagByCreative]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const r = q ? rows.filter(x => x.creative_name.toLowerCase().includes(q)) : rows;
    const sorted = [...r].sort((a, b) => {
      const av = a[sortKey]; const bv = b[sortKey];
      if (sortKey === 'creative_name' || sortKey === 'last_seen') {
        const sa = String(av ?? ''); const sb = String(bv ?? '');
        return sortDir === 'asc' ? sa.localeCompare(sb) : sb.localeCompare(sa);
      }
      const cmp = (av == null ? -Infinity : Number(av) || 0) - (bv == null ? -Infinity : Number(bv) || 0);
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [rows, search, sortKey, sortDir]);

  const setSort = (k: SortKey) => {
    if (k === sortKey) setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    else { setSortKey(k); setSortDir(k === 'creative_name' ? 'asc' : 'desc'); }
  };
  const sortArrow = (k: SortKey) => sortKey === k ? (sortDir === 'asc' ? ' ↑' : ' ↓') : '';

  const totalSpend = rows.reduce((s, r) => s + r.total_spend, 0);
  const avgRoi = rows.length > 0 ? rows.reduce((s, r) => s + (r.lifetime_roi ?? 0), 0) / rows.length : 0;
  const scaling = Object.values(scalingByCreative).reduce((a, b) => a + b, 0);

  return (
    <>
      <TopBar crumbs={[{ label: 'PLG' }, { label: 'Creatives' }]} />
      <div className="view">
        <div className="page-head">
          <div>
            <div className="eyebrow">Library · Creatives</div>
            <h1>Master <em>creatives</em></h1>
            <div className="meta">
              <span>{rows.length} unique · lifetime {fmt.usd(totalSpend)} spend · {fmt.signedPct(avgRoi)} avg ROI</span>
              <span style={{ color: 'var(--dim)' }}>·</span>
              <span>{scaling} scale events</span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn" type="button"><Download size={13} /> CSV</button>
          </div>
        </div>

        <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
          <MiniStat label="Total spend"        value={fmt.usd(totalSpend)} />
          <MiniStat label="Creatives"          value={String(rows.length)} sub="tracked" />
          <MiniStat label="Scale events"       value={String(scaling)} sub="lifetime" />
          <MiniStat label="Avg lifetime ROI"   value={fmt.signedPct(avgRoi)} />
        </div>

        <div className="section-head">
          <h2>All creatives</h2>
          <span className="sub">/ click a row to drill down</span>
        </div>

        {error && <div className="card" style={{ padding: 14, color: 'var(--red-fg)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>{error}</div>}

        <div className="filter-bar">
          <div className="search-pill" style={{ minWidth: 280, color: 'var(--fg-2)' }}>
            <Search size={14} />
            <input
              type="text"
              value={search}
              placeholder="Search by name…"
              onChange={(e) => setSearch(e.target.value)}
              style={{ background: 'transparent', border: 0, outline: 'none', flex: 1, color: 'var(--fg)' }}
            />
          </div>
          <span style={{ flex: 1 }} />
          <span className="helper">{filtered.length} of {rows.length}</span>
        </div>

        <div className="card" style={{ marginTop: 8, overflow: 'hidden' }}>
          <table className="tbl">
            <thead>
              <tr>
                <th>Today</th>
                <th className="sortable" onClick={() => setSort('creative_name')}>Name{sortArrow('creative_name')}</th>
                <th className="num sortable" onClick={() => setSort('days_active')}>Days{sortArrow('days_active')}</th>
                <th className="num sortable" onClick={() => setSort('instance_count')}>Instances{sortArrow('instance_count')}</th>
                <th className="num sortable" onClick={() => setSort('total_spend')}>Lifetime spend{sortArrow('total_spend')}</th>
                <th className="num sortable" onClick={() => setSort('avg_cpe')}>CPE{sortArrow('avg_cpe')}</th>
                <th className="num">Last 3d CPE</th>
                <th className="num sortable" onClick={() => setSort('lifetime_roi')}>ROI{sortArrow('lifetime_roi')}</th>
                <th className="num sortable" onClick={() => setSort('scaling_events_count')}>Scales{sortArrow('scaling_events_count')}</th>
                <th className="num sortable" onClick={() => setSort('last_seen')}>Last seen{sortArrow('last_seen')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map(r => {
                const trend = (r.last3_cpe != null && r.avg_cpe != null && r.avg_cpe > 0)
                  ? ((r.last3_cpe - r.avg_cpe) / r.avg_cpe) * 100 : null;
                const tCpe  = cpeTone(r.avg_cpe);
                const tCpe3 = cpeTone(r.last3_cpe);
                const tRoi  = roiTone(r.lifetime_roi);
                return (
                  <tr key={r.creative_name} style={{ cursor: 'pointer' }}
                      onClick={() => { window.location.href = `/creatives/${encodeCreativeName(r.creative_name)}`; }}>
                    <td>
                      {r.today_diagnosis
                        ? <DiagnosisBadge diagnosis={r.today_diagnosis} />
                        : <span style={{ color: 'var(--muted)', fontFamily: 'var(--font-mono)', fontSize: 10 }}>—</span>}
                    </td>
                    <td>
                      <Link href={`/creatives/${encodeCreativeName(r.creative_name)}`}
                            className="mono" style={{ fontSize: 12.5, color: 'var(--fg)' }}
                            onClick={(e) => e.stopPropagation()}>
                        {r.creative_name}
                      </Link>
                    </td>
                    <td className="num">{r.days_active}d</td>
                    <td className="num">{r.instance_count}</td>
                    <td className="num">{fmt.usd(r.total_spend)}</td>
                    <td className={`num ${tCpe}`}>{fmt.usd(r.avg_cpe)}</td>
                    <td className={`num ${tCpe3}`}>
                      {r.last3_cpe != null
                        ? <>
                            {fmt.usd(r.last3_cpe)}
                            {trend != null && (
                              <span style={{ marginLeft: 4, fontSize: 10, color: trend >= 0 ? 'var(--red-fg)' : 'var(--green-fg)' }}>
                                {trend >= 0 ? '↑' : '↓'}{Math.abs(trend).toFixed(0)}%
                              </span>
                            )}
                          </>
                        : <span style={{ color: 'var(--muted)' }}>—</span>}
                    </td>
                    <td className={`num ${tRoi}`}>{fmt.signedPct(r.lifetime_roi)}</td>
                    <td className="num">{r.scaling_events_count > 0 ? <span style={{ color: 'var(--green-fg)' }}>+{r.scaling_events_count}</span> : <span style={{ color: 'var(--muted)' }}>—</span>}</td>
                    <td className="num">{fmt.date ? fmt.date(r.last_seen) : (r.last_seen?.slice(0, 10) || '—')}</td>
                    <td><ChevronRight size={14} style={{ color: 'var(--muted)' }} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!loading && filtered.length === 0 && (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--muted)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>
              {search ? 'No creatives match.' : 'No creatives yet — refresh the live page to capture snapshots.'}
            </div>
          )}
          {loading && (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--muted)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>
              Loading…
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function MiniStat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="kpi" style={{ minHeight: 0, padding: 18 }}>
      <span className="kpi-label">{label}</span>
      <div className="kpi-value" style={{ fontSize: 32 }}>{value}</div>
      {sub && <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--muted)' }}>{sub}</span>}
    </div>
  );
}
