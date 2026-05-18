'use client';
import { useMemo } from 'react';

export interface RawColumn<T> {
  key: keyof T | string;
  label: string;
  format?: (row: T) => React.ReactNode;
  align?: 'left' | 'right';
}

interface Props<T extends Record<string, unknown>> {
  rows: T[];
  columns: RawColumn<T>[];
  csvFilename?: string;
}

function toCsv<T extends Record<string, unknown>>(rows: T[], columns: RawColumn<T>[]): string {
  const escape = (v: unknown): string => {
    if (v == null) return '';
    const s = String(v);
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const header = columns.map(c => escape(c.label)).join(',');
  const lines = rows.map(r => columns.map(c => escape(r[c.key as keyof T])).join(','));
  return [header, ...lines].join('\n');
}

export default function RawTable<T extends Record<string, unknown>>({
  rows, columns, csvFilename = 'export.csv',
}: Props<T>) {
  const csv = useMemo(() => toCsv(rows, columns), [rows, columns]);
  const download = () => {
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = csvFilename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span className="label-eyebrow">{rows.length} rows</span>
        <button type="button" className="btn" onClick={download}>Export CSV</button>
      </div>
      <div className="card" style={{ overflow: 'auto', maxHeight: 480 }}>
        <table className="tbl">
          <thead>
            <tr>
              {columns.map(c => (
                <th key={String(c.key)} className={c.align === 'right' ? 'num' : ''}>{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {columns.map(c => (
                  <td key={String(c.key)} className={c.align === 'right' ? 'num' : ''}>
                    {c.format ? c.format(r) : String(r[c.key as keyof T] ?? '')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
