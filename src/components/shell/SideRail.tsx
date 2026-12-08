'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { providerDescription, providerLabel, providerTone } from '@/components/ui/provider';
import type { ProviderConnectionState } from '@/lib/modules/intelligence';

import { NavIcon } from './NavIcon';
import { navItems } from './nav-items';

export function SideRail({
  providerState,
  version,
}: {
  providerState: ProviderConnectionState;
  version: string;
}) {
  const pathname = usePathname();

  return (
    <aside className="ae-rail" aria-label="A E">
      <div className="ae-rail__brand">
        <Link href="/chat" className="ae-wordmark" aria-label="A E, go to chat">
          A E
        </Link>
        <span className="ae-rail__tagline">Personal intelligence</span>
      </div>

      <nav className="ae-rail__nav" aria-label="Primary">
        {navItems.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className="ae-nav-link"
              aria-current={active ? 'page' : undefined}
              title={item.label}
            >
              <NavIcon name={item.icon} />
              <span className="ae-nav-link__label">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="ae-rail__footer">
        <span
          className={`ae-pill ae-pill--${providerTone(providerState)}`}
          title={providerDescription(providerState)}
        >
          <span className="ae-pill__dot" aria-hidden="true" />
          <span className="ae-pill__label">{providerLabel(providerState)}</span>
        </span>
        <span className="ae-rail__footer-label">Version {version}</span>
      </div>
    </aside>
  );
}
