'use client';

import type {
  ThreeGeometryType,
  ThreeSceneDocument,
  ThreeSceneObject,
} from '@/lib/modules/three/types';

const ADDABLE: Array<{ type: ThreeGeometryType; label: string }> = [
  { type: 'box', label: 'Box' },
  { type: 'sphere', label: 'Sphere' },
  { type: 'cylinder', label: 'Cylinder' },
  { type: 'cone', label: 'Cone' },
  { type: 'plane', label: 'Plane' },
  { type: 'torus', label: 'Torus' },
  { type: 'icosahedron', label: 'Icosahedron' },
];

function depthOf(object: ThreeSceneObject, byId: Map<string, ThreeSceneObject>): number {
  let depth = 0;
  let current = object;
  const seen = new Set<string>();
  while (current.parentId && !seen.has(current.parentId)) {
    seen.add(current.parentId);
    const parent = byId.get(current.parentId);
    if (!parent) break;
    depth += 1;
    current = parent;
  }
  return Math.min(depth, 8);
}

export function SceneTree({
  scene,
  selectedId,
  onSelect,
  onAdd,
  onAddGroup,
  onDuplicate,
  onDelete,
}: {
  scene: ThreeSceneDocument;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onAdd: (type: ThreeGeometryType) => void;
  onAddGroup: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const byId = new Map(scene.objects.map((object) => [object.id, object]));
  const selected = selectedId ? byId.get(selectedId) : null;
  return (
    <div className="ae-three-panel">
      <div className="ae-three-panel__head">
        <div>
          <p className="ae-three-panel__eyebrow">Hierarchy</p>
          <h2>Scene objects</h2>
        </div>
        <span className="ae-three-count">{scene.objects.length}</span>
      </div>
      <div className="ae-three-add" role="group" aria-label="Add a procedural primitive">
        {ADDABLE.map((entry) => (
          <button
            key={entry.type}
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={() => onAdd(entry.type)}
          >
            {entry.label}
          </button>
        ))}
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--quiet"
          onClick={onAddGroup}
        >
          Group
        </button>
      </div>
      {scene.objects.length === 0 ? (
        <p className="ae-three-empty">The scene is empty. Add a primitive or generate a scene.</p>
      ) : (
        <ul className="ae-three-tree" aria-label="Scene hierarchy">
          {scene.objects.map((object) => (
            <li key={object.id}>
              <button
                type="button"
                className={`ae-three-tree__item${selectedId === object.id ? ' is-selected' : ''}`}
                style={{ paddingLeft: `${12 + depthOf(object, byId) * 14}px` }}
                onClick={() => onSelect(object.id)}
                aria-pressed={selectedId === object.id}
              >
                <span
                  className={`ae-three-tree__dot ae-three-tree__dot--${object.type}`}
                  aria-hidden="true"
                />
                <span className="ae-three-tree__name">{object.name}</span>
                <span className="ae-three-tree__type">{object.type}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="ae-three-actions">
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--quiet"
          onClick={onDuplicate}
          disabled={!selected}
        >
          Duplicate
        </button>
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--danger"
          onClick={onDelete}
          disabled={!selected}
        >
          Delete
        </button>
      </div>
    </div>
  );
}
