'use client';

import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';

import { THREE_RENDER_PROFILES } from '@/lib/modules/three/limits';
import type {
  ThreeGeometry,
  ThreeInteraction,
  ThreeMaterial,
  ThreeSceneDocument,
  ThreeSceneObject,
} from '@/lib/modules/three/types';

export interface GameState {
  score: number;
  collected: string[];
  message: string;
  resetCount: number;
}

export interface ViewportCallbacks {
  onSelect: (id: string | null) => void;
  onTransform: (
    id: string,
    transform: {
      position: [number, number, number];
      rotation: [number, number, number];
      scale: [number, number, number];
    },
  ) => void;
  onGameState: (state: GameState) => void;
}

export interface ThreeViewportHandle {
  update: (scene: ThreeSceneDocument, selectedId: string | null) => void;
  setAnimationTime: (animationId: string | null, time: number) => void;
  resetCamera: () => void;
  focusObject: (id: string) => void;
  exportGLB: () => Promise<Blob>;
  exportGLTF: () => Promise<Blob>;
  exportOBJ: () => Promise<Blob>;
  dispose: () => void;
}

interface RuntimeObject {
  root: THREE.Object3D;
  basePosition: THREE.Vector3;
  baseRotation: THREE.Euler;
  baseScale: THREE.Vector3;
  baseVisible: boolean;
}

function color(value: string): THREE.Color {
  return new THREE.Color(value);
}

function geometryFor(geometry: ThreeGeometry | null): THREE.BufferGeometry | null {
  if (!geometry) return null;
  switch (geometry.type) {
    case 'box':
      return new THREE.BoxGeometry(
        geometry.width,
        geometry.height,
        geometry.depth,
        geometry.widthSegments,
        geometry.heightSegments,
        geometry.depthSegments,
      );
    case 'sphere':
      return new THREE.SphereGeometry(
        geometry.radius,
        geometry.widthSegments,
        geometry.heightSegments,
      );
    case 'cylinder':
      return new THREE.CylinderGeometry(
        geometry.radiusTop,
        geometry.radiusBottom,
        geometry.height,
        geometry.radialSegments,
      );
    case 'cone':
      return new THREE.ConeGeometry(geometry.radius, geometry.height, geometry.radialSegments);
    case 'plane':
      return new THREE.PlaneGeometry(
        geometry.width,
        geometry.height,
        geometry.widthSegments,
        geometry.heightSegments,
      );
    case 'torus':
      return new THREE.TorusGeometry(
        geometry.radius,
        geometry.tube,
        geometry.radialSegments,
        geometry.tubularSegments,
      );
    case 'icosahedron':
      return new THREE.IcosahedronGeometry(geometry.radius, geometry.detail);
    case 'custom': {
      const output = new THREE.BufferGeometry();
      output.setAttribute('position', new THREE.Float32BufferAttribute(geometry.vertices, 3));
      output.setIndex(geometry.indices);
      output.computeVertexNormals();
      return output;
    }
  }
}

function materialFor(
  material: ThreeMaterial | undefined,
  textures: Map<string, THREE.Texture>,
): THREE.MeshStandardMaterial {
  if (!material) {
    return new THREE.MeshStandardMaterial({ color: '#b9bec6', metalness: 0.1, roughness: 0.65 });
  }
  const output = new THREE.MeshStandardMaterial({
    color: color(material.baseColor),
    metalness: material.metalness,
    roughness: material.roughness,
    transparent: material.transparent || material.opacity < 1,
    opacity: material.opacity,
    emissive: color(material.emissive),
    emissiveIntensity: material.emissiveIntensity,
    wireframe: material.wireframe,
  });
  const texture = material.textureAttachmentId
    ? textures.get(material.textureAttachmentId)
    : undefined;
  if (texture) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(material.textureRepeat[0], material.textureRepeat[1]);
    texture.rotation = material.textureRotation;
    output.map = texture;
    output.needsUpdate = true;
  }
  return output;
}

function applyTransform(object: THREE.Object3D, source: ThreeSceneObject): void {
  object.position.set(...source.position);
  object.rotation.set(...source.rotation);
  object.scale.set(...source.scale);
  object.visible = source.visible;
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const mesh = node as THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
    mesh.geometry.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      (material as THREE.Material & { map?: THREE.Texture | null }).map?.dispose();
      material.dispose();
    }
  });
}

