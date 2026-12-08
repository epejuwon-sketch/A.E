import type { NavIconName } from './nav-items';

const paths: Record<NavIconName, React.ReactNode> = {
  chat: (
    <>
      <path d="M4.75 5.75A1.75 1.75 0 0 1 6.5 4h11a1.75 1.75 0 0 1 1.75 1.75v7.5A1.75 1.75 0 0 1 17.5 15H9.4l-3.4 3v-3H6.5a1.75 1.75 0 0 1-1.75-1.75z" />
      <path d="M8.5 9h7" />
    </>
  ),
  integrations: (
    <>
      <path d="M9.4 14.6 7.8 16.2a3.1 3.1 0 0 1-4.4-4.4l1.6-1.6" />
      <path d="M14.6 9.4l1.6-1.6a3.1 3.1 0 0 1 4.4 4.4l-1.6 1.6" />
      <path d="M9 15l6-6" />
    </>
  ),
  history: (
    <>
      <circle cx="12" cy="12" r="7.25" />
      <path d="M12 8v4.2l2.8 1.7" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7.5h5.5M15 7.5h5" />
      <path d="M4 16.5h5.5M15 16.5h5" />
      <circle cx="12.25" cy="7.5" r="2.25" />
      <circle cx="12.25" cy="16.5" r="2.25" />
    </>
  ),
  caravan: (
    <>
      <path d="M12 3.5 19 6v5.3c0 4-2.9 7.4-7 8.7-4.1-1.3-7-4.7-7-8.7V6z" />
      <path d="M9.5 11.5h5M12 9v5" />
    </>
  ),
};

export function NavIcon({ name, size = 20 }: { name: NavIconName; size?: number }) {
  return (
    <svg
      className="ae-nav-link__icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}
