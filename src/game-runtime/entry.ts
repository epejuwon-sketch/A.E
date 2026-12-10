import type { GameRuntimeProject } from '../lib/modules/game/types';

import { GameRuntime } from './runtime';

declare global {
  interface Window {
    __AE_GAME_RUNTIME__?: GameRuntimeProject;
    __AE_GAME_DEBUG__?: {
      snapshot: () => ReturnType<GameRuntime['snapshot']>;
    };
  }
}

function fail(message: string): void {
  const root = document.getElementById('ae-game-root');
  if (!root) return;
  root.replaceChildren();
  const panel = document.createElement('div');
  panel.style.cssText =
    'position:fixed;inset:0;display:grid;place-items:center;padding:2rem;background:#050506;color:#f4f1e8;font-family:Inter,system-ui,sans-serif;text-align:center';
  const heading = document.createElement('h1');
  heading.style.cssText = 'font-size:1.2rem;margin:0 0 0.6rem';
  heading.textContent = 'Game unavailable';
  const body = document.createElement('p');
  body.style.cssText = 'max-width:32rem;color:rgba(244,241,232,0.7);line-height:1.5';
  body.textContent = message;
  panel.append(heading, body);
  root.appendChild(panel);
  document.body.dataset.aeGameReady = 'false';
  document.body.dataset.aeStatus = 'error';
}

try {
  const payload = window.__AE_GAME_RUNTIME__;
  if (!payload) throw new Error('The game payload is missing.');
  const runtime = new GameRuntime(payload);
  window.__AE_GAME_DEBUG__ = { snapshot: () => runtime.snapshot() };
  document.body.dataset.aeGameReady = 'true';
} catch (error) {
  fail(error instanceof Error ? error.message : 'The game runtime could not start.');
}
