'use client';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import BudgetEditor from './BudgetEditor';
import DiagnosisBadge from './DiagnosisBadge';
import PowerToggle from './PowerToggle';
import { diagnose } from '@/lib/diagnosis';
import { extractCreativeName, encodeCreativeName } from '@/lib/creatives';
import { fmt, cpe as calcCpe, roi as calcRoi, getRec } from '@/lib/analytics';
import { cpeTone, roiTone } from '@/lib/thresholds';

export interface AdsetRowData {
  account_label: string;
  adset_id: string;
  adset_name: string;
  campaign_id?: string;
  status?: string | null;
  daily_budget?: number | null;
  spend?: number | null;
  impressions?: number | null;
  clicks?: number | null;
  ctr?: number | null;
  cpc?: number | null;
  events?: number | null;
  revenue?: number | null;
}

interface Props {
  row: AdsetRowData;
  onChanged?: () => void;
}

const REC_LABEL: Record<string, string> = { scale: 'Scale', pause: 'Pause', hold: 'Hold' };

export default function AdsetRow({ row, onChanged }: Props) {
  const cpe = calcCpe(row.spend, row.events);
  const roi = calcRoi(row.spend, row.revenue);
  const isPaused = row.status !== 'ACTIVE';
  const dx = diagnose({ status: row.status, spend: row.spend ?? 0, ctr: row.ctr, cpe, events: row.events });
  const rec = getRec({ status: row.status, spend: row.spend ?? 0, cpe, roi });
  const creativeName = extractCreativeName(row.adset_name);
  const creativeUrl = `/creatives/${encodeCreativeName(creativeName)}`;

  const tCpe = cpeTone(cpe);
  const tRoi = roiTone(roi);

  return (
    <div className={`adset adset-grid ${isPaused ? 'paused' : ''}`}>
      <PowerToggle
        accountLabel={row.account_label}
        adsetId={row.adset_id}
        adsetName={row.adset_name}
        status={row.status}
        onChanged={onChanged}
      />
      <span className={`rec-block-mini rec-${rec}`}>{REC_LABEL[rec]}</span>
      <DiagnosisBadge diagnosis={dx} />
      <Link
        href={`/adset/${row.adset_id}`}
        className="adset-name"
        title={row.adset_name}
      >
        {row.adset_name}
      </Link>
      <span style={{ textAlign: 'right' }}>
        <BudgetEditor
          accountLabel={row.account_label}
          adsetId={row.adset_id}
          adsetName={row.adset_name}
          currentBudget={row.daily_budget ?? 0}
          disabled={isPaused}
          onUpdated={onChanged}
        />
      </span>
      <span className="num">{fmt.usd(row.spend)}</span>
      <span className="num">{fmt.int(row.events)}</span>
      <span className={`num ${tCpe}`}>{fmt.usd(cpe)}</span>
      <span className={`num ${tRoi}`}>{fmt.signedPct(roi)}</span>
      <span className="num col-ctr dim">{fmt.pct(row.ctr)}</span>
      <span className="num col-cpc dim">{fmt.usd(row.cpc)}</span>
      <Link href={creativeUrl} className="links" title="View creative lifetime" onClick={(e) => e.stopPropagation()}>
        <ChevronRight size={14} />
      </Link>
    </div>
  );
}

/** Header row that matches `.adset-grid` exactly. Render once per campaign. */
export function AdsetHeader() {
  return (
    <div className="adset-head adset-grid">
      <span />
      <span>Rec</span>
      <span>Status</span>
      <span>Adset</span>
      <span className="num">Budget</span>
      <span className="num">Spend</span>
      <span className="num">Events</span>
      <span className="num">CPE</span>
      <span className="num">ROI</span>
      <span className="num col-ctr">CTR</span>
      <span className="num col-cpc">CPC</span>
      <span />
    </div>
  );
}
