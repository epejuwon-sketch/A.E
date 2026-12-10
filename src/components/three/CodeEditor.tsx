'use client';

import { useState } from 'react';

export function CodeEditor({
  source,
  onChange,
  onSave,
  onRegenerate,
  saving,
  dirty,
}: {
  source: string;
  onChange: (source: string) => void;
  onSave: () => void;
  onRegenerate: () => void;
  saving: boolean;
  dirty: boolean;
}) {
  const [showHelp, setShowHelp] = useState(false);
  return (
    <div className="ae-three-panel ae-three-code-panel">
      <div className="ae-three-panel__head">
        <div>
          <p className="ae-three-panel__eyebrow">Procedural source</p>
          <h2>Scene script</h2>
        </div>
        <span className="ae-three-count">{source.length.toLocaleString()} chars</span>
      </div>
      <p className="ae-three-note">
        Scripts run in a restricted server-side VM with no browser, network, filesystem or Node
        APIs. Compiling a script creates a new immutable version.
      </p>
      <textarea
        className="ae-three-code"
        value={source}
        spellCheck={false}
        aria-label="3D scene script"
        onChange={(event) => onChange(event.target.value)}
      />
      <div className="ae-three-actions">
        <button
          type="button"
          className="ae-button ae-button--sm"
          onClick={onSave}
          disabled={saving || !dirty}
        >
          {saving ? 'Compiling…' : 'Compile & save version'}
        </button>
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--quiet"
          onClick={onRegenerate}
        >
          Regenerate from current scene
        </button>
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--quiet"
          onClick={() => setShowHelp((value) => !value)}
        >
          {showHelp ? 'Hide API' : 'Show API'}
        </button>
      </div>
      {showHelp ? (
        <pre className="ae-three-api">
          {`scene({ name, background, grid, shadows, profile, navigation, fog })
camera({ type, position, target, fov, orthoSize, near, far })
light('directional', { name, color, intensity, position, target })
material({ name, color, metalness, roughness, opacity, emissive })
group({ name, parent, position, rotation, scale })
box({ name, parent, size: [w, h, d], segments, material, position })
sphere({ name, radius, segments, rings, material })
cylinder({ name, radiusTop, radiusBottom, height, segments })
cone({ name, radius, height, segments })
plane({ name, width, height, widthSegments, heightSegments })
torus({ name, radius, tube, radialSegments, tubularSegments })
icosahedron({ name, radius, detail })
custom({ name, vertices: [x, y, z, ...], indices: [0, 1, 2] })
model({ name, assetId, format: 'glb' | 'gltf' | 'obj' })
instances(id, [{ position, rotation, scale }])
animate({ name, duration, tracks: [{ objectId, property, keyframes }] })
interact({ name, type, objectId, key, action, axis, speed, distance, message })`}
        </pre>
      ) : null}
    </div>
  );
}
