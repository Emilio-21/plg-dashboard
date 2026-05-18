'use client';
import { useState } from 'react';
import { useToast } from './Toast';
import ConfirmModal from './ConfirmModal';

interface Props {
  accountLabel: string;
  adsetId: string;
  adsetName: string;
  status: string | null | undefined;   // current effective_status
  onChanged?: () => void;
  /** Skip confirm modal — used in bulk-edit pages where caller already confirmed. */
  skipConfirm?: boolean;
}

const ACTIVE = new Set(['ACTIVE']);

export default function PowerToggle({
  accountLabel, adsetId, adsetName, status, onChanged, skipConfirm,
}: Props) {
  const { toast } = useToast();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const isOn = status ? ACTIVE.has(status) : false;
  const next: 'ACTIVE' | 'PAUSED' = isOn ? 'PAUSED' : 'ACTIVE';
  const verb = isOn ? 'Pause' : 'Resume';

  const submit = async () => {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/meta/adset/${adsetId}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountLabel, adsetName, status: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `${verb} failed`);
      toast(`${verb}d ${adsetName}`, 'success');
      onChanged?.();
    } catch (e) {
      toast(e instanceof Error ? e.message : `${verb} failed`, 'error');
    } finally {
      setSubmitting(false);
      setConfirmOpen(false);
    }
  };

  const onClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (submitting) return;
    if (skipConfirm) { submit(); return; }
    setConfirmOpen(true);
  };

  return (
    <>
      <button
        type="button"
        className="power-toggle"
        role="switch"
        aria-checked={isOn}
        data-on={isOn ? '1' : '0'}
        disabled={submitting}
        onClick={onClick}
        title={isOn ? 'Active — click to pause' : 'Paused — click to resume'}
      >
        <span className="power-track">
          <span className="power-thumb" />
        </span>
      </button>
      <ConfirmModal
        open={confirmOpen}
        title={`${verb} adset?`}
        body={
          <>
            <div className="mono" style={{ fontSize: 12, color: 'var(--fg)' }}>{adsetName}</div>
            <div style={{ marginTop: 8, color: 'var(--muted)' }}>
              {isOn
                ? 'Stops delivery immediately on Meta. Resume any time.'
                : 'Resumes delivery on Meta with its current budget.'}
            </div>
          </>
        }
        confirmLabel={submitting ? 'Working…' : verb}
        danger={isOn}
        onConfirm={submit}
        onCancel={() => !submitting && setConfirmOpen(false)}
      />
    </>
  );
}
