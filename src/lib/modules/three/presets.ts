export interface ThreeTemplate {
  id: string;
  name: string;
  description: string;
  brief: string;
  script: string;
}

const vehicleScript = String.raw`
scene({ name: 'Silver GT', background: '#08090b', grid: true, shadows: true, profile: 'balanced' });
camera({ position: [7.5, 3.4, 9], target: [0, 0.6, 0], fov: 42 });
light('hemisphere', { name: 'Sky fill', color: '#dce6ff', intensity: 1.2, position: [0, 10, 0] });
light('directional', { name: 'Key light', color: '#fff6e8', intensity: 2.4, position: [6, 9, 5], castShadow: true });
light('directional', { name: 'Rim light', color: '#9db9ff', intensity: 1.4, position: [-6, 4, -5] });

const paint = material({ name: 'Liquid silver', color: '#c9ced6', metalness: 0.88, roughness: 0.18 });
const carbon = material({ name: 'Carbon', color: '#121417', metalness: 0.35, roughness: 0.4 });
const glass = material({ name: 'Smoked glass', color: '#26303b', metalness: 0.2, roughness: 0.08, opacity: 0.72, transparent: true });
const rubber = material({ name: 'Rubber', color: '#090a0b', metalness: 0, roughness: 0.92 });
const chrome = material({ name: 'Chrome', color: '#eef1f5', metalness: 1, roughness: 0.12 });
const lamp = material({ name: 'Headlamp', color: '#eaf3ff', emissive: '#cfe4ff', emissiveIntensity: 2.2, metalness: 0.1, roughness: 0.2 });

const car = group({ name: 'Sports car', category: 'vehicle', tags: ['vehicle', 'sports', 'game-ready'] });
box({ name: 'Lower body', parent: car, size: [4.6, 0.65, 2.05], position: [0, 0.62, 0], material: paint, collision: { type: 'box', size: [4.6, 0.65, 2.05] } });
box({ name: 'Upper body', parent: car, size: [3.1, 0.58, 1.78], position: [-0.15, 1.08, 0], material: paint });
box({ name: 'Cabin', parent: car, size: [1.75, 0.62, 1.55], position: [-0.32, 1.55, 0], material: glass });
box({ name: 'Front splitter', parent: car, size: [0.45, 0.16, 2.1], position: [2.12, 0.42, 0], material: carbon });
box({ name: 'Rear diffuser', parent: car, size: [0.35, 0.22, 1.9], position: [-2.18, 0.44, 0], material: carbon });
box({ name: 'Rear wing', parent: car, size: [0.7, 0.08, 2.0], position: [-2.0, 1.52, 0], material: carbon });
box({ name: 'Left mirror', parent: car, size: [0.24, 0.14, 0.32], position: [0.72, 1.42, 1.0], material: paint });
box({ name: 'Right mirror', parent: car, size: [0.24, 0.14, 0.32], position: [0.72, 1.42, -1.0], material: paint });

for (const x of [-1.55, 1.55]) {
  for (const z of [-1.02, 1.02]) {
    cylinder({ name: 'Wheel', parent: car, radius: 0.52, height: 0.28, segments: 32, position: [x, 0.52, z], rotation: [Math.PI / 2, 0, 0], material: rubber, collision: { type: 'sphere', radius: 0.52 } });
    cylinder({ name: 'Wheel rim', parent: car, radius: 0.3, height: 0.3, segments: 24, position: [x, 0.52, z], rotation: [Math.PI / 2, 0, 0], material: chrome });
  }
}
box({ name: 'Left headlamp', parent: car, size: [0.12, 0.18, 0.5], position: [2.2, 0.92, 0.58], material: lamp });
box({ name: 'Right headlamp', parent: car, size: [0.12, 0.18, 0.5], position: [2.2, 0.92, -0.58], material: lamp });
box({ name: 'Rear light bar', parent: car, size: [0.08, 0.1, 1.55], position: [-2.32, 1.05, 0], material: lamp });
plane({ name: 'Studio floor', width: 40, height: 40, position: [0, 0, 0], rotation: [-Math.PI / 2, 0, 0], material: carbon, receiveShadow: true });
`;

