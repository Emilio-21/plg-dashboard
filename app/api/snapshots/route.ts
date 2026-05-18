import { NextResponse } from 'next/server';
import { getAccounts, getInsights, getAdset } from '@/lib/meta';
import { supabaseAdmin } from '@/lib/supabase';
import { extractCreativeName } from '@/lib/creatives';
import { parseEverflow, matchEverflowToAdsets, type EverflowParseResult } from '@/lib/everflow';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface Body {
  datePreset?: string;
  everflow?: { raw?: string; parsed?: EverflowParseResult };
  notes?: string;
  source?: string;
}

interface InsightsRow {
  account_id?: string;
  account_name?: string;
  campaign_id?: string;
  campaign_name?: string;
  adset_id?: string;
  adset_name?: string;
  impressions?: string | number;
  clicks?: string | number;
  spend?: string | number;
  ctr?: string | number;
  cpc?: string | number;
  cpm?: string | number;
}

function n(v: string | number | undefined): number {
  if (v == null) return 0;
  const x = typeof v === 'string' ? Number(v) : v;
  return Number.isFinite(x) ? x : 0;
}

export async function POST(req: Request) {
  let body: Body = {};
  try { body = await req.json(); } catch { /* allow empty body */ }
  const datePreset = body.datePreset || 'today';

  const accounts = getAccounts();
  if (accounts.length === 0) {
    return NextResponse.json({ error: 'No Meta accounts configured' }, { status: 500 });
  }
  const db = supabaseAdmin();

  // 1. Create session row
  const { data: session, error: sessErr } = await db.from('refresh_sessions').insert({
    account_label: accounts.map(a => a.label).join(','),
    account_id: accounts.map(a => a.accountId).join(','),
    date_preset: datePreset,
    source: body.source || 'manual',
    notes: body.notes || null,
  }).select('id').single();
  if (sessErr || !session) {
    return NextResponse.json({ error: `Session insert failed: ${sessErr?.message}` }, { status: 500 });
  }
  const sessionId = session.id as string;

  // 2. Parse Everflow once
  const everflow: EverflowParseResult =
    body.everflow?.parsed ||
    (body.everflow?.raw ? parseEverflow(body.everflow.raw) : { offer: null, totalRevenue: 0, totalEvents: 0, rows: [] });

  let totalAdsetRows = 0;

  // 3. Per account: pull insights at all 3 levels, build rows, match Everflow
  for (const acc of accounts) {
    const [accountRows, campaignRows, adsetRows] = await Promise.all([
      getInsights({ account: acc, level: 'account',  datePreset }) as Promise<InsightsRow[]>,
      getInsights({ account: acc, level: 'campaign', datePreset }) as Promise<InsightsRow[]>,
      getInsights({ account: acc, level: 'adset',    datePreset }) as Promise<InsightsRow[]>,
    ]);

    // Fetch each adset's daily_budget + status in parallel (capped)
    const adsetMeta: Record<string, { status?: string; daily_budget?: number }> = {};
    const chunks: InsightsRow[][] = [];
    for (let i = 0; i < adsetRows.length; i += 10) chunks.push(adsetRows.slice(i, i + 10));
    for (const ch of chunks) {
      const settled = await Promise.allSettled(ch.map(r => r.adset_id ? getAdset(acc, r.adset_id) : Promise.resolve(null)));
      settled.forEach((s, idx) => {
        const id = ch[idx].adset_id;
        if (!id || s.status !== 'fulfilled' || !s.value) return;
        const v = s.value as { status?: string; daily_budget?: string | number };
        const cents = typeof v.daily_budget === 'string' ? Number(v.daily_budget) : v.daily_budget;
        adsetMeta[id] = {
          status: v.status,
          daily_budget: Number.isFinite(cents) ? Number(cents) / 100 : undefined,
        };
      });
    }

    // Match Everflow rows to adsets
    const matchInput = adsetRows
      .filter(r => r.adset_id && r.adset_name)
      .map(r => ({ adset_id: r.adset_id as string, adset_name: r.adset_name as string }));
    const { matched } = matchEverflowToAdsets(everflow, matchInput);
    const byAdsetEf: Record<string, { events: number; revenue: number }> = {};
    for (const m of matched) byAdsetEf[m.adsetId] = { events: m.events, revenue: m.revenue };

    // Build snapshot rows
    const rows: Array<Record<string, unknown>> = [];

    for (const r of accountRows) {
      rows.push({
        session_id: sessionId,
        account_label: acc.label,
        level: 'account',
        entity_id: r.account_id || acc.accountId,
        entity_name: r.account_name || acc.accountId,
        parent_id: null,
        creative_name: null,
        status: null,
        daily_budget: null,
        spend: n(r.spend),
        impressions: n(r.impressions),
        clicks: n(r.clicks),
        ctr: n(r.ctr),
        cpc: n(r.cpc),
        cpm: n(r.cpm),
        events: 0,
        revenue: 0,
        raw: r,
      });
    }
    for (const r of campaignRows) {
      rows.push({
        session_id: sessionId,
        account_label: acc.label,
        level: 'campaign',
        entity_id: r.campaign_id,
        entity_name: r.campaign_name,
        parent_id: r.account_id || acc.accountId,
        creative_name: null,
        status: null,
        daily_budget: null,
        spend: n(r.spend),
        impressions: n(r.impressions),
        clicks: n(r.clicks),
        ctr: n(r.ctr),
        cpc: n(r.cpc),
        cpm: n(r.cpm),
        events: 0,
        revenue: 0,
        raw: r,
      });
    }
    for (const r of adsetRows) {
      if (!r.adset_id) continue;
      const ef = byAdsetEf[r.adset_id] || { events: 0, revenue: 0 };
      const meta = adsetMeta[r.adset_id] || {};
      const adsetName = r.adset_name || '';
      rows.push({
        session_id: sessionId,
        account_label: acc.label,
        level: 'adset',
        entity_id: r.adset_id,
        entity_name: adsetName,
        parent_id: r.campaign_id,
        creative_name: extractCreativeName(adsetName), // ← v2 key step
        status: meta.status || null,
        daily_budget: meta.daily_budget ?? null,
        spend: n(r.spend),
        impressions: n(r.impressions),
        clicks: n(r.clicks),
        ctr: n(r.ctr),
        cpc: n(r.cpc),
        cpm: n(r.cpm),
        events: ef.events,
        revenue: ef.revenue,
        raw: r,
      });
      totalAdsetRows++;
    }

    if (rows.length > 0) {
      const { error: insErr } = await db.from('snapshots').insert(rows);
      if (insErr) {
        return NextResponse.json({ error: `Snapshot insert failed: ${insErr.message}`, sessionId }, { status: 500 });
      }
    }
  }

  return NextResponse.json({
    ok: true,
    sessionId,
    adsetRows: totalAdsetRows,
    everflowRows: everflow.rows.length,
    accounts: accounts.length,
  });
}
