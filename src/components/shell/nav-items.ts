export type NavIconName = 'chat' | 'integrations' | 'history' | 'settings' | 'caravan';

export interface NavItem {
  href: string;
  label: string;
  icon: NavIconName;
  /** Short label for narrow surfaces. */
  compactLabel: string;
}

export const navItems: readonly NavItem[] = [
  { href: '/chat', label: 'Chat', icon: 'chat', compactLabel: 'Chat' },
  {
    href: '/integrations',
    label: 'Integrations',
    icon: 'integrations',
    compactLabel: 'Integrations',
  },
  { href: '/history', label: 'History', icon: 'history', compactLabel: 'History' },
  { href: '/settings', label: 'Settings', icon: 'settings', compactLabel: 'Settings' },
  { href: '/caravan', label: 'CARAVAN', icon: 'caravan', compactLabel: 'CARAVAN' },
];
