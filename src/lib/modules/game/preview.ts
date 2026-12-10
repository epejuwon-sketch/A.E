import type { GameRuntimeProject } from './types';

const PREVIEW_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'media-src data: blob:',
  'connect-src data: blob:',
  "worker-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const EXPORT_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'media-src data: blob:',
  'connect-src data: blob:',
  "worker-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function serialize(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

function shell(input: {
  title: string;
  csp: string;
  payload: string;
  script: string;
  exportMode: boolean;
}): string {
  const marker = input.exportMode
    ? '<meta name="ae-game-build" content="standalone" />'
    : '<meta name="ae-game-build" content="preview" />';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no" />
<meta name="theme-color" content="#050506" />
<meta http-equiv="Content-Security-Policy" content="${input.csp}" />
${marker}
<title>${escapeHtml(input.title)}</title>
<style>
html, body { margin: 0; height: 100%; background: #050506; overflow: hidden; }
#ae-game-root { position: fixed; inset: 0; }
</style>
</head>
<body>
<div id="ae-game-root"></div>
<noscript>This game needs JavaScript.</noscript>
<script>window.__AE_GAME_RUNTIME__ = ${input.payload};</script>
${input.script}
</body>
</html>`;
}

export function buildPreviewHtml(
  runtimeProject: GameRuntimeProject,
  runtimeSource: string,
): string {
  const source = runtimeSource.replace(/<\/script/gi, '<\\/script');
  return shell({
    title: runtimeProject.project.title,
    csp: PREVIEW_CSP,
    payload: serialize(runtimeProject),
    script: `<script>/* A E Game runtime ${runtimeProject.runtimeVersion} */\n${source}</script>`,
    exportMode: false,
  });
}

export function buildExportHtml(
  runtimeProject: GameRuntimeProject,
  runtimeSource: string,
  metadata: { buildId: string; builtAt: string },
): string {
  const source = runtimeSource.replace(/<\/script/gi, '<\\/script');
  return shell({
    title: runtimeProject.project.title,
    csp: EXPORT_CSP,
    payload: serialize(runtimeProject),
    script: `<script>/* A E Game runtime ${runtimeProject.runtimeVersion}; build ${metadata.buildId}; ${metadata.builtAt} */\n${source}</script>`,
    exportMode: true,
  });
}
