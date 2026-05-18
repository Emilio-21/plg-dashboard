'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import TopBar from '@/components/TopBar';
import { supabaseAnon } from '@/lib/supabase';
import { extractCreativeName, encodeCreativeName, hasDateSuffix } from '@/lib/creatives';
import { fmt } from '@/lib/analytics';

interface ActionRow {
  id: number;
  created_at: string;
  updated_at: string;
  account_label: string;
  level: 'adset' | 'campaign';
  entity_id: string;
  entity_name: string | null;
  action_type: string;
  payload: Record<string, unknown> | null;
  status: 'pending' | 'success' | 'error';
  error_message: string | null;
  result: Record<string, unknown> | null;
}

type StatusFilter = 'all' | 'pending' | 'success' | 'error';
type ActionFilter = 'all' | 'set_budget' | 'pause' | 'resume';

const STATUS_TABS: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'success', label: 'Success' },
  { key: 'pending', label: 'Pending' },
  { key: 'error', label: 'Error' },
];

const ACTION_TABS: { key: ActionFilter; label: string }[] = [
  { key: 'all', label: 'All actions' },
  { key: 'set_budget', label: 'Budget' },
  { key: 'pause', label: 'Pause' },
  { key: 'resume', label: 'Resume' },
];

function StatusBadge({ status }: { status: ActionRow['status'] }) {
  const cls =
    status === 'success' ? 'healthy' :
    status === 'error'   ? 'ad'      :
                           'lander';
  return (
    <span className={`dx ${cls}`}>
      <span className="dx-dot" />
      {status}
    </span>
  );
}

function ActionLabel({ row }: { row: ActionRow }) {
  if (row.action_type === 'set_budget') {
    const p = (row.payload ?? {}) as { old_budget?: number; new_budget?: number };
    if (p.old_budget != null && p.new_budget != null) {
      const o = Number(p.old_budget);
      const n = Number(p.new_budget);
      const d = o > 0 ? ((n - o) / o) * 100 : null;
      return (
        <span className="font-mono text-[11px]">
          set_budget · {fmt.usd(o)} → {fmt.usd(n)}
          {d != null && (
            <span className={`ml-1 ${d >= 0 ? 'text-[var(--gain)]' : 'text-[var(--loss)]'}`}>
              ({d >= 0 ? '+' : ''}{d.toFixed(0)}%)
            </span>
          )}
        </span>
      );
    }
  }
  return <span className="font-mono text-[11px]">{row.action_type}</span>;
}

export default function ActionsPage() {
  const [rows, setRows] = useState<ActionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [actionFilter, setActionFilter] = useState<ActionFilter>('all');

  const fetchActions = async () => {
    setLoading(true);
    setError(null);
    try {
      const sb = supabaseAnon();
      const { data, error: err } = await sb
        .from('actions_log')
        .select('id, created_at, updated_at, account_label, level, entity_id, entity_name, action_type, payload, status, error_message, result')
        .order('created_at', { ascending: false })
        .limit(500);
      if (err) throw err;
      setRows((data ?? []) as ActionRow[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchActions(); }, []);

  const filtered = useMemo(() => {
    return rows.filter(r => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (actionFilter !== 'all' && r.action_type !== actionFilter) return false;
      return true;
    });
  }, [rows, statusFilter, actionFilter]);

  const counts = useMemo(() => ({
    all: rows.length,
    success: rows.filter(r => r.status === 'success').length,
    pending: rows.filter(r => r.status === 'pending').length,
    error: rows.filter(r => r.status === 'error').length,
  }), [rows]);

  return (
    <>
      <TopBar crumbs={[{ label: 'PLG' }, { label: 'Actions' }]} />
      <div className="view">
        <div className="page-head">
          <div>
            <div className="eyebrow">Audit · actions log</div>
            <h1>Actions <em>log</em></h1>
            <div className="meta">
              <span>Two-phase log of every change · pending → success / error</span>
              <span style={{ color: 'var(--dim)' }}>·</span>
              <span>{rows.length} total</span>
            </div>
          </div>
          <button className="btn" type="button" onClick={fetchActions} disabled={loading}>
            <RefreshCw size={13} /> {loading ? 'Loading…' : 'Refresh'}
          </button>
        </div>

        <div className="filter-bar">
          {STATUS_TABS.map(t => {
            const active = statusFilter === t.key;
            const n = t.key === 'all' ? counts.all : counts[t.key];
            const tone = t.key === 'success' ? 'green' : t.key === 'error' ? 'red' : t.key === 'pending' ? 'yellow' : 'gray';
            return (
              <button key={t.key} type="button" className={`pill tone-${tone}`} aria-pressed={active} onClick={() => setStatusFilter(t.key)}>
                {t.key !== 'all' && <span className="dot" />}
                <span>{t.label}</span>
                <span className="count">{n}</span>
              </button>
            );
          })}
          <span className="sep" />
          {ACTION_TABS.map(t => (
            <button key={t.key} type="button" className="pill" aria-pressed={actionFilter === t.key} onClick={() => setActionFilter(t.key)}>
              <span>{t.label}</span>
            </button>
          ))}
          <span style={{ flex: 1 }} />
          <span className="helper">Showing {filtered.length} of {rows.length}</span>
        </div>

        {error && (
          <div className="card" style={{ padding: 14, marginBottom: 12, color: 'var(--red-fg)', fontFamily: 'var(--font-mono)', fontSize: 12, borderColor: 'var(--red-track)', background: 'var(--red-bg)' }}>
            {error}
          </div>
        )}

        <div className="card" style={{ overflow: 'auto' }}>
          <table className="tbl">
            <thead>
              <tr>
                <th>Time</th>
                <th>Acct</th>
                <th>Level</th>
                <th>Entity</th>
                <th>Action</th>
                <th>Status</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--muted)', padding: 24 }}>
                  {loading ? 'Loading…' : 'No actions match these filters'}
                </td></tr>
              ) : filtered.map(r => {
                const creativeName = r.level === 'adset' ? extractCreativeName(r.entity_name) : '';
                const showCreativeLink = r.level === 'adset' && creativeName && hasDateSuffix(r.entity_name);
                return (
                  <tr key={r.id}>
                    <td className="mono" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>{fmt.dateTime(r.updated_at)}</td>
                    <td className="mono" style={{ fontSize: 11 }}>{r.account_label}</td>
                    <td style={{ color: 'var(--muted)', fontSize: 11 }}>{r.level}</td>
                    <td>
                      <div className="mono" style={{ fontSize: 12 }}>{r.entity_name || r.entity_id}</div>
                      <div style={{ marginTop: 2, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        {r.level === 'adset' && (
                          <Link href={`/adset/${r.entity_id}`} className="mono" style={{ fontSize: 10, color: 'var(--muted)' }}>adset →</Link>
                        )}
                        {showCreativeLink && (
                          <Link href={`/creatives/${encodeCreativeName(creativeName)}`} className="mono" style={{ fontSize: 10, color: 'var(--muted)' }}>
                            {creativeName} lifetime →
                          </Link>
                        )}
                      </div>
                    </td>
                    <td><ActionLabel row={r} /></td>
                    <td><StatusBadge status={r.status} /></td>
                    <td className="mono" style={{ fontSize: 11, color: 'var(--muted)', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={r.error_message || (r.result ? JSON.stringify(r.result) : '')}>
                      {r.error_message || (r.result ? JSON.stringify(r.result) : '—')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
