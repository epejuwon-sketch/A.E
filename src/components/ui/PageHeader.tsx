import type { ReactNode } from 'react';

export function PageHeader({
  eyebrow,
  title,
  children,
  aside,
}: {
  eyebrow: string;
  title: string;
  children?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <header className="ae-page-header">
      <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
        <span className="ae-eyebrow">{eyebrow}</span>
        {aside}
      </div>
      <h1 className="ae-title">{title}</h1>
      {children ? <p className="ae-lede">{children}</p> : null}
    </header>
  );
}
