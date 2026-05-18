'use client';
import { useState } from 'react';
import { useToast } from './Toast';
import ConfirmModal from './ConfirmModal';

interface Props {
  accountLabel: string;
  adsetId: string;
  adsetName: string;
  currentBudget: number;
  disabled?: boolean;
  onUpdated?: (newBudget: number) => void;
}

export default function BudgetEditor({
  accountLabel, adsetId, adsetName, currentBudget, disabled, onUpdated,
}: Props) {
  const { toast } = useToast();
  const [value, setValue] = useState(String(currentBudget || 0));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) {
      toast('Invalid budget', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/meta/adset/${adsetId}/budget`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountLabel, adsetName,
          oldBudget: currentBudget, newBudget: n,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed');
      toast(`Budget set to $${n.toFixed(2)}`, 'success');
      onUpdated?.(n);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Failed', 'error');
    } finally {
      setSubmitting(false);
      setConfirmOpen(false);
    }
  };

  const onBlur = () => {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0 || n === currentBudget) {
      setValue(String(currentBudget || 0));
      return;
    }
    setConfirmOpen(true);
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
    if (e.key === 'Escape') { setValue(String(currentBudget || 0)); (e.target as HTMLInputElement).blur(); }
  };

  return (
    <>
      <input
        type="number"
        step="0.01"
        min="0"
        className="budget-input"
        value={value}
        onChange={e => setValue(e.target.value)}
        onClick={e => e.stopPropagation()}
        onBlur={onBlur}
        onKeyDown={onKey}
        disabled={disabled || submitting}
        title="Daily budget — edit and press Enter"
      />
      <ConfirmModal
        open={confirmOpen}
        title="Update daily budget?"
        body={
          <>
            <div className="mono" style={{ fontSize: 12, color: 'var(--fg)' }}>{adsetName}</div>
            <div className="mono" style={{ marginTop: 10, fontSize: 13 }}>
              <span style={{ color: 'var(--muted)' }}>${(currentBudget || 0).toFixed(2)}</span>
              <span style={{ margin: '0 8px', color: 'var(--dim)' }}>→</span>
              <span style={{ color: 'var(--fg)', fontWeight: 600 }}>${Number(value).toFixed(2)}</span>
            </div>
          </>
        }
        confirmLabel={submitting ? 'Updating…' : 'Update'}
        onCancel={() => { setConfirmOpen(false); setValue(String(currentBudget || 0)); }}
        onConfirm={submit}
      />
    </>
  );
}
