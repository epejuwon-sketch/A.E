'use client';

import { useEffect } from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // The client only receives a digest; server logs carry the detail.
    console.error('Unhandled interface error', error.digest);
  }, [error.digest]);

  return (
    <main className="ae-main" id="main">
      <div className="ae-page">
        <div className="ae-page__inner">
          <div className="ae-empty">
            <h1 className="ae-empty__title">Something interrupted</h1>
            <p className="ae-empty__body">
              A E could not finish rendering this view. The failure was logged without exposing any
              private detail.
            </p>
            <button type="button" className="ae-button ae-button--primary" onClick={reset}>
              Try again
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
