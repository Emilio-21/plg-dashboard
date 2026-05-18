'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Activity, Layers, ListChecks, Settings, Bell } from 'lucide-react';

const NAV = [
  { href: '/',          label: 'Live',      icon: Activity },
  { href: '/creatives', label: 'Creatives', icon: Layers },
  { href: '/actions',   label: 'Actions',   icon: ListChecks },
];

const UTILS = [
  { href: '/alerts',   label: 'Alerts',   icon: Bell },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export default function Sidebar() {
  const pathname = usePathname() || '/';

  const isActive = (href: string) => {
    if (href === '/') return pathname === '/';
    return pathname === href || pathname.startsWith(href + '/');
  };

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">P</div>
        <div className="brand-text">
          <span className="name">Pacific Lead Group</span>
          <span className="sub">Meta · Ops</span>
        </div>
      </div>

      <div className="nav-section-label">Dashboard</div>
      {NAV.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          className="nav-item"
          aria-current={isActive(href) ? 'page' : undefined}
        >
          <Icon />
          <span>{label}</span>
        </Link>
      ))}

      <div className="nav-section-label">Tools</div>
      {UTILS.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          className="nav-item"
          aria-current={isActive(href) ? 'page' : undefined}
        >
          <Icon />
          <span>{label}</span>
        </Link>
      ))}

      <div style={{ flex: 1 }} />

      <div className="nav-section-label">Account</div>
      <div className="nav-item" style={{ gap: 8 }}>
        <div style={{
          width: 22, height: 22, borderRadius: 6,
          background: 'linear-gradient(135deg, oklch(0.5 0.12 250), oklch(0.6 0.14 200))',
          color: 'white', display: 'grid', placeItems: 'center',
          fontSize: 11, fontWeight: 600,
        }}>E</div>
        <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.15 }}>
          <span style={{ fontSize: 12.5 }}>Emilio</span>
          <span style={{ fontSize: 10, color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>plg.ops</span>
        </div>
      </div>
    </aside>
  );
}
