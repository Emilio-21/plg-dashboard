'use client';
import { useState } from 'react';
import { ChevronDown, MoreHorizontal } from 'lucide-react';
import AdsetRow, { AdsetHeader, type AdsetRowData } from './AdsetRow';
import { fmt, cpe as calcCpe, roi as calcRoi } from '@/lib/analytics';
import { cpeTone, roiTone } from '@/lib/thresholds';

const TONE_COLOR: Record<string, string> = {
  pos:  'var(--green-fg)',
  warn: 'var(--yellow-fg)',
  neg:  'var(--red-fg)',
  dim:  'var(--muted)',
  '':   'var(--fg-2)',
};

interface CampaignData {
  campaign_id: string;
  campaign_name: string;
  account_label: string;
  status?: string | null;
  adsets: AdsetRowData[];
}

interface Props {
  campaign: CampaignData;
  defaultExpanded?: boolean;
  onChanged?: () => void;
}

export default function CampaignCard({ campaign, defaultExpanded = true, onChanged }: Props) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  const totals = campaign.adsets.reduce((acc, a) => {
    acc.spend       += a.spend       ?? 0;
    acc.events      += a.events      ?? 0;
    acc.revenue     += a.revenue     ?? 0;
    acc.clicks      += a.clicks      ?? 0;
    acc.impressions += a.impressions ?? 0;
    return acc;
  }, { spend: 0, events: 0, revenue: 0, clicks: 0, impressions: 0 });
  const cpeVal = calcCpe(totals.spend, totals.events);
  const roiVal = calcRoi(totals.spend, totals.revenue);

  const totalAdsets = campaign.adsets.length;
  const active = campaign.adsets.filter(a => a.status === 'ACTIVE').length;
  const allOff = active === 0;

  return (
    <div className={`campaign ${expanded ? '' : 'collapsed'}`}>
      <div className="campaign-head" onClick={() => setExpanded(!expanded)}>
        <ChevronDown className="chev" />
        <span className="cname">{campaign.campaign_name}</span>
        <span className="tag">{campaign.account_label}</span>
        <span className="tag" style={{
          fontFamily: 'var(--font-mono)',
          color: allOff ? 'var(--muted)' : 'var(--green-fg)',
          borderColor: allOff ? 'var(--hairline)' : 'var(--green-track)',
          background: allOff ? 'var(--surface)' : 'var(--green-bg)',
        }}>
          {active}/{totalAdsets} on
        </span>
        <div className="cmeta">
          <span><span style={{ color: 'var(--muted)' }}>spend </span><span className="v">{fmt.usd(totals.spend)}</span></span>
          <span><span style={{ color: 'var(--muted)' }}>events </span><span className="v">{fmt.int(totals.events)}</span></span>
          <span>
            <span style={{ color: 'var(--muted)' }}>cpe </span>
            <span className="v" style={{ color: TONE_COLOR[cpeTone(cpeVal)] }}>{fmt.usd(cpeVal)}</span>
          </span>
          <span>
            <span style={{ color: 'var(--muted)' }}>roi </span>
            <span className="v" style={{ color: TONE_COLOR[roiTone(roiVal)] }}>{fmt.signedPct(roiVal)}</span>
          </span>
        </div>
        <button type="button" className="btn ghost" onClick={(e) => e.stopPropagation()} aria-label="More">
          <MoreHorizontal size={14} />
        </button>
      </div>
      <div className="adset-list">
        <AdsetHeader />
        {campaign.adsets.map(a => (
          <AdsetRow key={a.adset_id} row={a} onChanged={onChanged} />
        ))}
      </div>
    </div>
  );
}