function ease(value: string, ratio: number): number {
  if (value === 'ease_in') return ratio * ratio;
  if (value === 'ease_out') return 1 - (1 - ratio) * (1 - ratio);
  if (value === 'ease_in_out') {
    return ratio < 0.5 ? 2 * ratio * ratio : 1 - (-2 * ratio + 2) ** 2 / 2;
  }
  return ratio;
}

export function createThreeViewport(
  container: HTMLElement,
  initial: ThreeSceneDocument,
  callbacks: ViewportCallbacks,
): ThreeViewportHandle {
  const canvas = document.createElement('canvas');
  canvas.className = 'ae-three-canvas';
  canvas.setAttribute('aria-label', 'Interactive 3D scene preview');
  canvas.tabIndex = 0;
  container.replaceChildren(canvas);

  let documentScene = initial;
  let profile = THREE_RENDER_PROFILES[initial.settings.renderProfile];
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: profile.antialias,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.maxPixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = initial.settings.shadows && profile.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(color(initial.settings.background), 1);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environmentTexture = pmrem.fromScene(room, 0.04).texture;
  room.traverse((node) => {
    if (node instanceof THREE.Mesh) {
      const mesh = node as THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
      mesh.geometry.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) material.dispose();
    }
  });
  pmrem.dispose();

  const scene = new THREE.Scene();
  scene.environment = environmentTexture;
  scene.environmentIntensity = 0.65;
  scene.background = color(initial.settings.background);
  let camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = new THREE.PerspectiveCamera(
    45,
    1,
    0.1,
    1000,
  );
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.screenSpacePanning = true;
  controls.minDistance = 0.2;
  controls.maxDistance = 400;
  controls.target.set(...initial.camera.target);
  camera.position.set(...initial.camera.position);

  const transform = new TransformControls(camera, canvas);
  transform.setSize(0.75);
  const transformHelper = transform.getHelper();
  scene.add(transformHelper);
  transform.addEventListener('dragging-changed', (event) => {
    controls.enabled = !(event as unknown as { value: boolean }).value;
  });
  transform.addEventListener('objectChange', () => render());
  transform.addEventListener('mouseUp', () => {
    const selected = transform.object;
    if (!selected) return;
    const id = selected.userData.aeObjectId as string | undefined;
    if (!id) return;
    callbacks.onTransform(id, {
      position: selected.position.toArray(),
      rotation: [selected.rotation.x, selected.rotation.y, selected.rotation.z],
      scale: selected.scale.toArray(),
    });
  });

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const runtime = new Map<string, RuntimeObject>();
  const textures = new Map<string, THREE.Texture>();
  const disposables: Array<{ dispose: () => void }> = [];
  const actionState = new Map<
    string,
    { action: 'rotate' | 'translate'; axis: 'x' | 'y' | 'z'; speed: number }
  >();
  const collected = new Set<string>();
  let gameState: GameState = { score: 0, collected: [], message: '', resetCount: 0 };
  let selectedId: string | null = null;
  let animationId: string | null = null;
  let frame = 0;
  let disposed = false;
  let loadingToken = 0;
  let pointerDown: { x: number; y: number; time: number } | null = null;
  let lookPointer: { x: number; y: number } | null = null;
  let yaw = 0;
  let pitch = 0;
  const keys = new Set<string>();
  let keyLoop = false;
  let lastFrame = performance.now();
  let triggerFired = new Set<string>();
  let bootstrapped = false;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const resizeObserver = new ResizeObserver(() => resize());

  function ensureCamera(type: 'perspective' | 'orthographic'): void {
    if (type === 'orthographic' && camera instanceof THREE.PerspectiveCamera) {
      const next = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
      next.position.copy(camera.position);
      next.quaternion.copy(camera.quaternion);
      camera = next;
      (controls as unknown as { object: THREE.Camera }).object = camera;
      transform.camera = camera;
    } else if (type === 'perspective' && camera instanceof THREE.OrthographicCamera) {
      const next = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
      next.position.copy(camera.position);
      next.quaternion.copy(camera.quaternion);
      camera = next;
      (controls as unknown as { object: THREE.Camera }).object = camera;
      transform.camera = camera;
    }
  }

  function resize(): void {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.setSize(width, height, false);
    const aspect = width / height;
    if (camera instanceof THREE.OrthographicCamera) {
      const size = documentScene.camera.orthoSize;
      camera.left = -size * aspect;
      camera.right = size * aspect;
      camera.top = size;
      camera.bottom = -size;
    } else {
      camera.aspect = aspect;
    }
    camera.updateProjectionMatrix();
    render();
  }

  function render(): void {
    if (disposed) return;
    renderer.render(scene, camera);
    canvas.dataset.rendered = 'true';
    canvas.dataset.objects = String(documentScene.objects.length);
    canvas.dataset.triangles = String(renderer.info.render.triangles);
    canvas.dataset.interactions = String(documentScene.interactions.length);
    canvas.dataset.score = String(gameState.score);
    container.dataset.rendered = 'true';
  }

  function scheduleLoop(): void {
    if (disposed) return;
    cancelAnimationFrame(frame);
    lastFrame = performance.now();
    const tick = (time: number) => {
      if (disposed) return;
      const delta = Math.min(0.05, (time - lastFrame) / 1000);
      lastFrame = time;
      if (documentScene.settings.navigation === 'first_person') {
        moveFirstPerson(delta);
        checkTriggers();
      }
      let active = false;
      for (const [id, action] of actionState) {
        const entry = runtime.get(id);
        if (!entry) continue;
        if (action.action === 'translate') {
          entry.root.position[action.axis] += action.speed * delta;
        } else {
          entry.root.rotation[action.axis] += action.speed * delta;
        }
        active = true;
      }
      if (keyLoop || active) {
        render();
        frame = requestAnimationFrame(tick);
      } else {
        render();
      }
    };
    frame = requestAnimationFrame(tick);
  }

  function colliders(): Array<{ position: THREE.Vector3; radius: number }> {
    const output: Array<{ position: THREE.Vector3; radius: number }> = [];
    for (const object of documentScene.objects) {
      if (object.collision.type === 'none') continue;
      const entry = runtime.get(object.id);
      if (!entry) continue;
      const world = entry.root.getWorldPosition(new THREE.Vector3());
      const scale = Math.max(...object.scale);
      if (object.collision.type === 'sphere' && object.collision.radius) {
        output.push({ position: world, radius: object.collision.radius * scale });
      } else if (object.collision.type === 'box' && object.collision.size) {
        const size = object.collision.size;
        output.push({
          position: world,
          radius: Math.max(size[0], size[2]) * scale * 0.5,
        });
      }
    }
    return output;
  }

  function moveFirstPerson(delta: number): void {
    if (keys.size === 0) return;
    const speed = (keys.has('shift') ? 8 : 3.4) * delta;
    const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const movement = new THREE.Vector3();
    if (keys.has('w') || keys.has('arrowup')) movement.add(forward);
    if (keys.has('s') || keys.has('arrowdown')) movement.sub(forward);
    if (keys.has('d') || keys.has('arrowright')) movement.add(right);
    if (keys.has('a') || keys.has('arrowleft')) movement.sub(right);
    if (movement.lengthSq() === 0) return;
    movement.normalize().multiplyScalar(speed);
    const next = camera.position.clone().add(movement);
    const blocked = colliders().some(
      (collider) =>
        collider.position.distanceTo(new THREE.Vector3(next.x, collider.position.y, next.z)) <
        collider.radius + 0.3,
    );
    if (!blocked) {
      camera.position.x = next.x;
      camera.position.z = next.z;
    }
  }

  function checkTriggers(): void {
    for (const interaction of documentScene.interactions) {
      if (interaction.type !== 'trigger' || !interaction.objectId) continue;
      if (triggerFired.has(interaction.id)) continue;
      const entry = runtime.get(interaction.objectId);
      if (!entry) continue;
      const world = entry.root.getWorldPosition(new THREE.Vector3());
      const distance = Math.max(0.5, interaction.distance || 2);
      if (camera.position.distanceTo(world) <= distance) {
        triggerFired.add(interaction.id);
        fireInteraction(interaction, interaction.objectId);
      }
    }
  }

  function gameStateUpdate(next: Partial<GameState>): void {
    gameState = { ...gameState, ...next, collected: [...collected] };
    container.dataset.score = String(gameState.score);
    callbacks.onGameState(gameState);
  }

  function fireInteraction(interaction: ThreeInteraction, objectId: string | null): void {
    const entry = objectId ? runtime.get(objectId) : undefined;
    if (interaction.action === 'collect' && entry) {
      if (!collected.has(objectId!)) {
        collected.add(objectId!);
        entry.root.visible = false;
        gameStateUpdate({
          score: collected.size,
          message: interaction.message || 'Collected',
        });
      }
      return;
    }
    if (interaction.action === 'toggle_visibility' && entry) {
      entry.root.visible = !entry.root.visible;
      gameStateUpdate({ message: interaction.message || 'Visibility toggled' });
      return;
    }
    if (interaction.action === 'camera_focus' && entry) {
      const world = entry.root.getWorldPosition(new THREE.Vector3());
      controls.target.copy(world);
      camera.lookAt(world);
      render();
      gameStateUpdate({ message: interaction.message || 'Camera focused' });
      return;
    }
    if (interaction.action === 'rotate' || interaction.action === 'translate') {
      const key = objectId ?? interaction.id;
      const current = actionState.get(key);
      if (current) actionState.delete(key);
      else {
        actionState.set(key, {
          action: interaction.action,
          axis: interaction.axis,
          speed: interaction.speed || 1,
        });
      }
      scheduleLoop();
      gameStateUpdate({ message: interaction.message || interaction.action });
      return;
    }
    if (interaction.action === 'reset_scene') {
      resetScene();
      gameStateUpdate({
        message: interaction.message || 'Scene reset',
        resetCount: gameState.resetCount + 1,
      });
      return;
    }
    gameStateUpdate({ message: interaction.message || interaction.name });
  }

  function resetScene(): void {
    collected.clear();
    triggerFired = new Set();
    actionState.clear();
    for (const [id, entry] of runtime) {
      entry.root.visible = entry.baseVisible;
      entry.root.position.copy(entry.basePosition);
      entry.root.rotation.copy(entry.baseRotation);
      entry.root.scale.copy(entry.baseScale);
      if (animationId) {
        const object = documentScene.objects.find((item) => item.id === id);
        if (object) applyTransform(entry.root, object);
      }
    }
    gameState = {
      score: 0,
      collected: [],
      message: 'Scene reset',
      resetCount: gameState.resetCount,
    };
    render();
  }

  function buildRuntime(sceneDocument: ThreeSceneDocument, token: number): void {
    for (const disposable of disposables) disposable.dispose();
    disposables.length = 0;
    for (const texture of textures.values()) texture.dispose();
    textures.clear();
    scene.clear();
    scene.add(transformHelper);
    runtime.clear();
    actionState.clear();
    triggerFired = new Set();
    collected.clear();
    scene.background = color(sceneDocument.settings.background);
    scene.fog =
      sceneDocument.settings.fogFar > 0
        ? new THREE.Fog(
            color(sceneDocument.settings.fogColor),
            sceneDocument.settings.fogNear,
            sceneDocument.settings.fogFar,
          )
        : null;
    renderer.shadowMap.enabled = sceneDocument.settings.shadows && profile.shadows;
    renderer.setClearColor(color(sceneDocument.settings.background), 1);

    const ambient = new THREE.AmbientLight(
      color(sceneDocument.settings.ambientColor),
      sceneDocument.settings.ambientIntensity,
    );
    scene.add(ambient);
    for (const light of sceneDocument.lights) {
      let source: THREE.Light;
      if (light.type === 'directional') {
        const directional = new THREE.DirectionalLight(color(light.color), light.intensity);
        directional.target.position.set(...light.target);
        scene.add(directional.target);
        source = directional;
      } else if (light.type === 'hemisphere') {
        source = new THREE.HemisphereLight(color(light.color), '#171a1f', light.intensity);
      } else if (light.type === 'point') {
        source = new THREE.PointLight(color(light.color), light.intensity, 0, 2);
      } else if (light.type === 'spot') {
        const spot = new THREE.SpotLight(color(light.color), light.intensity);
        spot.target.position.set(...light.target);
        scene.add(spot.target);
        source = spot;
      } else {
        source = new THREE.AmbientLight(color(light.color), light.intensity);
      }
      source.position.set(...light.position);
      if (source instanceof THREE.DirectionalLight || source instanceof THREE.SpotLight) {
        source.castShadow = light.castShadow && sceneDocument.settings.shadows;
        source.shadow.mapSize.set(1024, 1024);
        source.shadow.camera.near = 0.1;
        source.shadow.camera.far = 100;
      }
      scene.add(source);
    }
    if (sceneDocument.settings.grid) {
      const grid = new THREE.GridHelper(40, 40, '#3b4048', '#20242a');
      grid.position.y = -0.001;
      scene.add(grid);
      disposables.push(grid.geometry, grid.material);
    }

    const materialMap = new Map<string, THREE.MeshStandardMaterial>();
    for (const material of sceneDocument.materials) {
      const built = materialFor(material, textures);
      materialMap.set(material.id, built);
      disposables.push(built);
      if (material.textureAttachmentId) {
        const url = `/api/attachments/${material.textureAttachmentId}`;
        void new THREE.TextureLoader()
          .loadAsync(url)
          .then((texture) => {
            if (token !== loadingToken || disposed) {
              texture.dispose();
              return;
            }
            texture.colorSpace = THREE.SRGBColorSpace;
            texture.wrapS = THREE.RepeatWrapping;
            texture.wrapT = THREE.RepeatWrapping;
            texture.repeat.set(material.textureRepeat[0], material.textureRepeat[1]);
            texture.rotation = material.textureRotation;
            textures.set(material.textureAttachmentId!, texture);
            built.map = texture;
            built.needsUpdate = true;
            render();
          })
          .catch(() => undefined);
      }
    }

    const created = new Map<string, THREE.Object3D>();
    for (const object of sceneDocument.objects) {
      let root: THREE.Object3D;
      const geometry = geometryFor(object.geometry);
      if (object.type === 'group') {
        root = new THREE.Group();
      } else if (object.type === 'model') {
        const placeholder = new THREE.Group();
        placeholder.name = object.name;
        root = placeholder;
        if (object.assetId) {
          const url = `/api/attachments/${object.assetId}`;
          const loader =
            object.modelFormat === 'obj'
              ? new OBJLoader().loadAsync(url)
              : new GLTFLoader().loadAsync(url).then((gltf) => gltf.scene);
          void loader
            .then((loaded) => {
              if (token !== loadingToken || disposed) {
                disposeObject(loaded);
                return;
              }
              loaded.traverse((child) => {
                if (child instanceof THREE.Mesh) {
                  const mesh = child as THREE.Mesh<
                    THREE.BufferGeometry,
                    THREE.Material | THREE.Material[]
                  >;
                  disposables.push(mesh.geometry);
                  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                  disposables.push(...materials);
                }
              });
              placeholder.add(loaded);
              loaded.traverse((child) => {
                child.userData.aeObjectId = object.id;
                if (child instanceof THREE.Mesh) {
                  child.castShadow = object.castShadow;
                  child.receiveShadow = object.receiveShadow;
                }
              });
              if (object.instances.length > 0) {
                for (const instance of object.instances) {
                  const clone = loaded.clone(true);
                  clone.position.set(...instance.position);
                  clone.rotation.set(...instance.rotation);
                  clone.scale.set(...instance.scale);
                  placeholder.add(clone);
                }
              }
              render();
            })
            .catch(() => {
              const fallbackGeometry = new THREE.BoxGeometry(0.6, 0.6, 0.6);
              const fallbackMaterial = new THREE.MeshStandardMaterial({
                color: '#7a5a5a',
                wireframe: true,
              });
              disposables.push(fallbackGeometry, fallbackMaterial);
              placeholder.add(new THREE.Mesh(fallbackGeometry, fallbackMaterial));
              render();
            });
        }
      } else if (geometry) {
        const material = object.materialId
          ? (materialMap.get(object.materialId) ?? materialFor(undefined, textures))
          : materialFor(undefined, textures);
        if (object.instances.length > 0) {
          const instanced = new THREE.InstancedMesh(
            geometry,
            material,
            object.instances.length + 1,
          );
          const matrix = new THREE.Matrix4();
          instanced.setMatrixAt(0, matrix.identity());
          object.instances.forEach((instance, index) => {
            matrix.compose(
              new THREE.Vector3(...instance.position),
              new THREE.Quaternion().setFromEuler(new THREE.Euler(...instance.rotation)),
              new THREE.Vector3(...instance.scale),
            );
            instanced.setMatrixAt(index + 1, matrix);
          });
          instanced.instanceMatrix.needsUpdate = true;
          instanced.castShadow = object.castShadow;
          instanced.receiveShadow = object.receiveShadow;
          root = instanced;
        } else {
          const mesh = new THREE.Mesh(geometry, material);
          mesh.castShadow = object.castShadow;
          mesh.receiveShadow = object.receiveShadow;
          root = mesh;
        }
        disposables.push(geometry);
      } else {
        root = new THREE.Group();
      }
      root.name = object.name;
      root.userData.aeObjectId = object.id;
      root.userData.aeObjectType = object.type;
      applyTransform(root, object);
      created.set(object.id, root);
      runtime.set(object.id, {
        root,
        basePosition: new THREE.Vector3(...object.position),
        baseRotation: new THREE.Euler(...object.rotation),
        baseScale: new THREE.Vector3(...object.scale),
        baseVisible: object.visible,
      });
    }
    for (const object of sceneDocument.objects) {
      const root = created.get(object.id);
      if (!root) continue;
      const parent = object.parentId ? created.get(object.parentId) : undefined;
      (parent ?? scene).add(root);
    }

    if (selectionHelper) {
      selectionHelper.geometry.dispose();
      selectionHelper.material.dispose();
    }
    const box = new THREE.BoxHelper(new THREE.Object3D(), '#e8ebef');
    scene.add(box);
    box.visible = false;
    selectionHelper = box;
    updateSelection(selectedId);
    resize();
    render();
  }

  let selectionHelper: THREE.BoxHelper | null = null;

  function updateSelection(id: string | null): void {
    selectedId = id;
    const entry = id ? runtime.get(id) : undefined;
    if (selectionHelper) {
      selectionHelper.visible = Boolean(entry);
      if (entry) selectionHelper.setFromObject(entry.root);
    }
    if (entry && documentScene.settings.navigation === 'orbit') {
      transform.attach(entry.root);
    } else {
      transform.detach();
    }
    render();
  }

  function pick(event: PointerEvent): void {
    const rect = canvas.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(scene.children, true);
    for (const hit of hits) {
      let node: THREE.Object3D | null = hit.object;
      while (node && !node.userData.aeObjectId) node = node.parent;
      const id = node?.userData.aeObjectId as string | undefined;
      if (!id) continue;
      callbacks.onSelect(id);
      updateSelection(id);
      const interactions = documentScene.interactions.filter(
        (interaction) =>
          interaction.objectId === id &&
          (interaction.type === 'click' || interaction.type === 'collect'),
      );
      for (const interaction of interactions) fireInteraction(interaction, id);
      return;
    }
    callbacks.onSelect(null);
    updateSelection(null);
  }

  const onPointerDown = (event: PointerEvent) => {
    pointerDown = { x: event.clientX, y: event.clientY, time: performance.now() };
    if (documentScene.settings.navigation === 'first_person') {
      lookPointer = { x: event.clientX, y: event.clientY };
      canvas.setPointerCapture(event.pointerId);
    }
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!lookPointer || documentScene.settings.navigation !== 'first_person') return;
    yaw -= (event.clientX - lookPointer.x) * 0.004;
    pitch = Math.max(-1.2, Math.min(1.2, pitch - (event.clientY - lookPointer.y) * 0.004));
    lookPointer = { x: event.clientX, y: event.clientY };
    camera.rotation.order = 'YXZ';
    camera.rotation.y = yaw;
    camera.rotation.x = pitch;
    render();
  };
  const onPointerUp = (event: PointerEvent) => {
    if (pointerDown) {
      const moved = Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y);
      if (moved < 6 && performance.now() - pointerDown.time < 700) pick(event);
    }
    pointerDown = null;
    lookPointer = null;
  };
  const isTypingTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(
      target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]'),
    );
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (isTypingTarget(event.target)) return;
    const key = event.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
      event.preventDefault();
      keys.add(key);
      keyLoop = true;
      scheduleLoop();
    }
    if (key === 'shift') keys.add('shift');
    if (event.repeat) return;
    for (const interaction of documentScene.interactions) {
      if (interaction.type === 'key' && interaction.key?.toLowerCase() === key) {
        event.preventDefault();
        fireInteraction(interaction, interaction.objectId);
      }
    }
  };
  const onKeyUp = (event: KeyboardEvent) => {
    keys.delete(event.key.toLowerCase());
    if (event.key.toLowerCase() === 'shift') keys.delete('shift');
    if (keys.size === 0) {
      keyLoop = false;
      render();
    }
  };
  const onContextLost = (event: Event) => {
    event.preventDefault();
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('webglcontextlost', onContextLost);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  resizeObserver.observe(container);
  controls.addEventListener('change', render);

  function update(next: ThreeSceneDocument, nextSelected: string | null): void {
    if (bootstrapped && next === documentScene) {
      updateSelection(nextSelected);
      return;
    }
    bootstrapped = true;
    documentScene = next;
    profile = THREE_RENDER_PROFILES[next.settings.renderProfile];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.maxPixelRatio, 2));
    ensureCamera(next.camera.type);
    loadingToken += 1;
    const token = loadingToken;
    const target = new THREE.Vector3(...next.camera.target);
    controls.target.copy(target);
    if (!(documentScene.settings.navigation === 'first_person' && keys.size > 0)) {
      camera.position.set(...next.camera.position);
    }
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = next.camera.fov;
    }
    camera.near = next.camera.near;
    camera.far = next.camera.far;
    camera.updateProjectionMatrix();
    controls.update();
    controls.enabled = next.settings.navigation === 'orbit';
    controls.enableDamping = !reducedMotion;
    if (next.settings.navigation === 'first_person') {
      const direction = new THREE.Vector3()
        .subVectors(new THREE.Vector3(...next.camera.target), camera.position)
        .normalize();
      yaw = Math.atan2(-direction.x, -direction.z);
      pitch = Math.asin(Math.max(-1, Math.min(1, direction.y)));
      camera.rotation.order = 'YXZ';
      camera.rotation.y = yaw;
      camera.rotation.x = pitch;
    }
    buildRuntime(next, token);
    updateSelection(nextSelected);
  }

  function setAnimationTime(nextId: string | null, time: number): void {
    animationId = nextId;
    if (!nextId) {
      for (const [id, entry] of runtime) {
        const object = documentScene.objects.find((item) => item.id === id);
        if (object) {
          entry.root.position.set(...object.position);
          entry.root.rotation.set(...object.rotation);
          entry.root.scale.set(...object.scale);
        }
      }
      render();
      return;
    }
    const animation = documentScene.animations.find((entry) => entry.id === nextId);
    if (!animation) return;
    for (const track of animation.tracks) {
      const entry = runtime.get(track.objectId);
      if (!entry) continue;
      const keyframes = track.keyframes;
      let left = keyframes[0]!;
      let right = keyframes[keyframes.length - 1]!;
      for (let index = 1; index < keyframes.length; index += 1) {
        if (time <= keyframes[index]!.time) {
          left = keyframes[index - 1]!;
          right = keyframes[index]!;
          break;
        }
      }
      const span = Math.max(0.0001, right.time - left.time);
      const ratio = ease(right.easing, Math.max(0, Math.min(1, (time - left.time) / span)));
      const value = left.value.map(
        (entryValue, index) => entryValue + (right.value[index]! - entryValue) * ratio,
      ) as [number, number, number];
      if (track.property === 'position') entry.root.position.set(...value);
      else if (track.property === 'rotation') entry.root.rotation.set(...value);
      else entry.root.scale.set(...value);
    }
    render();
  }

  async function buildExportScene(source: ThreeSceneDocument): Promise<THREE.Group> {
    const output = new THREE.Group();
    output.name = source.name;
    const materialMap = new Map<string, THREE.MeshStandardMaterial>();
    const loadedTextures: THREE.Texture[] = [];
    for (const material of source.materials) {
      const built = materialFor(material, new Map());
      if (material.textureAttachmentId) {
        try {
          const texture = await new THREE.TextureLoader().loadAsync(
            `/api/attachments/${material.textureAttachmentId}`,
          );
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.wrapS = THREE.RepeatWrapping;
          texture.wrapT = THREE.RepeatWrapping;
          texture.repeat.set(material.textureRepeat[0], material.textureRepeat[1]);
          built.map = texture;
          built.needsUpdate = true;
          loadedTextures.push(texture);
        } catch {
          // Export still contains geometry if a texture cannot be read.
        }
      }
      materialMap.set(material.id, built);
    }
    const created = new Map<string, THREE.Object3D>();
    for (const object of source.objects) {
      const geometry = geometryFor(object.geometry);
      let root: THREE.Object3D;
      if (object.type === 'group') root = new THREE.Group();
      else if (object.type === 'model' && object.assetId) {
        root = new THREE.Group();
        try {
          const loaded =
            object.modelFormat === 'obj'
              ? await new OBJLoader().loadAsync(`/api/attachments/${object.assetId}`)
              : (await new GLTFLoader().loadAsync(`/api/attachments/${object.assetId}`)).scene;
          root.add(loaded);
        } catch {
          root.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5)));
        }
      } else if (geometry) {
        const material = object.materialId
          ? (materialMap.get(object.materialId) ?? materialFor(undefined, new Map()))
          : materialFor(undefined, new Map());
        if (object.instances.length > 0) {
          const instanced = new THREE.InstancedMesh(
            geometry,
            material,
            object.instances.length + 1,
          );
          const matrix = new THREE.Matrix4();
          instanced.setMatrixAt(0, matrix.identity());
          object.instances.forEach((instance, index) => {
            matrix.compose(
              new THREE.Vector3(...instance.position),
              new THREE.Quaternion().setFromEuler(new THREE.Euler(...instance.rotation)),
              new THREE.Vector3(...instance.scale),
            );
            instanced.setMatrixAt(index + 1, matrix);
          });
          root = instanced;
        } else {
          root = new THREE.Mesh(geometry, material);
        }
      } else {
        root = new THREE.Group();
      }
      root.name = object.name;
      applyTransform(root, object);
      created.set(object.id, root);
    }
    for (const object of source.objects) {
      const root = created.get(object.id);
      if (!root) continue;
      (object.parentId ? created.get(object.parentId) : output)?.add(root);
    }
    return output;
  }

  async function exportGLB(): Promise<Blob> {
    const exportScene = await buildExportScene(documentScene);
    try {
      const result = await new GLTFExporter().parseAsync(exportScene, { binary: true });
      return new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' });
    } finally {
      disposeObject(exportScene);
    }
  }

  async function exportGLTF(): Promise<Blob> {
    const exportScene = await buildExportScene(documentScene);
    try {
      const result = await new GLTFExporter().parseAsync(exportScene, { binary: false });
      return new Blob([typeof result === 'string' ? result : JSON.stringify(result)], {
        type: 'model/gltf+json',
      });
    } finally {
      disposeObject(exportScene);
    }
  }

  async function exportOBJ(): Promise<Blob> {
    const exportScene = await buildExportScene(documentScene);
    try {
      const text = new OBJExporter().parse(exportScene);
      return new Blob([text], { type: 'model/obj' });
    } finally {
      disposeObject(exportScene);
    }
  }

  function resetCamera(): void {
    camera.position.set(...documentScene.camera.position);
    controls.target.set(...documentScene.camera.target);
    camera.lookAt(controls.target);
    controls.update();
    render();
  }

  function focusObject(id: string): void {
    const entry = runtime.get(id);
    if (!entry) return;
    const world = entry.root.getWorldPosition(new THREE.Vector3());
    controls.target.copy(world);
    if (documentScene.settings.navigation === 'orbit') {
      const offset = camera.position.clone().sub(controls.target);
      const distance = Math.max(2, offset.length());
      camera.position.copy(world.clone().add(offset.normalize().multiplyScalar(distance)));
    }
    camera.lookAt(world);
    controls.update();
    render();
  }

  function dispose(): void {
    disposed = true;
    loadingToken += 1;
    cancelAnimationFrame(frame);
    resizeObserver.disconnect();
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
    canvas.removeEventListener('webglcontextlost', onContextLost);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    controls.dispose();
    transform.dispose();
    for (const disposable of disposables) disposable.dispose();
    for (const texture of textures.values()) texture.dispose();
    environmentTexture.dispose();
    renderer.dispose();
    canvas.remove();
  }

  update(initial, null);
  return {
    update,
    setAnimationTime,
    resetCamera,
    focusObject,
    exportGLB,
    exportGLTF,
    exportOBJ,
    dispose,
  };
}
