'use client';

import type {
  ThreeGeometry,
  ThreeMaterial,
  ThreeSceneDocument,
  ThreeSceneObject,
} from '@/lib/modules/three/types';

function NumberField({
  label,
  value,
  step = 0.1,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  step?: number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="ae-three-field">
      <span>{label}</span>
      <input
        type="number"
        inputMode="decimal"
        value={Number.isFinite(value) ? value : 0}
        step={step}
        min={min}
        max={max}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (Number.isFinite(next)) onChange(next);
        }}
      />
    </label>
  );
}

function VectorField({
  label,
  value,
  step = 0.1,
  onChange,
}: {
  label: string;
  value: [number, number, number];
  step?: number;
  onChange: (value: [number, number, number]) => void;
}) {
  return (
    <fieldset className="ae-three-vector">
      <legend>{label}</legend>
      <div>
        {(['x', 'y', 'z'] as const).map((axis, index) => (
          <label key={axis} className="ae-three-field">
            <span>{axis.toUpperCase()}</span>
            <input
              type="number"
              inputMode="decimal"
              value={value[index] ?? 0}
              step={step}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (!Number.isFinite(next)) return;
                const updated: [number, number, number] = [...value];
                updated[index] = next;
                onChange(updated);
              }}
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function geometryFields(
  geometry: ThreeGeometry,
  onChange: (geometry: ThreeGeometry) => void,
): React.ReactNode {
  if (geometry.type === 'box') {
    return (
      <div className="ae-three-grid2">
        <NumberField
          label="Width"
          value={geometry.width}
          min={0.01}
          onChange={(width) => onChange({ ...geometry, width })}
        />
        <NumberField
          label="Height"
          value={geometry.height}
          min={0.01}
          onChange={(height) => onChange({ ...geometry, height })}
        />
        <NumberField
          label="Depth"
          value={geometry.depth}
          min={0.01}
          onChange={(depth) => onChange({ ...geometry, depth })}
        />
        <NumberField
          label="Segments"
          value={geometry.widthSegments}
          step={1}
          min={1}
          max={64}
          onChange={(widthSegments) =>
            onChange({
              ...geometry,
              widthSegments: Math.round(widthSegments),
              heightSegments: Math.round(widthSegments),
              depthSegments: Math.round(widthSegments),
            })
          }
        />
      </div>
    );
  }
  if (geometry.type === 'sphere') {
    return (
      <div className="ae-three-grid2">
        <NumberField
          label="Radius"
          value={geometry.radius}
          min={0.01}
          onChange={(radius) => onChange({ ...geometry, radius })}
        />
        <NumberField
          label="Segments"
          value={geometry.widthSegments}
          step={1}
          min={3}
          max={128}
          onChange={(widthSegments) =>
            onChange({ ...geometry, widthSegments: Math.round(widthSegments) })
          }
        />
        <NumberField
          label="Rings"
          value={geometry.heightSegments}
          step={1}
          min={2}
          max={96}
          onChange={(heightSegments) =>
            onChange({ ...geometry, heightSegments: Math.round(heightSegments) })
          }
        />
      </div>
    );
  }
  if (geometry.type === 'cylinder') {
    return (
      <div className="ae-three-grid2">
        <NumberField
          label="Top radius"
          value={geometry.radiusTop}
          min={0}
          onChange={(radiusTop) => onChange({ ...geometry, radiusTop })}
        />
        <NumberField
          label="Bottom radius"
          value={geometry.radiusBottom}
          min={0}
          onChange={(radiusBottom) => onChange({ ...geometry, radiusBottom })}
        />
        <NumberField
          label="Height"
          value={geometry.height}
          min={0.01}
          onChange={(height) => onChange({ ...geometry, height })}
        />
        <NumberField
          label="Segments"
          value={geometry.radialSegments}
          step={1}
          min={3}
          max={128}
          onChange={(radialSegments) =>
            onChange({ ...geometry, radialSegments: Math.round(radialSegments) })
          }
        />
      </div>
    );
  }
  if (geometry.type === 'cone') {
    return (
      <div className="ae-three-grid2">
        <NumberField
          label="Radius"
          value={geometry.radius}
          min={0.01}
          onChange={(radius) => onChange({ ...geometry, radius })}
        />
        <NumberField
          label="Height"
          value={geometry.height}
          min={0.01}
          onChange={(height) => onChange({ ...geometry, height })}
        />
        <NumberField
          label="Segments"
          value={geometry.radialSegments}
          step={1}
          min={3}
          max={128}
          onChange={(radialSegments) =>
            onChange({ ...geometry, radialSegments: Math.round(radialSegments) })
          }
        />
      </div>
    );
  }
  if (geometry.type === 'plane') {
    return (
      <div className="ae-three-grid2">
        <NumberField
          label="Width"
          value={geometry.width}
          min={0.01}
          onChange={(width) => onChange({ ...geometry, width })}
        />
        <NumberField
          label="Height"
          value={geometry.height}
          min={0.01}
          onChange={(height) => onChange({ ...geometry, height })}
        />
      </div>
    );
  }
  if (geometry.type === 'torus') {
    return (
      <div className="ae-three-grid2">
        <NumberField
          label="Radius"
          value={geometry.radius}
          min={0.01}
          onChange={(radius) => onChange({ ...geometry, radius })}
        />
        <NumberField
          label="Tube"
          value={geometry.tube}
          min={0.01}
          onChange={(tube) => onChange({ ...geometry, tube })}
        />
        <NumberField
          label="Radial"
          value={geometry.radialSegments}
          step={1}
          min={3}
          max={64}
          onChange={(radialSegments) =>
            onChange({ ...geometry, radialSegments: Math.round(radialSegments) })
          }
        />
        <NumberField
          label="Tubular"
          value={geometry.tubularSegments}
          step={1}
          min={3}
          max={256}
          onChange={(tubularSegments) =>
            onChange({ ...geometry, tubularSegments: Math.round(tubularSegments) })
          }
        />
      </div>
    );
  }
  if (geometry.type === 'icosahedron') {
    return (
      <div className="ae-three-grid2">
        <NumberField
          label="Radius"
          value={geometry.radius}
          min={0.01}
          onChange={(radius) => onChange({ ...geometry, radius })}
        />
        <NumberField
          label="Detail"
          value={geometry.detail}
          step={1}
          min={0}
          max={5}
          onChange={(detail) => onChange({ ...geometry, detail: Math.round(detail) })}
        />
      </div>
    );
  }
  return (
    <p className="ae-three-note">
      Custom mesh: {Math.floor(geometry.vertices.length / 3)} vertices,{' '}
      {Math.floor(geometry.indices.length / 3)} triangles.
    </p>
  );
}

export function Inspector({
  scene,
  object,
  textures,
  onUpdateObject,
  onUpdateMaterial,
}: {
  scene: ThreeSceneDocument;
  object: ThreeSceneObject | null;
  textures: Array<{ id: string; name: string }>;
  onUpdateObject: (patch: Partial<ThreeSceneObject>) => void;
  onUpdateMaterial: (id: string, patch: Partial<ThreeMaterial>) => void;
}) {
  if (!object) {
    return (
      <div className="ae-three-panel">
        <div className="ae-three-panel__head">
          <div>
            <p className="ae-three-panel__eyebrow">Inspector</p>
            <h2>Nothing selected</h2>
          </div>
        </div>
        <p className="ae-three-empty">Select an object in the viewport or hierarchy to edit it.</p>
      </div>
    );
  }
  const material = object.materialId
    ? (scene.materials.find((entry) => entry.id === object.materialId) ?? null)
    : null;
  return (
    <div className="ae-three-panel">
      <div className="ae-three-panel__head">
        <div>
          <p className="ae-three-panel__eyebrow">Inspector</p>
          <h2>{object.name}</h2>
        </div>
        <span className="ae-three-count">{object.type}</span>
      </div>
      <label className="ae-three-field">
        <span>Name</span>
        <input
          type="text"
          value={object.name}
          maxLength={120}
          onChange={(event) => onUpdateObject({ name: event.target.value })}
        />
      </label>
      <div className="ae-three-grid2">
        <label className="ae-three-field">
          <span>Material</span>
          <select
            value={object.materialId ?? ''}
            onChange={(event) => onUpdateObject({ materialId: event.target.value || null })}
          >
            <option value="">Default</option>
            {scene.materials.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
        <label className="ae-three-field">
          <span>Category</span>
          <input
            type="text"
            value={object.category}
            maxLength={60}
            onChange={(event) => onUpdateObject({ category: event.target.value })}
          />
        </label>
      </div>
      <VectorField
        label="Position"
        value={object.position}
        onChange={(position) => onUpdateObject({ position })}
      />
      <VectorField
        label="Rotation (radians)"
        value={object.rotation}
        onChange={(rotation) => onUpdateObject({ rotation })}
      />
      <VectorField
        label="Scale"
        value={object.scale}
        onChange={(scale) => onUpdateObject({ scale })}
      />
      <div className="ae-three-toggles">
        <label>
          <input
            type="checkbox"
            checked={object.visible}
            onChange={(event) => onUpdateObject({ visible: event.target.checked })}
          />
          Visible
        </label>
        <label>
          <input
            type="checkbox"
            checked={object.castShadow}
            onChange={(event) => onUpdateObject({ castShadow: event.target.checked })}
          />
          Cast shadow
        </label>
        <label>
          <input
            type="checkbox"
            checked={object.receiveShadow}
            onChange={(event) => onUpdateObject({ receiveShadow: event.target.checked })}
          />
          Receive shadow
        </label>
      </div>
      {object.geometry ? (
        <section className="ae-three-subsection">
          <h3>Geometry</h3>
          {geometryFields(object.geometry, (geometry) => onUpdateObject({ geometry }))}
        </section>
      ) : null}
      <section className="ae-three-subsection">
        <h3>Collision</h3>
        <div className="ae-three-grid2">
          <label className="ae-three-field">
            <span>Type</span>
            <select
              value={object.collision.type}
              onChange={(event) =>
                onUpdateObject({
                  collision: {
                    ...object.collision,
                    type: event.target.value as ThreeSceneObject['collision']['type'],
                  },
                })
              }
            >
              <option value="none">None</option>
              <option value="box">Box</option>
              <option value="sphere">Sphere</option>
              <option value="mesh">Mesh bounds</option>
            </select>
          </label>
          <NumberField
            label="Radius"
            value={object.collision.radius ?? 0}
            min={0}
            onChange={(radius) =>
              onUpdateObject({ collision: { ...object.collision, radius: radius || null } })
            }
          />
        </div>
      </section>
      {material ? (
        <section className="ae-three-subsection">
          <h3>Material · {material.name}</h3>
          <div className="ae-three-grid2">
            <label className="ae-three-field">
              <span>Base colour</span>
              <input
                type="color"
                value={material.baseColor}
                onChange={(event) =>
                  onUpdateMaterial(material.id, { baseColor: event.target.value })
                }
              />
            </label>
            <label className="ae-three-field">
              <span>Emissive</span>
              <input
                type="color"
                value={material.emissive}
                onChange={(event) =>
                  onUpdateMaterial(material.id, { emissive: event.target.value })
                }
              />
            </label>
            <NumberField
              label="Metalness"
              value={material.metalness}
              step={0.05}
              min={0}
              max={1}
              onChange={(metalness) => onUpdateMaterial(material.id, { metalness })}
            />
            <NumberField
              label="Roughness"
              value={material.roughness}
              step={0.05}
              min={0}
              max={1}
              onChange={(roughness) => onUpdateMaterial(material.id, { roughness })}
            />
            <NumberField
              label="Opacity"
              value={material.opacity}
              step={0.05}
              min={0}
              max={1}
              onChange={(opacity) =>
                onUpdateMaterial(material.id, { opacity, transparent: opacity < 1 })
              }
            />
            <NumberField
              label="Emissive strength"
              value={material.emissiveIntensity}
              step={0.1}
              min={0}
              max={10}
              onChange={(emissiveIntensity) => onUpdateMaterial(material.id, { emissiveIntensity })}
            />
          </div>
          <label className="ae-three-field">
            <span>Texture</span>
            <select
              value={material.textureAttachmentId ?? ''}
              onChange={(event) =>
                onUpdateMaterial(material.id, {
                  textureAttachmentId: event.target.value || null,
                })
              }
            >
              <option value="">No texture</option>
              {textures.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
          <p className="ae-three-note">
            Link textures in Assets before assigning them to a material.
          </p>
        </section>
      ) : null}
    </div>
  );
}
