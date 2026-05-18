import { NextResponse } from 'next/server';
import { getAccounts, getInsights, listAdsets } from '@/lib/meta';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const datePreset = searchParams.get('date_preset') || 'today';
    const level = (searchParams.get('level') || 'adset') as 'account'|'campaign'|'adset';

    const accounts = getAccounts();
    if (accounts.length === 0) {
      return NextResponse.json({ error: 'No Meta accounts configured' }, { status: 500 });
    }

    const out: Array<{ account_label: string; rows: unknown[] }> = [];
    for (const acc of accounts) {
      // insights + adset metadata in parallel (only when level=adset)
      const [insightsRows, adsetMeta] = await Promise.all([
        getInsights({ account: acc, level, datePreset }),
        level === 'adset' ? listAdsets(acc) : Promise.resolve([]),
      ]);

      let rows = insightsRows;
      if (level === 'adset' && adsetMeta.length > 0) {
        const byId = new Map<string, typeof adsetMeta[number]>();
        for (const m of adsetMeta) byId.set(m.id, m);
        rows = (insightsRows as Array<Record<string, unknown>>).map(r => {
          const id = String(r.adset_id ?? '');
          const m = byId.get(id);
          if (!m) return r;
          return {
            ...r,
            status: m.status,
            effective_status: m.effective_status,
            daily_budget: m.daily_budget,
            lifetime_budget: m.lifetime_budget,
            campaign_id: r.campaign_id ?? m.campaign_id,
          };
        });

        // Include adsets that have NO insights today (paused / no spend yet)
        // so the dashboard shows them too instead of silently dropping.
        const seen = new Set((insightsRows as Array<Record<string, unknown>>)
          .map(r => String(r.adset_id ?? '')));
        for (const m of adsetMeta) {
          if (seen.has(m.id)) continue;
          rows.push({
            account_id: acc.accountId,
            account_name: acc.label,
            adset_id: m.id,
            adset_name: m.name,
            campaign_id: m.campaign_id,
            status: m.status,
            effective_status: m.effective_status,
            daily_budget: m.daily_budget,
            lifetime_budget: m.lifetime_budget,
            spend: 0, impressions: 0, clicks: 0, ctr: 0, cpc: 0, cpm: 0,
          });
        }
      }

      out.push({ account_label: acc.label, rows });
    }
    return NextResponse.json({ accounts: out });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Unknown error' },
      { status: 500 },
    );
  }
}
