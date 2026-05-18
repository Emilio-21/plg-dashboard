import { NextResponse } from 'next/server';
import { getAccountByLabel, setCampaignStatus } from '@/lib/meta';
import { supabaseAdmin } from '@/lib/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface Body {
  accountLabel: string;
  campaignName?: string;
  status: 'ACTIVE' | 'PAUSED';
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const id = params.id;
  let body: Body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }); }
  if (!body.accountLabel || !['ACTIVE','PAUSED'].includes(body.status)) {
    return NextResponse.json({ error: 'Missing/invalid params' }, { status: 400 });
  }
  const account = getAccountByLabel(body.accountLabel);
  if (!account) return NextResponse.json({ error: 'Unknown account' }, { status: 400 });

  const db = supabaseAdmin();
  const { data: pending } = await db.from('actions_log').insert({
    account_label: body.accountLabel,
    level: 'campaign',
    entity_id: id,
    entity_name: body.campaignName || null,
    action_type: body.status === 'PAUSED' ? 'pause' : 'resume',
    payload: { status: body.status },
    status: 'pending',
  }).select('id').single();

  try {
    const result = await setCampaignStatus(account, id, body.status);
    await db.from('actions_log').update({ status: 'success', result: result as object }).eq('id', pending?.id);
    return NextResponse.json({ ok: true, result });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Unknown error';
    await db.from('actions_log').update({ status: 'error', error_message: msg }).eq('id', pending?.id);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