const architectureScript = String.raw`
scene({ name: 'Modern villa', background: '#0b0d10', grid: false, shadows: true, profile: 'balanced' });
camera({ position: [11, 7, 13], target: [0, 2.2, 0], fov: 42 });
light('hemisphere', { name: 'Sky', color: '#d9e8ff', intensity: 1.4, position: [0, 12, 0] });
light('directional', { name: 'Sun', color: '#ffe9c7', intensity: 2.6, position: [8, 12, 5], castShadow: true });

const concrete = material({ name: 'Warm concrete', color: '#b8b2a8', metalness: 0.04, roughness: 0.82 });
const dark = material({ name: 'Charcoal frame', color: '#22262b', metalness: 0.5, roughness: 0.35 });
const glass = material({ name: 'Architectural glass', color: '#4d6375', metalness: 0.25, roughness: 0.05, opacity: 0.58, transparent: true });
const wood = material({ name: 'Timber', color: '#8a6240', metalness: 0, roughness: 0.72 });
const green = material({ name: 'Foliage', color: '#304f38', metalness: 0, roughness: 0.9 });
const stone = material({ name: 'Stone', color: '#555b61', metalness: 0.05, roughness: 0.9 });

plane({ name: 'Landscape', width: 34, height: 34, rotation: [-Math.PI / 2, 0, 0], material: concrete, receiveShadow: true });
const villa = group({ name: 'Villa', category: 'architecture', tags: ['architecture', 'interior', 'exterior'] });
box({ name: 'Ground floor', parent: villa, size: [10, 3.2, 7], position: [0, 1.6, 0], material: concrete });
box({ name: 'Second floor', parent: villa, size: [7.5, 2.8, 6], position: [-1.1, 4.6, 0], material: concrete });
box({ name: 'Ground glazing', parent: villa, size: [8.4, 2.2, 0.12], position: [0.3, 1.5, 3.54], material: glass });
box({ name: 'Upper glazing', parent: villa, size: [6.0, 1.8, 0.12], position: [-1.1, 4.6, 3.04], material: glass });
box({ name: 'Canopy', parent: villa, size: [11.5, 0.22, 8.2], position: [0, 6.2, 0], material: dark });
box({ name: 'Entry door', parent: villa, size: [1.3, 2.4, 0.16], position: [3.5, 1.2, 3.56], material: wood });
box({ name: 'Chimney', parent: villa, size: [0.7, 4, 0.7], position: [-4.2, 5, -2.2], material: dark });
box({ name: 'Pool', parent: villa, size: [7, 0.12, 3.4], position: [4.8, 0.08, 7.4], material: glass });
for (const x of [-9, -7, -5, 7, 9]) {
  cylinder({ name: 'Tree trunk', radius: 0.16, height: 1.4, position: [x, 0.7, -8], material: wood });
  cone({ name: 'Tree crown', radius: 1.1, height: 3.4, segments: 12, position: [x, 2.5, -8], material: green });
}
for (const x of [-8, -3, 2, 7]) {
  icosahedron({ name: 'Garden stone', radius: 0.45, detail: 1, position: [x, 0.3, 6.5], scale: [1.3, 0.65, 1], material: stone });
}
`;

