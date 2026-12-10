'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';

interface Telemetry {
  status?: string;
  levelName?: string;
  score?: number;
  health?: number;
  fps?: number;
  collectibles?: number;
  collectibleTotal?: number;
  objective?: string;
  quizIndex?: number;
  quizTotal?: number;
}

export function GamePreview({
  projectId,
  version,
  compact = false,
}: {
  projectId: string;
  version: number;
  compact?: boolean;
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [nonce, setNonce] = useState(0);
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const src = useMemo(
    () => `/api/game-studio/projects/${projectId}/preview?v=${version}&n=${nonce}`,
    [nonce, projectId, version],
  );

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data as {
        source?: string;
        type?: string;
        payload?: Telemetry;
        message?: string;
      } | null;
      if (!data || data.source !== 'ae-game-studio') return;
      if (data.type === 'telemetry' && data.payload) setTelemetry(data.payload);
      if (data.type === 'runtime-error') setRuntimeError(data.message ?? 'The game stopped.');
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  function restart() {
    setRuntimeError(null);
    setTelemetry(null);
    setNonce((value) => value + 1);
  }

  return (
    <section className={`ae-game-preview ${compact ? 'is-compact' : ''}`} aria-label="Game preview">
      <div className="ae-game-preview__bar">
        <div className="ae-game-preview__state">
          <StatusPill tone={runtimeError ? 'warning' : telemetry ? 'positive' : 'neutral'}>
            {runtimeError ? 'runtime error' : (telemetry?.status ?? 'ready')}
          </StatusPill>
          {telemetry?.levelName ? <span>{telemetry.levelName}</span> : null}
          {typeof telemetry?.score === 'number' ? <span>Score {telemetry.score}</span> : null}
          {typeof telemetry?.health === 'number' ? <span>Health {telemetry.health}</span> : null}
          {typeof telemetry?.fps === 'number' ? <span>{telemetry.fps} fps</span> : null}
          {typeof telemetry?.collectibles === 'number' ? (
            <span>
              {telemetry.collectibles}/{telemetry.collectibleTotal ?? '?'} collected
            </span>
          ) : null}
          {telemetry?.objective ? <span>{telemetry.objective}</span> : null}
        </div>
        <button
          className="ae-button ae-button--sm ae-button--quiet"
          type="button"
          onClick={restart}
        >
          Restart
        </button>
      </div>
      {runtimeError ? (
        <p className="ae-game-error" role="alert">
          {runtimeError}
        </p>
      ) : null}
      <div className="ae-game-preview__frame">
        <iframe
          ref={frameRef}
          key={nonce}
          title="Playable game preview"
          src={src}
          sandbox="allow-scripts allow-pointer-lock"
          allow="autoplay; fullscreen"
          referrerPolicy="no-referrer"
        />
      </div>
      <p className="ae-game-preview__hint">
        Arrow keys or WASD to move. Space to jump or act. Tap the on-screen controls on touch
        devices. Escape pauses.
      </p>
    </section>
  );
}
