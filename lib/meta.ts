import 'server-only';

/**
 * Meta Graph API client. Server-only.
 * Tokens NEVER reach the browser — every page that needs Meta data must
 * fetch through an API route in app/api/meta/* (which lives on the server).
 */

const GRAPH_VERSION = process.env.META_GRAPH_VERSION || 'v19.0';
const BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

export interface MetaAccount {
  label: string;
  accountId: string;        // act_XXXXXXXXX
  token: string;
}

export function getAccounts(): MetaAccount[] {
  const accounts: MetaAccount[] = [];

  const t1 = process.env.META_ACCESS_TOKEN_1;
  const a1 = process.env.META_ACCOUNT_ID_1;
  if (t1 && a1) {
    accounts.push({
      label: process.env.META_ACCOUNT_LABEL_1 || 'A',
      accountId: a1.startsWith('act_') ? a1 : `act_${a1}`,
      token: t1,
    });
  }
  const t2 = process.env.META_ACCESS_TOKEN_2;
  const a2 = process.env.META_ACCOUNT_ID_2;
  if (t2 && a2) {
    accounts.push({
      label: process.env.META_ACCOUNT_LABEL_2 || 'B',
      accountId: a2.startsWith('act_') ? a2 : `act_${a2}`,
      token: t2,
    });
  }
  return accounts;
}

export function getAccountByLabel(label: string): MetaAccount | null {
  return getAccounts().find(a => a.label === label) || null;
}

interface FetchOpts {
  method?: 'GET' | 'POST';
  body?: Record<string, unknown>;
  searchParams?: Record<string, string | number | undefined>;
  token: string;
}

async function metaFetch(path: string, opts: FetchOpts): Promise<unknown> {
  const url = new URL(`${BASE}${path}`);
  url.searchParams.set('access_token', opts.token);
  if (opts.searchParams) {
    for (const [k, v] of Object.entries(opts.searchParams)) {
      if (v != null) url.searchParams.set(k, String(v));
    }
  }
  const init: RequestInit = {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
  };
  if (opts.body) init.body = JSON.stringify(opts.body);
  const res = await fetch(url.toString(), init);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (json as { error?: { message?: string } })?.error?.message
      || `Meta API ${res.status}`;
    throw new Error(msg);
  }
  return json;
}

// ---- Insights ----------------------------------------------------------------

export interface InsightsParams {
  account: MetaAccount;
  level: 'account' | 'campaign' | 'adset';
  datePreset?: string;        // 'today','yesterday','last_7d','maximum',...
  timeRange?: { since: string; until: string };
  fields?: string[];
}

const DEFAULT_FIELDS = [
  'account_id','account_name',
  'campaign_id','campaign_name',
  'adset_id','adset_name',
  'impressions','clicks','spend','ctr','cpc','cpm',
];

export async function getInsights(p: InsightsParams): Promise<unknown[]> {
  const fields = (p.fields || DEFAULT_FIELDS).join(',');
  const params: Record<string, string | undefined> = {
    level: p.level,
    fields,
    limit: '500',
  };
  if (p.timeRange) {
    params.time_range = JSON.stringify(p.timeRange);
  } else {
    params.date_preset = p.datePreset || 'today';
  }
  const out: unknown[] = [];
  let next: string | null = null;
  let firstUrl = `/${p.account.accountId}/insights`;
  let firstParams: Record<string, string | undefined> | undefined = params;

  for (let i = 0; i < 10; i++) { // hard cap on pagination
    const json: unknown = next
      ? await fetch(next).then(r => r.json() as Promise<unknown>)
      : await metaFetch(firstUrl, { token: p.account.token, searchParams: firstParams });
    const data = (json as { data?: unknown[] }).data || [];
    out.push(...data);
    next = (json as { paging?: { next?: string } })?.paging?.next || null;
    firstParams = undefined;
    if (!next) break;
  }
  return out;
}

// ---- List adsets (status + budget) ------------------------------------------

export interface AdsetMeta {
  id: string;
  name: string;
  status: string;            // configured status: ACTIVE / PAUSED / ...
  effective_status: string;  // actual delivery status
  daily_budget: number | null;     // dollars (converted from minor units)
  lifetime_budget: number | null;  // dollars
  campaign_id: string | null;
}

/** List every adset under the ad account with its current status + budget.
 *  Meta's /insights endpoint does NOT return daily_budget or status, so we
 *  fetch them separately here and the API route merges them into the rows. */
export async function listAdsets(account: MetaAccount): Promise<AdsetMeta[]> {
  const out: AdsetMeta[] = [];
  let next: string | null = null;
  let firstUrl = `/${account.accountId}/adsets`;
  let firstParams: Record<string, string | undefined> | undefined = {
    fields: 'id,name,status,effective_status,daily_budget,lifetime_budget,campaign_id',
    limit: '500',
  };
  for (let i = 0; i < 10; i++) {
    const json: unknown = next
      ? await fetch(next).then(r => r.json() as Promise<unknown>)
      : await metaFetch(firstUrl, { token: account.token, searchParams: firstParams });
    const data = (json as { data?: Array<Record<string, unknown>> }).data || [];
    for (const a of data) {
      const dailyMinor = a.daily_budget != null ? Number(a.daily_budget) : null;
      const lifeMinor  = a.lifetime_budget != null ? Number(a.lifetime_budget) : null;
      out.push({
        id: String(a.id ?? ''),
        name: String(a.name ?? ''),
        status: String(a.status ?? ''),
        effective_status: String(a.effective_status ?? a.status ?? ''),
        daily_budget: dailyMinor != null && Number.isFinite(dailyMinor) ? dailyMinor / 100 : null,
        lifetime_budget: lifeMinor != null && Number.isFinite(lifeMinor) ? lifeMinor / 100 : null,
        campaign_id: a.campaign_id != null ? String(a.campaign_id) : null,
      });
    }
    next = (json as { paging?: { next?: string } })?.paging?.next || null;
    firstParams = undefined;
    if (!next) break;
  }
  return out;
}

// ---- Adset status & budget --------------------------------------------------

export async function getAdset(account: MetaAccount, adsetId: string): Promise<unknown> {
  return metaFetch(`/${adsetId}`, {
    token: account.token,
    searchParams: {
      fields: 'id,name,status,effective_status,daily_budget,lifetime_budget,campaign_id',
    },
  });
}

export async function setAdsetStatus(
  account: MetaAccount, adsetId: string, status: 'ACTIVE' | 'PAUSED',
): Promise<unknown> {
  return metaFetch(`/${adsetId}`, {
    method: 'POST',
    token: account.token,
    body: { status },
  });
}

export async function setAdsetBudget(
  account: MetaAccount, adsetId: string, dailyBudgetDollars: number,
): Promise<unknown> {
  // Meta expects cents
  const cents = Math.round(dailyBudgetDollars * 100);
  return metaFetch(`/${adsetId}`, {
    method: 'POST',
    token: account.token,
    body: { daily_budget: cents },
  });
}

export async function setCampaignStatus(
  account: MetaAccount, campaignId: string, status: 'ACTIVE' | 'PAUSED',
): Promise<unknown> {
  return metaFetch(`/${campaignId}`, {
    method: 'POST',
    token: account.token,
    body: { status },
  });
}
