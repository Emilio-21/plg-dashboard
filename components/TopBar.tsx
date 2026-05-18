'use client';
import Link from 'next/link';
import { Search } from 'lucide-react';

export interface Crumb { label: string; href?: string; }

interface Props {
  crumbs: Crumb[];
  right?: React.ReactNode;
}

export default function TopBar({ crumbs, right }: Props) {
  return (
    <header className="topbar">
      <div className="crumbs">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          const label = last
            ? <span className="here">{c.label}</span>
            : c.href
              ? <Link href={c.href} className="past">{c.label}</Link>
              : <span className="past">{c.label}</span>;
          return (
            <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              {i > 0 && <span className="sep">/</span>}
              {label}
            </span>
          );
        })}
      </div>
      <div className="topbar-right">
        <div className="search-pill">
          <Search size={14} />
          <span>Search campaigns, adsets, creatives…</span>
          <span className="kbd">⌘K</span>
        </div>
        {right}
      </div>
    </header>
  );
}
