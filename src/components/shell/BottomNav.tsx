'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { NavIcon } from './NavIcon';
import { navItems } from './nav-items';

export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav className="ae-tabbar" aria-label="Primary">
      {navItems.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            className="ae-tab"
            aria-current={active ? 'page' : undefined}
          >
            <NavIcon name={item.icon} size={20} />
            <span className="ae-tab__label">{item.compactLabel}</span>
          </Link>
        );
      })}
    </nav>
  );
}
