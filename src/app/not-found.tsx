import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="ae-main" id="main">
      <div className="ae-page">
        <div className="ae-page__inner">
          <div className="ae-empty">
            <span className="ae-empty__mark ae-wordmark" aria-hidden="true">
              A E
            </span>
            <h1 className="ae-empty__title">Nothing here</h1>
            <p className="ae-empty__body">
              This route does not exist in A E. Return to the conversation to continue.
            </p>
            <Link className="ae-button ae-button--primary" href="/chat">
              Back to chat
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