const lowPolyScript = String.raw`
scene({ name: 'Low-poly forest', background: '#10151a', grid: false, shadows: false, profile: 'mobile', navigation: 'first_person', fog: { color: '#10151a', near: 18, far: 70 } });
camera({ position: [0, 3.2, 12], target: [0, 1.2, 0], fov: 58 });
light('hemisphere', { name: 'Overcast sky', color: '#c8dcff', intensity: 1.5, position: [0, 10, 0] });
light('directional', { name: 'Soft sun', color: '#fff0d8', intensity: 1.6, position: [4, 8, 2] });

const grass = material({ name: 'Grass', color: '#40563b', metalness: 0, roughness: 0.95 });
const trunk = material({ name: 'Bark', color: '#5b3d27', metalness: 0, roughness: 0.9 });
const pine = material({ name: 'Pine', color: '#294334', metalness: 0, roughness: 0.86 });
const rock = material({ name: 'Rock', color: '#656a6c', metalness: 0.02, roughness: 0.94 });
const path = material({ name: 'Path', color: '#8c806c', metalness: 0, roughness: 0.9 });

plane({ name: 'Forest floor', width: 80, height: 80, widthSegments: 12, heightSegments: 12, rotation: [-Math.PI / 2, 0, 0], material: grass, receiveShadow: true });
plane({ name: 'Path', width: 3.2, height: 70, position: [0, 0.02, -20], rotation: [-Math.PI / 2, 0, 0], material: path });
const forest = group({ name: 'Forest', category: 'environment', tags: ['low-poly', 'mobile', 'environment'] });
let index = 0;
for (const x of [-18, -13, -8, 8, 13, 18]) {
  for (const z of [-22, -14, -6, 2, 10]) {
    const y = 0.9 + (index % 3) * 0.18;
    cylinder({ name: 'Pine trunk', parent: forest, radius: 0.22, height: 1.8, segments: 6, position: [x, y, z], material: trunk });
    cone({ name: 'Pine crown', parent: forest, radius: 1.5, height: 4.6, segments: 7, position: [x, y + 2.6, z], material: pine });
    index += 1;
  }
}
for (const [x, z] of [[-5, -4], [4, -9], [6, 5], [-7, 7]]) {
  icosahedron({ name: 'Boulder', radius: 0.8, detail: 0, position: [x, 0.5, z], scale: [1.2, 0.7, 1], material: rock, collision: { type: 'sphere', radius: 0.8 } });
}
const marker = icosahedron({ name: 'Collectible lantern', radius: 0.35, detail: 1, position: [0, 1.1, -3], material: material({ name: 'Lantern glow', color: '#ffd47a', emissive: '#ffb347', emissiveIntensity: 2.6 }) });
interact({ name: 'Collect lantern', type: 'collect', objectId: marker, action: 'collect', message: 'Lantern collected' });
`;

const animatedScript = String.raw`
scene({ name: 'Animated chrome torus', background: '#07080a', grid: true, shadows: true, profile: 'balanced' });
camera({ position: [4.8, 3.2, 6.2], target: [0, 0.8, 0], fov: 45 });
light('directional', { name: 'Key', color: '#ffffff', intensity: 3, position: [4, 8, 5], castShadow: true });
light('point', { name: 'Accent', color: '#8aa7ff', intensity: 12, position: [-3, 2, -2] });

const chrome = material({ name: 'Polished chrome', color: '#d7dce4', metalness: 1, roughness: 0.08 });
const base = material({ name: 'Obsidian base', color: '#111318', metalness: 0.5, roughness: 0.3 });
const ring = torus({ name: 'Floating torus', radius: 1.3, tube: 0.34, radialSegments: 24, tubularSegments: 96, position: [0, 1.7, 0], material: chrome });
cylinder({ name: 'Pedestal', radius: 1.8, height: 0.28, segments: 48, position: [0, 0.14, 0], material: base });
animate({ name: 'Orbit spin', duration: 6, loop: true, tracks: [{ objectId: ring, property: 'rotation', keyframes: [{ time: 0, value: [0, 0, 0], easing: 'linear' }, { time: 3, value: [0.6, 3.14, 0.35], easing: 'ease_in_out' }, { time: 6, value: [0, 6.283, 0], easing: 'linear' }] }] });
`;

