'use client';
import { createContext, useCallback, useContext, useState } from 'react';

type ToastKind = 'success' | 'error' | 'info';
interface Toast { id: number; kind: ToastKind; message: string; }

interface Ctx { toast: (message: string, kind?: ToastKind) => void; }
const ToastContext = createContext<Ctx | null>(null);

const TONE: Record<ToastKind, { bg: string; fg: string; border: string }> = {
  success: { bg: 'var(--green-bg)', fg: 'var(--green-fg)', border: 'var(--green-track)' },
  error:   { bg: 'var(--red-bg)',   fg: 'var(--red-fg)',   border: 'var(--red-track)'   },
  info:    { bg: 'var(--blue-bg)',  fg: 'var(--blue-fg)',  border: 'var(--blue-track)'  },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);

  const toast = useCallback((message: string, kind: ToastKind = 'info') => {
    const id = Date.now() + Math.random();
    setItems(prev => [...prev, { id, kind, message }]);
    setTimeout(() => setItems(prev => prev.filter(t => t.id !== id)), 4000);
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div style={{
        position: 'fixed', bottom: 16, right: 16, zIndex: 60,
        display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 380,
      }}>
        {items.map(t => {
          const tone = TONE[t.kind];
          return (
            <div
              key={t.id}
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: 12,
                padding: '8px 12px',
                borderRadius: 6,
                background: tone.bg,
                color: tone.fg,
                border: `1px solid ${tone.border}`,
                boxShadow: 'var(--shadow-2)',
              }}
            >
              {t.message}
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): Ctx {
  const ctx = useContext(ToastContext);
  if (!ctx) return { toast: () => {} };
  return ctx;
}
