'use client';

import { useEffect, useRef, useState } from 'react';

import type { ThreeSceneDocument, ThreeSceneMetrics } from '@/lib/modules/three/types';

import type { GameState, ThreeViewportHandle } from './renderer';

export function ThreeViewport({
  scene,
  metrics,
  selectedId,
  onSelect,
  onTransform,
  onHandle,
  animationId,
  animationTime,
  playing,
}: {
  scene: ThreeSceneDocument;
  metrics: ThreeSceneMetrics;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onTransform: (
    id: string,
    transform: {
      position: [number, number, number];
      rotation: [number, number, number];
      scale: [number, number, number];
    },
  ) => void;
  onHandle: (handle: ThreeViewportHandle | null) => void;
  animationId: string | null;
  animationTime: number;
  playing: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<ThreeViewportHandle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [game, setGame] = useState<GameState>({
    score: 0,
    collected: [],
    message: '',
    resetCount: 0,
  });
  const callbacks = useRef({ onSelect, onTransform });
  useEffect(() => {
    callbacks.current = { onSelect, onTransform };
  }, [onSelect, onTransform]);
  const initial = useRef(scene);

  useEffect(() => {
    let cancelled = false;
    const container = containerRef.current;
    if (!container) return;
    void import('./renderer')
      .then(({ createThreeViewport }) => {
        if (cancelled) return;
        const handle = createThreeViewport(container, initial.current, {
          onSelect: (id) => callbacks.current.onSelect(id),
          onTransform: (id, transform) => callbacks.current.onTransform(id, transform),
          onGameState: (state) => setGame(state),
        });
        handleRef.current = handle;
        onHandle(handle);
        setError(null);
      })
      .catch(() => {
        if (!cancelled) {
          setError(
            'This browser could not start WebGL. Enable hardware acceleration or open A E in a WebGL-capable browser.',
          );
        }
      });
    return () => {
      cancelled = true;
      handleRef.current?.dispose();
      handleRef.current = null;
      onHandle(null);
    };
  }, [onHandle]);

  useEffect(() => {
    handleRef.current?.update(scene, selectedId);
  }, [scene, selectedId]);

  useEffect(() => {
    handleRef.current?.setAnimationTime(animationId, animationTime);
  }, [animationId, animationTime, playing]);

  const interactions = scene.interactions.length;
  const firstPerson = scene.settings.navigation === 'first_person';

  return (
    <section className="ae-three-viewport" aria-label="3D viewport">
      <div className="ae-three-viewport__canvas" ref={containerRef} data-testid="three-viewport" />
      {error ? (
        <div className="ae-three-viewport__error" role="alert">
          <strong>3D preview unavailable</strong>
          <p>{error}</p>
        </div>
      ) : null}
      <div className="ae-three-viewport__meta" aria-live="polite">
        <span>{scene.settings.renderProfile} profile</span>
        <span>{metrics.objectCount} objects</span>
        <span>{metrics.triangleCount.toLocaleString()} triangles</span>
        <span>{firstPerson ? 'first-person' : 'orbit'}</span>
      </div>
      {firstPerson ? (
        <p className="ae-three-viewport__hint">
          Drag to look. Use W A S D or arrow keys to move. Click collectibles to interact.
        </p>
      ) : null}
      {interactions > 0 ? (
        <div className="ae-three-hud" data-testid="three-game-hud">
          <span className="ae-three-hud__score">Score {game.score}</span>
          {game.message ? <span className="ae-three-hud__message">{game.message}</span> : null}
        </div>
      ) : null}
    </section>
  );
}
