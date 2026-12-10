import type { ReactNode } from 'react';

export type StatusTone = 'neutral' | 'positive' | 'warning' | 'danger';

export function StatusPill({
  tone = 'neutral',
  children,
  title,
}: {
  tone?: StatusTone;
  children: ReactNode;
  title?: string;
}) {
  return (
    <span className={`ae-pill ae-pill--${tone}`} title={title}>
      <span className="ae-pill__dot" aria-hidden="true" />
      {children}
    </span>
  );
}
