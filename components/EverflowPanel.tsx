'use client';
import { useState } from 'react';
import { Clipboard, Check, RefreshCw } from 'lucide-react';
import { parseEverflow, type EverflowParseResult } from '@/lib/everflow';

interface Props {
  onParsed: (parsed: EverflowParseResult, raw: string) => void;
}

export default function EverflowPanel({ onParsed }: Props) {
  const [raw, setRaw] = useState('');
  const [parsed, setParsed] = useState<EverflowParseResult | null>(null);
  const [open, setOpen] = useState(false);

  const handleParse = () => {
    const p = parseEverflow(raw);
    setParsed(p);
    onParsed(p, raw);
  };

  const hasData = !!parsed && parsed.rows.length > 0;

  return (
    <div className={`paste-box ${hasData ? 'has-data' : ''}`}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
        <Clipboard className="icon" />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ color: 'var(--fg-2)', fontSize: 13 }}>
            {hasData ? 'Everflow data parsed' : 'Paste Everflow report'}
          </span>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--muted)' }}>
            {hasData
              ? <>
                  {parsed!.offer && <>offer: <strong style={{ color: 'var(--fg-2)' }}>{parsed!.offer}</strong> · </>}
                  {parsed!.rows.length} rows · ${parsed!.totalRevenue.toFixed(2)} rev · {parsed!.totalEvents} events
                </>
              : 'Format: name,revenue,events — supports __OFFER__ and __TOTAL__ markers'}
          </span>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          {hasData && (
            <span className="status" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Check size={12} /> Synced
            </span>
          )}
          <button type="button" className="btn ghost" onClick={() => setOpen(!open)}>
            {open ? 'Hide' : (hasData ? 'Re-paste' : 'Open')}
          </button>
        </div>
      </div>
      {open && (
        <>
          <textarea
            value={raw}
            onChange={e => setRaw(e.target.value)}
            placeholder={'__OFFER__,ACA - Health Plans Subsidy,1230.07,75\nE-C01-SUS-FLEXERV1-0518-1-7STATES,101.40,5\n...'}
            className="paste-textarea"
          />
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button type="button" className="btn primary" onClick={handleParse}>
              <RefreshCw size={12} /> Parse
            </button>
            <button type="button" className="btn ghost" onClick={() => { setRaw(''); setParsed(null); onParsed({ offer: null, totalRevenue: 0, totalEvents: 0, rows: [] }, ''); }}>
              Clear
            </button>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--muted)', marginLeft: 'auto' }}>
              {raw.split('\n').filter(l => l.trim()).length} lines
            </span>
          </div>
        </>
      )}
    </div>
  );
}
