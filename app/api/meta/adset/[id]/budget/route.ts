import { NextResponse } from 'next/server';
import { getAccountByLabel, setAdsetBudget } from '@/lib/meta';
import { supabaseAdmin } from '@/lib/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface Body {
  accountLabel: string;
  adsetName?: string;
  campaignId?: string;
  oldBudget: number;
  newBudget: number;
  note?: string;
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const id = params.id;
  let body: Body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  if (!body.accountLabel || !Number.isFinite(body.newBudget) || body.newBudget <= 0) {
    return NextResponse.json({ error: 'Missing accountLabel or newBudget' }, { status: 400 });
  }
  const account = getAccountByLabel(body.accountLabel);
  if (!account) {
    return NextResponse.json({ error: `Unknown account label "${body.accountLabel}"` }, { status: 400 });
  }

  const db = supabaseAdmin();

  // Phase 1: log pending
  const { data: pending, error: pendErr } = await db.from('actions_log').insert({
    account_label: body.accountLabel,
    level: 'adset',
    entity_id: id,
    entity_name: body.adsetName || null,
    action_type: 'set_budget',
    payload: { oldBudget: body.oldBudget, newBudget: body.newBudget, note: body.note },
    status: 'pending',
  }).select('id').single();
  if (pendErr) {
    return NextResponse.json({ error: `Log insert failed: ${pendErr.message}` }, { status: 500 });
  }
  const actionId = pending?.id;

  try {
    const result = await setAdsetBudget(account, id, body.newBudget);

    // Phase 2: log success + record budget_change
    await db.from('actions_log').update({
      status: 'success', result: result as object,
    }).eq('id', actionId);

    await db.from('budget_changes').insert({
      account_label: body.accountLabel,
      adset_id: id,
      adset_name: body.adsetName || null,
      campaign_id: body.campaignId || null,
      old_budget: body.oldBudget,
      new_budget: body.newBudget,
      source: 'dashboard',
      user_note: body.note || null,
    });

    return NextResponse.json({ ok: true, result });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Unknown error';
    await db.from('actions_log').update({
      status: 'error', error_message: msg,
    }).eq('id', actionId);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