const interactiveScript = String.raw`
scene({ name: 'Crystal collector', background: '#070a0e', grid: true, shadows: true, profile: 'balanced', navigation: 'first_person' });
camera({ position: [0, 2.2, 7], target: [0, 1.2, 0], fov: 52 });
light('hemisphere', { name: 'Sky', color: '#a8c7ff', intensity: 1.1, position: [0, 10, 0] });
light('directional', { name: 'Moon', color: '#dce8ff', intensity: 2.2, position: [4, 8, 3], castShadow: true });

const floorMat = material({ name: 'Dark floor', color: '#1a2028', metalness: 0.2, roughness: 0.8 });
const crystalMat = material({ name: 'Crystal', color: '#73d8ff', emissive: '#1f9ed4', emissiveIntensity: 1.8, metalness: 0.2, roughness: 0.08, opacity: 0.85, transparent: true });
const goldMat = material({ name: 'Gold', color: '#e6b85c', metalness: 0.9, roughness: 0.22 });

plane({ name: 'Arena floor', width: 24, height: 24, rotation: [-Math.PI / 2, 0, 0], material: floorMat, receiveShadow: true, collision: { type: 'box', size: [24, 0.1, 24] } });
for (const x of [-5, 5]) {
  box({ name: 'Arena wall', size: [0.5, 3, 16], position: [x, 1.5, 0], material: floorMat, collision: { type: 'box', size: [0.5, 3, 16] } });
}
const gem = icosahedron({ name: 'Collectible crystal', radius: 0.55, detail: 1, position: [0, 1.4, 0], material: crystalMat });
cylinder({ name: 'Crystal pedestal', radius: 0.8, height: 0.6, segments: 32, position: [0, 0.3, 0], material: goldMat, collision: { type: 'sphere', radius: 0.8 } });
interact({ name: 'Collect crystal', type: 'collect', objectId: gem, action: 'collect', message: 'Crystal collected' });
interact({ name: 'Reset arena', type: 'key', key: 'r', action: 'reset_scene', message: 'Arena reset' });
animate({ name: 'Crystal hover', duration: 4, loop: true, tracks: [{ objectId: gem, property: 'position', keyframes: [{ time: 0, value: [0, 1.4, 0], easing: 'ease_in_out' }, { time: 2, value: [0, 1.8, 0], easing: 'ease_in_out' }, { time: 4, value: [0, 1.4, 0], easing: 'ease_in_out' }] }] });
`;

export const THREE_TEMPLATES: readonly ThreeTemplate[] = [
  {
    id: 'vehicle',
    name: 'Detailed vehicle',
    description: 'A procedural sports car built from primitives, groups and six materials.',
    brief: 'A detailed low-poly sports car suitable for a racing game.',
    script: vehicleScript,
  },
  {
    id: 'architecture',
    name: 'Modern villa',
    description: 'A two-storey architectural environment with glazing, landscape and props.',
    brief: 'A modern hillside villa with glass, concrete, trees and a pool.',
    script: architectureScript,
  },
  {
    id: 'low-poly',
    name: 'Low-poly environment',
    description:
      'A mobile-friendly forest with instanced-style repetition, a path and a collectible.',
    brief: 'A stylised low-poly forest environment for a mobile game.',
    script: lowPolyScript,
  },
  {
    id: 'animated',
    name: 'Animated object',
    description: 'A chrome torus with a looping keyframed animation and studio lighting.',
    brief: 'An elegant animated chrome sculpture for a product demonstration.',
    script: animatedScript,
  },
  {
    id: 'interactive',
    name: 'Interactive game scene',
    description: 'A first-person collectible scene with click interaction and reset control.',
    brief: 'A simple interactive game scene with a collectible crystal and first-person movement.',
    script: interactiveScript,
  },
  {
    id: 'blank',
    name: 'Blank scene',
    description: 'A clean studio scene with a cube, material, camera and light.',
    brief: 'An empty studio scene ready for custom modelling.',
    script: String.raw`
scene({ name: 'Untitled scene', background: '#08090b', grid: true, shadows: true });
camera({ position: [4, 3, 5], target: [0, 0.5, 0], fov: 45 });
light('directional', { name: 'Key light', intensity: 2.2, position: [4, 7, 5], castShadow: true });
const mat = material({ name: 'Brushed silver', color: '#c8ccd2', metalness: 0.7, roughness: 0.28 });
box({ name: 'Starter cube', size: [1.4, 1.4, 1.4], position: [0, 0.7, 0], material: mat });
`,
  },
];

export function threeTemplate(id: string | undefined): ThreeTemplate {
  return THREE_TEMPLATES.find((entry) => entry.id === id) ?? THREE_TEMPLATES[0]!;
}
