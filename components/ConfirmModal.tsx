'use client';
import { useEffect } from 'react';

interface Props {
  open: boolean;
  title: string;
  body?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmModal({
  open, title, body,
  confirmLabel = 'Confirm', cancelLabel = 'Cancel',
  danger = false, onConfirm, onCancel,
}: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;
  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--hairline)' }}>
          <h2 className="display" style={{ margin: 0, fontSize: 20 }}>{title}</h2>
        </div>
        {body && (
          <div style={{ padding: '16px 18px', fontSize: 13, color: 'var(--fg-2)' }}>
            {body}
          </div>
        )}
        <div style={{
          padding: '10px 16px', borderTop: '1px solid var(--hairline)',
          display: 'flex', justifyContent: 'flex-end', gap: 8,
        }}>
          <button type="button" className="btn ghost" onClick={onCancel}>{cancelLabel}</button>
          <button
            type="button"
            className={`btn ${danger ? '' : 'primary'}`}
            style={danger ? { background: 'var(--red-bg)', color: 'var(--red-fg)', borderColor: 'var(--red-track)' } : undefined}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
