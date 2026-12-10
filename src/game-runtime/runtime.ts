import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';

import type {
  GameEntity,
  GameLevel,
  GameProjectDocument,
  GameRuntimeProject,
  Vec3,
} from '../lib/modules/game/types';

type RuntimeStatus = 'menu' | 'playing' | 'paused' | 'complete' | 'gameover' | 'error';

interface InputState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  jump: boolean;
  run: boolean;
  interact: boolean;
  interactPressed: boolean;
}

interface RuntimeEntity {
  entity: GameEntity;
  basePosition: Vec3;
  collected: boolean;
  activated: boolean;
  triggered: boolean;
  active: boolean;
  mesh: THREE.Object3D | null;
}

interface PlayerState {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  grounded: boolean;
  yaw: number;
  speed: number;
}

interface DebugSnapshot {
  status: RuntimeStatus;
  levelId: string;
  score: number;
  health: number;
  timer: number;
  fps: number;
  audio: string;
  player: { x: number; y: number; z: number };
  collectibles: number;
  checkpoints: number;
  quizIndex: number;
  flags: string[];
  entities: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function vec3(value: Vec3): THREE.Vector3 {
  return new THREE.Vector3(value[0], value[1], value[2]);
}

function copy(value: THREE.Vector3): Vec3 {
  return [value.x, value.y, value.z];
}

function distance2D(a: THREE.Vector3, b: THREE.Vector3): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function distance3D(a: THREE.Vector3, b: THREE.Vector3): number {
  return a.distanceTo(b);
}

function overlaps(
  aPos: THREE.Vector3,
  aSize: Vec3,
  bPos: THREE.Vector3,
  bSize: Vec3,
  axes: '2d' | '3d',
): boolean {
  const ax = Math.abs(aPos.x - bPos.x) < (aSize[0] + bSize[0]) / 2;
  const ay = Math.abs(aPos.y - bPos.y) < (aSize[1] + bSize[1]) / 2;
  if (!ax || !ay) return false;
  if (axes === '2d') return true;
  return Math.abs(aPos.z - bPos.z) < (aSize[2] + bSize[2]) / 2;
}

class GameAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicSource: AudioBufferSourceNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private state = 'suspended';

  constructor(private readonly project: GameProjectDocument) {}

  get status(): string {
    return this.state;
  }

  async unlock(): Promise<void> {
    try {
      this.context ??= new AudioContext();
      this.master ??= this.context.createGain();
      this.master.gain.value = this.project.audio.muted ? 0 : this.project.audio.master;
      this.master.connect(this.context.destination);
      this.musicGain ??= this.context.createGain();
      this.musicGain.gain.value = this.project.audio.music;
      this.musicGain.connect(this.master);
      if (this.context.state === 'suspended') await this.context.resume();
      this.state = this.context.state;
    } catch {
      this.state = 'unavailable';
    }
  }

  setMuted(muted: boolean): void {
    this.project.audio.muted = muted;
    if (this.master && this.context) {
      this.master.gain.setTargetAtTime(
        muted ? 0 : this.project.audio.master,
        this.context.currentTime,
        0.02,
      );
    }
  }

  async loadAsset(id: string, dataUrl: string): Promise<void> {
    if (this.buffers.has(id)) return;
    try {
      this.context ??= new AudioContext();
      const response = await fetch(dataUrl);
      const bytes = await response.arrayBuffer();
      this.buffers.set(id, await this.context.decodeAudioData(bytes));
      this.state = this.context.state;
    } catch {
      this.state = 'decode_failed';
    }
  }

  playMusic(id: string | null): void {
    if (!id || !this.context || !this.musicGain || !this.buffers.has(id)) return;
    try {
      this.stopMusic();
      const source = this.context.createBufferSource();
      source.buffer = this.buffers.get(id)!;
      source.loop = true;
      source.connect(this.musicGain);
      source.start();
      this.musicSource = source;
      this.state = this.context.state;
    } catch {
      this.state = 'playback_failed';
    }
  }

  stopMusic(): void {
    try {
      this.musicSource?.stop();
    } catch {
      // The source may already have stopped.
    }
    this.musicSource = null;
  }

  beep(kind: 'jump' | 'collect' | 'hit' | 'checkpoint' | 'goal' | 'click' | 'complete'): void {
    if (!this.context || !this.master || this.project.audio.muted) return;
    const map: Record<string, [number, number, OscillatorType]> = {
      jump: [440, 0.09, 'triangle'],
      collect: [880, 0.12, 'sine'],
      hit: [120, 0.16, 'sawtooth'],
      checkpoint: [660, 0.14, 'sine'],
      goal: [990, 0.22, 'triangle'],
      click: [320, 0.05, 'square'],
      complete: [1_180, 0.3, 'sine'],
    };
    const [frequency, duration, type] = map[kind] ?? [440, 0.1, 'sine'];
    try {
      const oscillator = this.context.createOscillator();
      const gain = this.context.createGain();
      oscillator.type = type;
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, this.context.currentTime);
      gain.gain.exponentialRampToValueAtTime(
        Math.max(0.0002, this.project.audio.sfx * 0.12),
        this.context.currentTime + 0.01,
      );
      gain.gain.exponentialRampToValueAtTime(0.0001, this.context.currentTime + duration);
      oscillator.connect(gain);
      gain.connect(this.master);
      oscillator.start();
      oscillator.stop(this.context.currentTime + duration + 0.02);
      this.state = this.context.state;
    } catch {
      this.state = 'playback_failed';
    }
  }
}

export class GameRuntime {
  private readonly project: GameProjectDocument;
  private readonly assets = new Map<string, { kind: string; mimeType: string; dataUrl: string }>();
  private readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly audio: GameAudio;
  private readonly loader = new GLTFLoader();
  private readonly objLoader = new OBJLoader();
  private readonly input: InputState = {
    left: false,
    right: false,
    up: false,
    down: false,
    jump: false,
    run: false,
    interact: false,
    interactPressed: false,
  };
  private readonly keys = new Set<string>();
  private readonly touchButtons = new Map<string, HTMLElement>();
  private status: RuntimeStatus = 'menu';
  private levelIndex = 0;
  private level: GameLevel;
  private entities: RuntimeEntity[] = [];
  private player: PlayerState = {
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    grounded: false,
    yaw: 0,
    speed: 0,
  };
  private score = 0;
  private health = 3;
  private elapsed = 0;
  private timer = 0;
  private checkpointCount = 0;
  private checkpointPosition = new THREE.Vector3();
  private flags = new Set<string>();
  private inventory = new Map<string, number>();
  private quizIndex = 0;
  private quizCorrect = 0;
  private dialogueOpen = false;
  private dialogueEntity: RuntimeEntity | null = null;
  private invulnerable = 0;
  private fps = 0;
  private frameCount = 0;
  private fpsTime = 0;
  private lastTime = 0;
  private lastTelemetry = 0;
  private cameraYaw = 0;
  private cameraPitch = 0.25;
  private cameraDistance = 8;
  private cameraHeight = 4;
  private readonly reducedMotion: boolean;
  private touchCapable = false;
  private threeRenderer: THREE.WebGLRenderer | null = null;
  private threeScene: THREE.Scene | null = null;
  private threeCamera: THREE.PerspectiveCamera | null = null;
  private threePlayer: THREE.Mesh | null = null;
  private threeColliders: RuntimeEntity[] = [];
  private hudScore!: HTMLElement;
  private hudHealth!: HTMLElement;
  private hudTimer!: HTMLElement;
  private hudObjective!: HTMLElement;
  private hudInventory!: HTMLElement;
  private hudFps!: HTMLElement;
  private overlay!: HTMLElement;
  private overlayPanel!: HTMLElement;
  private dialoguePanel!: HTMLElement;
  private quizPanel!: HTMLElement;
  private toast!: HTMLElement;
  private touchPad!: HTMLElement;
  private pausedForVisibility = false;
  private disposed = false;

  constructor(payload: GameRuntimeProject) {
    this.project = JSON.parse(JSON.stringify(payload.project)) as GameProjectDocument;
    for (const asset of payload.assets) {
      this.assets.set(asset.id, {
        kind: asset.kind,
        mimeType: asset.mimeType,
        dataUrl: asset.dataUrl,
      });
    }
    this.reducedMotion =
      this.project.controls.accessibility.reducedMotion ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.touchCapable =
      window.matchMedia('(pointer: coarse)').matches ||
      navigator.maxTouchPoints > 0 ||
      window.innerWidth < 700;
    const root = document.getElementById('ae-game-root');
    if (!root) throw new Error('The game mount point is missing.');
    this.root = root;
    this.installStyles();
    root.innerHTML = `
      <canvas class="ae-game-canvas" aria-label="Game viewport"></canvas>
      <div class="ae-game-hud" aria-live="polite">
        <div class="ae-game-hud__left">
          <span data-hud="score">SCORE 0</span>
          <span data-hud="health">HP 3</span>
          <span data-hud="timer">00:00</span>
        </div>
        <div class="ae-game-hud__right">
          <span data-hud="objective"></span>
          <span data-hud="inventory"></span>
          <span data-hud="fps" hidden></span>
        </div>
      </div>
      <div class="ae-game-toast" role="status" aria-live="polite"></div>
      <div class="ae-game-overlay" hidden>
        <div class="ae-game-panel" role="dialog" aria-modal="true"></div>
      </div>
      <div class="ae-game-dialogue" hidden></div>
      <div class="ae-game-quiz" hidden></div>
      <div class="ae-game-touch" hidden></div>
    `;
    this.canvas = root.querySelector('canvas') as HTMLCanvasElement;
    const context = this.canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D is unavailable in this browser.');
    this.ctx = context;
    this.hudScore = root.querySelector('[data-hud="score"]') as HTMLElement;
    this.hudHealth = root.querySelector('[data-hud="health"]') as HTMLElement;
    this.hudTimer = root.querySelector('[data-hud="timer"]') as HTMLElement;
    this.hudObjective = root.querySelector('[data-hud="objective"]') as HTMLElement;
    this.hudInventory = root.querySelector('[data-hud="inventory"]') as HTMLElement;
    this.hudFps = root.querySelector('[data-hud="fps"]') as HTMLElement;
    this.overlay = root.querySelector('.ae-game-overlay') as HTMLElement;
    this.overlayPanel = root.querySelector('.ae-game-panel') as HTMLElement;
    this.dialoguePanel = root.querySelector('.ae-game-dialogue') as HTMLElement;
    this.quizPanel = root.querySelector('.ae-game-quiz') as HTMLElement;
    this.toast = root.querySelector('.ae-game-toast') as HTMLElement;
    this.touchPad = root.querySelector('.ae-game-touch') as HTMLElement;
    this.audio = new GameAudio(this.project);
    this.level = this.project.levels[0]!;
    this.loadLevel(
      this.project.levels.findIndex((entry) => entry.id === this.project.startLevelId),
    );
    this.bindInput();
    this.bindWindow();
    this.buildTouchControls();
    this.updateHud();
    this.showMenu();
    document.body.dataset.aeGameReady = 'true';
    window.requestAnimationFrame(this.loop);
  }

  dispose(): void {
    this.disposed = true;
    this.audio.stopMusic();
    this.threeRenderer?.dispose();
    this.threeRenderer = null;
  }

  private installStyles(): void {
    const style = document.createElement('style');
    style.textContent = `
      :root { color-scheme: dark; }
      * { box-sizing: border-box; }
      html, body { margin: 0; height: 100%; background: #050506; overflow: hidden; }
      body { font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif; }
      #ae-game-root { position: fixed; inset: 0; overflow: hidden; background: #050506;
        --accent: ${this.project.ui.accent}; --panel: ${this.project.ui.panel};
        --ink: ${this.project.ui.text}; --radius: ${this.project.ui.radius}px;
        --safe-top: env(safe-area-inset-top, 0px); --safe-bottom: env(safe-area-inset-bottom, 0px);
        --safe-left: env(safe-area-inset-left, 0px); --safe-right: env(safe-area-inset-right, 0px);
      }
      .ae-game-canvas { display: block; width: 100%; height: 100%; touch-action: none; }
      .ae-game-hud { position: absolute; inset: 0 0 auto; display: flex; justify-content: space-between;
        gap: 0.75rem; padding: calc(var(--safe-top) + 0.75rem) calc(var(--safe-right) + 0.85rem)
        0.6rem calc(var(--safe-left) + 0.85rem); pointer-events: none; color: var(--ink);
        font-size: clamp(0.62rem, 2.6vw, 0.78rem); letter-spacing: 0.08em; text-transform: uppercase; }
      .ae-game-hud__left, .ae-game-hud__right { display: flex; flex-wrap: wrap; align-items: center;
        gap: 0.5rem 0.8rem; max-width: 70%; }
      .ae-game-hud__right { justify-content: flex-end; text-align: right; }
      .ae-game-hud span { padding: 0.25rem 0.5rem; border: 1px solid rgba(255,255,255,0.12);
        border-radius: 999px; background: rgba(5,5,6,0.58); backdrop-filter: blur(8px); }
      .ae-game-toast { position: absolute; left: 50%; top: calc(var(--safe-top) + 3.8rem);
        transform: translateX(-50%); max-width: min(90%, 32rem); padding: 0.55rem 0.9rem;
        border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent);
        border-radius: var(--radius); background: rgba(8,9,11,0.9); color: var(--ink);
        font-size: 0.8rem; opacity: 0; transition: opacity 160ms ease; pointer-events: none; }
      .ae-game-toast.is-visible { opacity: 1; }
      .ae-game-overlay { position: absolute; inset: 0; display: grid; place-items: center;
        padding: calc(var(--safe-top) + 1rem) calc(var(--safe-right) + 1rem)
        calc(var(--safe-bottom) + 1rem) calc(var(--safe-left) + 1rem);
        background: radial-gradient(circle at 50% 40%, rgba(10,11,13,0.6), rgba(3,3,4,0.88)); }
      .ae-game-overlay[hidden] { display: none; }
      .ae-game-panel { width: min(92vw, 27rem); max-height: 100%; overflow-y: auto; overscroll-behavior: contain;
        padding: clamp(1rem, 4vw, 2rem);
        border: 1px solid rgba(255,255,255,0.13); border-radius: calc(var(--radius) + 4px);
        background: color-mix(in srgb, var(--panel) 92%, black); color: var(--ink);
        box-shadow: 0 24px 80px rgba(0,0,0,0.6); text-align: left; }
      .ae-game-panel h1 { margin: 0 0 0.4rem; font-family: Orbitron, ui-sans-serif, sans-serif;
        font-size: clamp(1.45rem, 7vw, 2.2rem); font-weight: 600; letter-spacing: 0.04em; }
      .ae-game-panel p { margin: 0 0 1rem; color: rgba(244,241,232,0.72); font-size: 0.9rem;
        line-height: 1.5; }
      .ae-game-panel__meta { display: flex; flex-wrap: wrap; gap: 0.5rem 1rem; margin: 0 0 1.1rem;
        color: rgba(244,241,232,0.6); font-size: 0.72rem; letter-spacing: 0.08em;
        text-transform: uppercase; }
      @media (max-height: 300px) {
        .ae-game-overlay { padding: calc(var(--safe-top) + 0.4rem) calc(var(--safe-right) + 0.4rem)
          calc(var(--safe-bottom) + 0.4rem) calc(var(--safe-left) + 0.4rem); }
        .ae-game-panel { padding: 0.75rem; }
        .ae-game-panel h1 { margin-bottom: 0.2rem; font-size: 1.15rem; }
        .ae-game-panel p { margin-bottom: 0.45rem; font-size: 0.75rem; line-height: 1.3; }
        .ae-game-panel p:nth-of-type(2) { display: none; }
        .ae-game-button { min-height: 38px; padding: 0.4rem 0.75rem; }
      }
      @media (max-height: 220px) {
        .ae-game-panel p { display: none; }
        .ae-game-panel h1 { margin-bottom: 0.45rem; font-size: 1.05rem; }
      }
      .ae-game-actions { display: flex; flex-wrap: wrap; gap: 0.55rem; }
      .ae-game-button { min-height: 44px; padding: 0.62rem 1rem; border: 1px solid rgba(255,255,255,0.18);
        border-radius: var(--radius); background: rgba(255,255,255,0.06); color: var(--ink);
        font: inherit; font-size: 0.8rem; letter-spacing: 0.06em; text-transform: uppercase;
        cursor: pointer; touch-action: manipulation; }
      .ae-game-button:hover { border-color: color-mix(in srgb, var(--accent) 55%, transparent); }
      .ae-game-button--primary { border-color: var(--accent); background: var(--accent); color: #090909; }
      .ae-game-dialogue { position: absolute; left: 50%; bottom: calc(var(--safe-bottom) + 1rem);
        transform: translateX(-50%); width: min(92vw, 38rem); padding: 1rem; border-radius: var(--radius);
        border: 1px solid rgba(255,255,255,0.16); background: rgba(7,8,10,0.94); color: var(--ink);
        z-index: 4; }
      .ae-game-dialogue[hidden] { display: none; }
      .ae-game-dialogue__line { margin: 0 0 0.55rem; font-size: 0.88rem; line-height: 1.45; }
      .ae-game-dialogue__speaker { display: block; margin-bottom: 0.18rem; color: var(--accent);
        font-size: 0.68rem; letter-spacing: 0.12em; text-transform: uppercase; }
      .ae-game-dialogue__choices { display: flex; flex-direction: column; gap: 0.45rem; margin-top: 0.7rem; }
      .ae-game-quiz { position: absolute; inset: 0; display: grid; place-items: center; padding:
        calc(var(--safe-top) + 1rem) calc(var(--safe-right) + 1rem) calc(var(--safe-bottom) + 1rem)
        calc(var(--safe-left) + 1rem); background: rgba(4,5,6,0.86); z-index: 3; }
      .ae-game-quiz[hidden] { display: none; }
      .ae-game-quiz__card { width: min(92vw, 34rem); padding: clamp(1.1rem, 4vw, 1.8rem);
        border: 1px solid rgba(255,255,255,0.14); border-radius: calc(var(--radius) + 4px);
        background: var(--panel); color: var(--ink); }
      .ae-game-quiz__card h2 { margin: 0 0 0.35rem; font-size: 0.7rem; letter-spacing: 0.12em;
        color: var(--accent); text-transform: uppercase; }
      .ae-game-quiz__card p { margin: 0 0 1rem; font-size: clamp(1rem, 4.2vw, 1.25rem); line-height: 1.4; }
      .ae-game-quiz__options { display: grid; gap: 0.55rem; }
      .ae-game-quiz__feedback { margin-top: 0.8rem; color: rgba(244,241,232,0.72); font-size: 0.85rem; }
      .ae-game-touch { position: absolute; inset: auto 0 0; display: flex; align-items: flex-end;
        justify-content: space-between; gap: 1rem; padding: 0 calc(var(--safe-right) + 1rem)
        calc(var(--safe-bottom) + 1rem) calc(var(--safe-left) + 1rem); pointer-events: none; z-index: 2; }
      .ae-game-touch[hidden] { display: none; }
      .ae-game-touch__dpad { display: grid; grid-template-columns: repeat(3, var(--button-size));
        grid-template-rows: repeat(3, var(--button-size)); gap: 0.28rem; pointer-events: auto; }
      .ae-game-touch__actions { display: flex; align-items: flex-end; gap: 0.55rem; pointer-events: auto; }
      .ae-game-touch button { width: var(--button-size); height: var(--button-size); min-width: 44px;
        min-height: 44px; border-radius: 50%; border: 1px solid rgba(255,255,255,0.22);
        background: rgba(12,13,16,var(--button-opacity)); color: var(--ink); font: inherit;
        font-size: 0.62rem; letter-spacing: 0.06em; touch-action: none; user-select: none;
        -webkit-user-select: none; }
      .ae-game-touch button.is-held { border-color: var(--accent); background: color-mix(in srgb,
        var(--accent) 28%, rgba(12,13,16,var(--button-opacity))); }
      .ae-game-touch__up { grid-column: 2; grid-row: 1; }
      .ae-game-touch__left { grid-column: 1; grid-row: 2; }
      .ae-game-touch__right { grid-column: 3; grid-row: 2; }
      .ae-game-touch__down { grid-column: 2; grid-row: 3; }
      .ae-game-touch__action { width: calc(var(--button-size) * 1.16) !important;
        height: calc(var(--button-size) * 1.16) !important; }
      @media (pointer: fine) and (min-width: 700px) { .ae-game-touch { display: none !important; } }
      @media (max-width: 420px) { .ae-game-hud { font-size: 0.6rem; } .ae-game-hud__right { max-width: 46%; } }
      @media (prefers-reduced-motion: reduce) { .ae-game-toast { transition: none; } }
    `;
    document.head.appendChild(style);
  }
  private loadLevel(index: number): void {
    const safeIndex = index >= 0 && index < this.project.levels.length ? index : 0;
    this.levelIndex = safeIndex;
    this.level = this.project.levels[safeIndex]!;
    this.entities = this.level.entities.map((entity) => ({
      entity: JSON.parse(JSON.stringify(entity)) as GameEntity,
      basePosition: [...entity.position] as Vec3,
      collected: false,
      activated: false,
      triggered: false,
      active: true,
      mesh: null,
    }));
    const player = this.entities.find((entry) => entry.entity.id === this.project.player.entityId);
    const spawn = player ? player.entity.position : this.level.spawn;
    this.player.position.set(spawn[0], spawn[1], spawn[2]);
    this.player.velocity.set(0, 0, 0);
    this.player.grounded = false;
    this.player.yaw = this.level.spawnYaw;
    this.player.speed = 0;
    this.checkpointPosition.set(spawn[0], spawn[1], spawn[2]);
    this.cameraYaw = this.level.spawnYaw;
    this.cameraPitch = this.level.camera.mode === 'first_person' ? 0 : 0.22;
    this.cameraDistance = this.level.camera.distance;
    this.cameraHeight = this.level.camera.height;
    this.score = 0;
    this.health = this.project.player.health;
    this.elapsed = 0;
    this.timer = this.level.timeLimitSeconds;
    this.checkpointCount = 0;
    this.flags.clear();
    this.inventory.clear();
    this.quizIndex = 0;
    this.quizCorrect = 0;
    this.invulnerable = 0;
    this.dialogueOpen = false;
    this.dialogueEntity = null;
    this.dialoguePanel.hidden = true;
    this.quizPanel.hidden = true;
    if (this.level.runtime === 'exploration') this.buildThreeScene();
    else this.teardownThree();
    this.updateHud();
    this.setQuizPanel();
  }

  private bindWindow(): void {
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('blur', () => {
      if (this.status === 'playing') this.pause();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.status === 'playing') {
        this.pausedForVisibility = true;
        this.pause();
      } else if (!document.hidden && this.pausedForVisibility) {
        this.pausedForVisibility = false;
        this.resume();
      }
    });
    window.addEventListener('error', (event) => this.reportError(event.message));
    window.addEventListener('unhandledrejection', (event) =>
      this.reportError(
        event.reason instanceof Error ? event.reason.message : 'A game promise failed.',
      ),
    );
    this.resize();
  }

  private pointer: { id: number; x: number; y: number } | null = null;

  private bindInput(): void {
    window.addEventListener('keydown', (event) => {
      const key = event.key.toLowerCase();
      this.keys.add(key);
      if (
        this.status === 'playing' &&
        ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)
      ) {
        event.preventDefault();
      }
      const keyboard = this.project.controls.keyboard;
      if (key === keyboard.pause.toLowerCase()) {
        if (this.status === 'playing') this.pause();
        else if (this.status === 'paused' && !this.dialogueOpen) this.resume();
      }
      if (key === keyboard.restart.toLowerCase() && this.status !== 'menu') this.restartLevel();
      if (key === keyboard.interact.toLowerCase()) this.input.interactPressed = true;
      this.syncKeyboard();
    });
    window.addEventListener('keyup', (event) => {
      this.keys.delete(event.key.toLowerCase());
      this.syncKeyboard();
    });
    this.canvas.addEventListener('pointerdown', (event) => {
      this.canvas.setPointerCapture(event.pointerId);
      if (this.level.runtime === 'exploration') {
        this.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }
    });
    this.canvas.addEventListener('pointermove', (event) => {
      if (!this.pointer || this.pointer.id !== event.pointerId) return;
      const dx = event.clientX - this.pointer.x;
      const dy = event.clientY - this.pointer.y;
      this.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
      this.cameraYaw -= dx * 0.005 * this.level.camera.sensitivity;
      this.cameraPitch = clamp(
        this.cameraPitch + dy * 0.004 * this.level.camera.sensitivity,
        -0.6,
        1.1,
      );
    });
    this.canvas.addEventListener('pointerup', (event) => {
      if (this.pointer?.id === event.pointerId) this.pointer = null;
    });
    this.canvas.addEventListener('pointercancel', () => {
      this.pointer = null;
    });
  }

  private syncKeyboard(): void {
    const map = this.project.controls.keyboard;
    const has = (value: string): boolean => this.keys.has(value.toLowerCase());
    this.input.left = has(map.left) || has('arrowleft');
    this.input.right = has(map.right) || has('arrowright');
    this.input.up = has(map.forward) || has('arrowup');
    this.input.down = has(map.back) || has('arrowdown');
    this.input.jump = has(map.jump) || has(' ');
    this.input.run = has(map.run);
  }

  private buildTouchControls(): void {
    if (!this.touchCapable || !this.project.controls.touch.show) {
      this.touchPad.hidden = true;
      return;
    }
    const touch = this.project.controls.touch;
    const size = this.project.controls.accessibility.largeControls
      ? Math.max(64, touch.buttonSize)
      : touch.buttonSize;
    this.touchPad.hidden = false;
    this.touchPad.style.setProperty('--button-size', `${size}px`);
    this.touchPad.style.setProperty('--button-opacity', String(touch.opacity));
    const dpad = document.createElement('div');
    dpad.className = 'ae-game-touch__dpad';
    const actions = document.createElement('div');
    actions.className = 'ae-game-touch__actions';
    const add = (
      parent: HTMLElement,
      key: 'up' | 'down' | 'left' | 'right' | 'jump' | 'interact',
      label: string,
      className: string,
    ): void => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.className = className;
      button.setAttribute('aria-label', label);
      const press = (pressed: boolean) => {
        button.classList.toggle('is-held', pressed);
        if (key === 'interact') {
          this.input.interact = pressed;
          if (pressed) this.input.interactPressed = true;
        } else {
          this.input[key] = pressed;
        }
      };
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        press(true);
      });
      button.addEventListener('pointerup', (event) => {
        event.preventDefault();
        press(false);
      });
      button.addEventListener('pointercancel', () => press(false));
      button.addEventListener('lostpointercapture', () => press(false));
      parent.appendChild(button);
      this.touchButtons.set(key, button);
    };
    add(dpad, 'up', 'UP', 'ae-game-touch__up');
    add(dpad, 'left', 'LEFT', 'ae-game-touch__left');
    add(dpad, 'right', 'RIGHT', 'ae-game-touch__right');
    add(dpad, 'down', 'DOWN', 'ae-game-touch__down');
    if (this.level.runtime !== 'racing' && this.level.runtime !== 'topdown') {
      add(actions, 'jump', 'JUMP', 'ae-game-touch__action');
    }
    if (this.level.runtime !== 'racing') {
      add(actions, 'interact', 'USE', 'ae-game-touch__action');
    }
    this.touchPad.replaceChildren(dpad, actions);
    if (this.level.runtime === 'quiz') this.touchPad.hidden = true;
  }
  private showMenu(): void {
    this.status = 'menu';
    this.showOverlay({
      title: this.project.ui.title,
      body: this.project.ui.subtitle,
      hint: this.project.ui.controlsHint,
      actions: [
        {
          label: this.project.ui.startLabel,
          primary: true,
          onClick: () => {
            this.startGame();
          },
        },
      ],
    });
    this.syncTouchVisibility();
  }

  private showOverlay(input: {
    title: string;
    body: string;
    hint?: string;
    meta?: string[];
    actions: Array<{ label: string; primary?: boolean; onClick: () => void }>;
  }): void {
    this.overlayPanel.replaceChildren();
    const heading = document.createElement('h1');
    heading.textContent = input.title;
    const body = document.createElement('p');
    body.textContent = input.body;
    this.overlayPanel.append(heading, body);
    if (input.hint) {
      const hint = document.createElement('p');
      hint.textContent = input.hint;
      this.overlayPanel.appendChild(hint);
    }
    if (input.meta && input.meta.length > 0) {
      const meta = document.createElement('div');
      meta.className = 'ae-game-panel__meta';
      for (const value of input.meta) {
        const item = document.createElement('span');
        item.textContent = value;
        meta.appendChild(item);
      }
      this.overlayPanel.appendChild(meta);
    }
    const actions = document.createElement('div');
    actions.className = 'ae-game-actions';
    for (const action of input.actions) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `ae-game-button${action.primary ? ' ae-game-button--primary' : ''}`;
      button.textContent = action.label;
      button.addEventListener('click', () => {
        this.audio.beep('click');
        action.onClick();
      });
      actions.appendChild(button);
    }
    this.overlayPanel.appendChild(actions);
    this.overlay.hidden = false;
  }

  private hideOverlay(): void {
    this.overlay.hidden = true;
  }

  private startGame(): void {
    void this.audio.unlock();
    if (this.level.musicAttachmentId) this.audio.playMusic(this.level.musicAttachmentId);
    else if (this.project.audio.musicAttachmentId) {
      this.audio.playMusic(this.project.audio.musicAttachmentId);
    }
    this.hideOverlay();
    this.status = 'playing';
    if (this.level.runtime === 'quiz') this.renderQuiz();
    this.syncTouchVisibility();
  }

  private pause(): void {
    if (this.status !== 'playing') return;
    this.status = 'paused';
    this.showOverlay({
      title: this.project.ui.pauseTitle,
      body: 'The game is paused.',
      actions: [
        { label: 'Resume', primary: true, onClick: () => this.resume() },
        { label: this.project.ui.restartLabel, onClick: () => this.restartLevel() },
        { label: this.project.audio.muted ? 'Unmute' : 'Mute', onClick: () => this.toggleMute() },
      ],
    });
    this.syncTouchVisibility();
  }

  private resume(): void {
    if (this.status !== 'paused' || this.dialogueOpen) return;
    this.hideOverlay();
    this.status = 'playing';
    this.syncTouchVisibility();
  }

  private toggleMute(): void {
    this.audio.setMuted(!this.project.audio.muted);
    this.pause();
  }

  private restartLevel(): void {
    this.audio.beep('click');
    this.loadLevel(this.levelIndex);
    this.hideOverlay();
    this.status = 'playing';
    if (this.level.runtime === 'quiz') this.renderQuiz();
    this.syncTouchVisibility();
  }

  private completeLevel(): void {
    if (this.status === 'complete') return;
    this.status = 'complete';
    this.audio.beep('complete');
    const next = this.level.nextLevelId
      ? this.project.levels.find((entry) => entry.id === this.level.nextLevelId)
      : null;
    const actions: Array<{ label: string; primary?: boolean; onClick: () => void }> = [];
    if (next) {
      actions.push({
        label: 'Next level',
        primary: true,
        onClick: () => {
          const index = this.project.levels.findIndex((entry) => entry.id === next.id);
          this.loadLevel(index);
          this.hideOverlay();
          this.status = 'playing';
          if (this.level.runtime === 'quiz') this.renderQuiz();
          this.syncTouchVisibility();
        },
      });
    }
    actions.push({
      label: this.project.ui.restartLabel,
      primary: !next,
      onClick: () => this.restartLevel(),
    });
    this.showOverlay({
      title: this.project.ui.completeTitle,
      body: this.level.objective.label || 'Objective complete.',
      meta: [
        `Score ${this.score}`,
        `Time ${this.formatTime(this.elapsed)}`,
        `Health ${this.health}`,
      ],
      actions,
    });
    this.syncTouchVisibility();
  }

  private gameOver(): void {
    if (this.status === 'gameover') return;
    this.status = 'gameover';
    this.audio.beep('hit');
    this.showOverlay({
      title: this.project.ui.gameOverTitle,
      body: 'The run ended. Try again.',
      meta: [`Score ${this.score}`, `Time ${this.formatTime(this.elapsed)}`],
      actions: [
        { label: this.project.ui.restartLabel, primary: true, onClick: () => this.restartLevel() },
      ],
    });
    this.syncTouchVisibility();
  }

  private syncTouchVisibility(): void {
    if (!this.touchCapable || !this.project.controls.touch.show) {
      this.touchPad.hidden = true;
      return;
    }
    this.touchPad.hidden = this.status !== 'playing' || this.level.runtime === 'quiz';
  }

  private formatTime(seconds: number): string {
    const safe = Math.max(0, Math.floor(seconds));
    return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
  }

  private updateHud(): void {
    this.hudScore.textContent = `SCORE ${this.score}`;
    this.hudHealth.textContent = `HP ${Math.max(0, this.health)}`;
    this.hudTimer.textContent = this.formatTime(
      this.level.timeLimitSeconds > 0 ? this.timer : this.elapsed,
    );
    this.hudObjective.textContent = this.level.objective.label;
    const items = [...this.inventory.entries()]
      .map(([item, count]) => `${item.toUpperCase()} ×${count}`)
      .join(' · ');
    this.hudInventory.textContent = items;
    this.hudFps.textContent = `${this.fps} FPS`;
    this.hudScore.hidden = !this.project.ui.showScore;
    this.hudHealth.hidden = !this.project.ui.showHealth;
    this.hudTimer.hidden = !this.project.ui.showTimer;
    this.hudObjective.hidden = !this.project.ui.showObjective;
    this.hudInventory.hidden = !this.project.ui.showInventory || !items;
    this.hudFps.hidden = !this.project.ui.showFps;
  }

  private toastMessage(message: string): void {
    if (!message) return;
    this.toast.textContent = message;
    this.toast.classList.add('is-visible');
    window.setTimeout(() => this.toast.classList.remove('is-visible'), 2_200);
  }

  private reportError(message: string): void {
    if (this.status === 'error') return;
    this.status = 'error';
    this.showOverlay({
      title: 'Game unavailable',
      body: message.slice(0, 500) || 'The runtime stopped unexpectedly.',
      actions: [{ label: 'Restart', primary: true, onClick: () => window.location.reload() }],
    });
    if (window.parent !== window) {
      window.parent.postMessage(
        { source: 'ae-game-studio', type: 'runtime-error', message: message.slice(0, 500) },
        '*',
      );
    }
  }
  private loop = (time: number): void => {
    if (this.disposed) return;
    const delta = this.lastTime === 0 ? 0 : Math.min(0.05, (time - this.lastTime) / 1000);
    this.lastTime = time;
    this.frameCount += 1;
    this.fpsTime += delta;
    if (this.fpsTime >= 0.5) {
      this.fps = Math.round(this.frameCount / this.fpsTime);
      this.frameCount = 0;
      this.fpsTime = 0;
    }
    if (this.status === 'playing' && !this.dialogueOpen) this.update(delta);
    if (this.level.runtime === 'exploration') this.renderThree();
    else this.renderTwoD();
    this.updateTelemetry(time);
    window.requestAnimationFrame(this.loop);
  };

  private resize(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.max(1, this.root.clientWidth);
    const height = Math.max(1, this.root.clientHeight);
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.threeRenderer) {
      this.threeRenderer.setSize(width, height, false);
      this.threeCamera?.updateProjectionMatrix();
    }
  }

  private update(delta: number): void {
    this.elapsed += delta;
    if (this.level.timeLimitSeconds > 0) {
      this.timer = Math.max(0, this.timer - delta);
      if (this.timer <= 0) {
        this.gameOver();
        return;
      }
    }
    this.invulnerable = Math.max(0, this.invulnerable - delta);
    this.updateMovingEntities(delta);
    if (this.level.runtime === 'quiz') {
      this.updateHud();
      return;
    }
    if (this.level.runtime === 'platformer') this.updatePlatformer(delta);
    else if (this.level.runtime === 'topdown') this.updateTopDown(delta);
    else if (this.level.runtime === 'racing') this.updateRacing(delta);
    else this.updateExploration(delta);
    this.syncPlayerEntity();
    this.updateCollectibles();
    this.updateCheckpoints();
    this.updateSwitches();
    this.updateTriggers();
    this.updateHazards();
    this.updateGoal();
    this.updateNpcInteraction();
    this.input.interactPressed = false;
    this.updateHud();
  }

  private syncPlayerEntity(): void {
    const player = this.playerEntity();
    if (player) {
      player.entity.position = copy(this.player.position);
      if (this.level.runtime !== 'exploration') {
        player.entity.rotation = [0, this.player.yaw, 0];
      }
    }
    if (this.threePlayer) {
      this.threePlayer.position.copy(this.player.position);
      this.threePlayer.rotation.y = this.player.yaw;
    }
  }

  private playerEntity(): RuntimeEntity | undefined {
    return this.entities.find((entry) => entry.entity.id === this.project.player.entityId);
  }

  private inputAxis(): { x: number; y: number } {
    return {
      x: (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0),
      y: (this.input.down ? 1 : 0) - (this.input.up ? 1 : 0),
    };
  }

  private forwardAxis(): number {
    return (this.input.up ? 1 : 0) - (this.input.down ? 1 : 0);
  }

  private staticColliders(): RuntimeEntity[] {
    return this.entities.filter(
      (entry) =>
        entry.active &&
        entry.entity.kind !== 'player' &&
        entry.entity.kind !== 'vehicle' &&
        entry.entity.collision !== 'none' &&
        !['collectible', 'goal', 'checkpoint', 'hazard', 'switch', 'trigger', 'npc'].includes(
          entry.entity.kind,
        ),
    );
  }

  private updateMovingEntities(delta: number): void {
    const time = this.elapsed;
    for (const entry of this.entities) {
      const behavior = entry.entity.behavior;
      if (!entry.active) continue;
      if (behavior.type === 'move_platform' || behavior.type === 'bob') {
        const offset =
          Math.sin(time * Math.max(0.1, behavior.speed) + behavior.phase) * behavior.distance;
        entry.entity.position = [...entry.basePosition] as Vec3;
        entry.entity.position[behavior.axis === 'x' ? 0 : behavior.axis === 'y' ? 1 : 2] += offset;
      } else if (behavior.type === 'patrol') {
        const offset =
          Math.sin(time * Math.max(0.1, behavior.speed) + behavior.phase) * behavior.distance;
        entry.entity.position = [...entry.basePosition] as Vec3;
        entry.entity.position[behavior.axis === 'z' ? 2 : behavior.axis === 'y' ? 1 : 0] += offset;
      } else if (behavior.type === 'spin') {
        entry.entity.rotation[1] += Math.max(0.1, behavior.speed) * delta;
      } else if (behavior.type === 'chase') {
        const direction = this.player.position.clone().sub(vec3(entry.entity.position));
        const distance = direction.length();
        if (distance > 0.01) {
          direction.normalize();
          const step = Math.max(0.1, behavior.speed) * delta;
          entry.entity.position[0] += direction.x * step;
          entry.entity.position[2] += direction.z * step;
        }
      }
      if (entry.mesh) {
        entry.mesh.position.set(
          entry.entity.position[0],
          entry.entity.position[1],
          entry.entity.position[2],
        );
        entry.mesh.rotation.y = entry.entity.rotation[1];
      }
    }
  }

  private updateCollectibles(): void {
    const playerSize = this.playerEntity()?.entity.size ?? [1, 1, 1];
    for (const entry of this.entities) {
      if (entry.entity.kind !== 'collectible' || entry.collected || !entry.active) continue;
      const target = vec3(entry.entity.position);
      const close =
        this.level.runtime === 'exploration'
          ? distance3D(this.player.position, target) <
            Math.max(0.8, entry.entity.size[0] / 2 + playerSize[0] / 2 + 0.4)
          : distance2D(this.player.position, target) <
            Math.max(14, entry.entity.size[0] / 2 + playerSize[0] / 2 + 6);
      if (!close) continue;
      entry.collected = true;
      entry.active = false;
      if (entry.mesh) entry.mesh.visible = false;
      const points = entry.entity.behavior.points || 1;
      this.score += points;
      if (entry.entity.behavior.item) {
        this.inventory.set(
          entry.entity.behavior.item,
          (this.inventory.get(entry.entity.behavior.item) ?? 0) + 1,
        );
      }
      this.audio.beep('collect');
      this.toastMessage(entry.entity.behavior.message || `${entry.entity.name} collected.`);
    }
  }

  private updateCheckpoints(): void {
    const playerSize = this.playerEntity()?.entity.size ?? [1, 1, 1];
    for (const entry of this.entities) {
      if (entry.entity.kind !== 'checkpoint' || entry.activated || !entry.active) continue;
      const target = vec3(entry.entity.position);
      const close =
        this.level.runtime === 'exploration'
          ? distance3D(this.player.position, target) < Math.max(1.2, entry.entity.size[0] / 2 + 0.8)
          : distance2D(this.player.position, target) <
            Math.max(24, entry.entity.size[0] / 2 + playerSize[0] / 2 + 8);
      if (!close) continue;
      entry.activated = true;
      this.checkpointPosition.copy(target);
      if (this.level.runtime === 'racing') {
        this.checkpointCount += 1;
        this.score += entry.entity.behavior.points || 1;
      }
      this.audio.beep('checkpoint');
      this.toastMessage(entry.entity.behavior.message || 'Checkpoint reached.');
    }
  }

  private updateSwitches(): void {
    for (const entry of this.entities) {
      if (entry.entity.kind !== 'switch' || entry.activated || !entry.active) continue;
      const target = vec3(entry.entity.position);
      const playerSize = this.playerEntity()?.entity.size ?? [1, 1, 1];
      const close =
        this.level.runtime === 'exploration'
          ? distance3D(this.player.position, target) < 1.6
          : distance2D(this.player.position, target) <
            Math.max(24, entry.entity.size[0] / 2 + playerSize[0] / 2 + 4);
      if (!close) continue;
      entry.activated = true;
      const flag = entry.entity.behavior.flag || entry.entity.id;
      this.flags.add(flag);
      this.score += entry.entity.behavior.points || 0;
      this.audio.beep('checkpoint');
      this.toastMessage(entry.entity.behavior.message || `${entry.entity.name} activated.`);
      this.refreshDoors();
    }
  }

  private refreshDoors(): void {
    for (const entry of this.entities) {
      if (entry.entity.kind !== 'door') continue;
      const switches = this.entities.filter(
        (candidate) =>
          candidate.entity.kind === 'switch' &&
          candidate.entity.behavior.targetId === entry.entity.id,
      );
      if (switches.length === 0) continue;
      const open = switches.every((candidate) => candidate.activated);
      entry.active = !open;
      if (entry.mesh) entry.mesh.visible = entry.active;
    }
  }

  private updateTriggers(): void {
    for (const entry of this.entities) {
      if (
        entry.triggered ||
        !entry.active ||
        (entry.entity.kind !== 'trigger' && entry.entity.behavior.type !== 'trigger')
      ) {
        continue;
      }
      const target = vec3(entry.entity.position);
      const playerSize = this.playerEntity()?.entity.size ?? [1, 1, 1];
      const close =
        this.level.runtime === 'exploration'
          ? distance3D(this.player.position, target) <
            Math.max(1, entry.entity.size[0] / 2 + playerSize[0] / 2)
          : distance2D(this.player.position, target) <
            Math.max(20, entry.entity.size[0] / 2 + playerSize[0] / 2);
      if (!close) continue;
      entry.triggered = true;
      if (entry.entity.behavior.flag) this.flags.add(entry.entity.behavior.flag);
      if (entry.entity.behavior.message) this.toastMessage(entry.entity.behavior.message);
      if (entry.entity.behavior.nextLevelId) {
        this.transitionLevel(entry.entity.behavior.nextLevelId);
        return;
      }
    }
  }

  private updateHazards(): void {
    if (this.invulnerable > 0) return;
    const playerSize = this.playerEntity()?.entity.size ?? [1, 1, 1];
    for (const entry of this.entities) {
      if (entry.entity.kind !== 'hazard' || !entry.active) continue;
      const target = vec3(entry.entity.position);
      const hit =
        this.level.runtime === 'exploration'
          ? distance3D(this.player.position, target) <
            Math.max(0.7, entry.entity.size[0] / 2 + playerSize[0] / 2)
          : distance2D(this.player.position, target) <
            Math.max(16, entry.entity.size[0] / 2 + playerSize[0] / 2 - 4);
      if (!hit) continue;
      const damage = Math.max(1, entry.entity.behavior.damage || 1);
      this.health = Math.max(0, this.health - damage);
      this.invulnerable = 1.2;
      this.audio.beep('hit');
      if (this.health <= 0) {
        this.gameOver();
      } else {
        this.respawn();
      }
      return;
    }
  }

  private updateGoal(): void {
    const goal = this.entities.find((entry) => entry.entity.kind === 'goal' && entry.active);
    if (!goal) return;
    const target = vec3(goal.entity.position);
    const playerSize = this.playerEntity()?.entity.size ?? [1, 1, 1];
    const close =
      this.level.runtime === 'exploration'
        ? distance3D(this.player.position, target) <
          Math.max(1.2, goal.entity.size[0] / 2 + playerSize[0] / 2)
        : distance2D(this.player.position, target) <
          Math.max(26, goal.entity.size[0] / 2 + playerSize[0] / 2);
    if (!close) return;
    if (goal.entity.behavior.requireFlag && !this.flags.has(goal.entity.behavior.requireFlag)) {
      this.toastMessage(goal.entity.behavior.message || 'Something is still missing.');
      return;
    }
    if (this.objectiveMet()) this.completeLevel();
    else this.toastMessage(this.progressMessage());
  }

  private objectiveMet(): boolean {
    const objective = this.level.objective;
    if (objective.type === 'reach') return true;
    if (objective.type === 'collect') return this.collectedCount() >= objective.target;
    if (objective.type === 'score') return this.score >= objective.target;
    if (objective.type === 'checkpoints') return this.checkpointCount >= objective.target;
    if (objective.type === 'quiz') return this.quizCorrect >= objective.target;
    return this.flags.size >= objective.target;
  }

  private collectedCount(): number {
    return this.entities.filter((entry) => entry.entity.kind === 'collectible' && entry.collected)
      .length;
  }

  private progressMessage(): string {
    const objective = this.level.objective;
    if (objective.type === 'collect') {
      return `Collect ${objective.target} items first. ${this.collectedCount()}/${objective.target}.`;
    }
    if (objective.type === 'checkpoints') {
      return `Pass ${objective.target} checkpoints first. ${this.checkpointCount}/${objective.target}.`;
    }
    if (objective.type === 'flags') {
      return `Activate ${objective.target} relays first. ${this.flags.size}/${objective.target}.`;
    }
    return objective.label || 'The objective is incomplete.';
  }

  private respawn(): void {
    this.player.position.copy(this.checkpointPosition);
    this.player.velocity.set(0, 0, 0);
    this.player.grounded = false;
    this.player.speed = 0;
    this.toastMessage('Respawned at the last checkpoint.');
  }
  private updatePlatformer(delta: number): void {
    const axis = this.inputAxis();
    const run = this.input.run ? this.project.player.runMultiplier : 1;
    const speed = this.project.player.speed * run;
    this.player.velocity.x = axis.x * speed;
    const gravity = this.level.gravity > 0 ? this.level.gravity : this.project.player.gravity;
    if (this.input.jump && this.player.grounded) {
      this.player.velocity.y = -this.project.player.jumpVelocity;
      this.player.grounded = false;
      this.audio.beep('jump');
    }
    this.player.velocity.y += gravity * delta;
    if (axis.x !== 0) this.player.yaw = axis.x > 0 ? 0 : Math.PI;
    this.movePlayer2D(this.player.velocity.x * delta, this.player.velocity.y * delta);
    this.player.position.x = clamp(this.player.position.x, 16, this.level.world.width - 16);
    if (this.player.position.y > this.level.world.height + 240) {
      this.health = Math.max(0, this.health - 1);
      if (this.health <= 0) this.gameOver();
      else this.respawn();
    }
  }

  private updateTopDown(delta: number): void {
    const axis = this.inputAxis();
    const speed =
      this.project.player.speed * (this.input.run ? this.project.player.runMultiplier : 1);
    const dx = axis.x * speed * delta;
    const dy = axis.y * speed * delta;
    if (dx !== 0 || dy !== 0) this.player.yaw = Math.atan2(dy, dx);
    this.movePlayer2D(dx, dy, false);
    this.player.position.x = clamp(this.player.position.x, 16, this.level.world.width - 16);
    this.player.position.y = clamp(this.player.position.y, 16, this.level.world.height - 16);
  }

  private updateRacing(delta: number): void {
    const maxSpeed = this.project.player.speed;
    if (this.input.up) this.player.speed += 280 * delta;
    else if (this.input.down) this.player.speed -= 200 * delta;
    else {
      const drag = 120 * delta;
      this.player.speed =
        Math.abs(this.player.speed) <= drag
          ? 0
          : this.player.speed - Math.sign(this.player.speed) * drag;
    }
    this.player.speed = clamp(this.player.speed, -maxSpeed * 0.35, maxSpeed);
    const steering = this.inputAxis().x * 2.1 * clamp(Math.abs(this.player.speed) / 80, 0, 1);
    this.player.yaw += steering * delta * Math.sign(this.player.speed || 1);
    const dx = Math.cos(this.player.yaw) * this.player.speed * delta;
    const dy = Math.sin(this.player.yaw) * this.player.speed * delta;
    const before = this.player.position.clone();
    this.movePlayer2D(dx, dy, false);
    if (this.player.position.distanceTo(before) < Math.hypot(dx, dy) * 0.5) {
      this.player.speed *= -0.22;
      this.player.position.copy(before);
    }
    this.player.position.x = clamp(this.player.position.x, 30, this.level.world.width - 30);
    this.player.position.y = clamp(this.player.position.y, 30, this.level.world.height - 30);
  }

  private updateExploration(delta: number): void {
    const forward = this.forwardAxis();
    const strafe = this.inputAxis().x;
    const direction = new THREE.Vector3(
      -Math.sin(this.cameraYaw) * forward + Math.cos(this.cameraYaw) * strafe,
      0,
      -Math.cos(this.cameraYaw) * forward - Math.sin(this.cameraYaw) * strafe,
    );
    if (direction.lengthSq() > 0) direction.normalize();
    const speed =
      this.project.player.speed * (this.input.run ? this.project.player.runMultiplier : 1);
    this.player.velocity.x = direction.x * speed;
    this.player.velocity.z = direction.z * speed;
    const gravity = this.level.gravity > 0 ? this.level.gravity : this.project.player.gravity;
    if (this.input.jump && this.player.grounded) {
      this.player.velocity.y = this.project.player.jumpVelocity;
      this.player.grounded = false;
      this.audio.beep('jump');
    }
    this.player.velocity.y -= gravity * delta;
    this.player.yaw = this.cameraYaw;
    this.movePlayer3D(
      new THREE.Vector3(
        this.player.velocity.x * delta,
        this.player.velocity.y * delta,
        this.player.velocity.z * delta,
      ),
    );
    const half = this.level.world.width / 2;
    const halfDepth = this.level.world.depth / 2;
    this.player.position.x = clamp(this.player.position.x, -half, half);
    this.player.position.z = clamp(this.player.position.z, -halfDepth, halfDepth);
    if (this.player.position.y < -20) {
      this.health = Math.max(0, this.health - 1);
      if (this.health <= 0) this.gameOver();
      else this.respawn();
    }
  }

  private colliders(): RuntimeEntity[] {
    return this.level.runtime === 'exploration'
      ? [...this.staticColliders(), ...this.threeColliders]
      : this.staticColliders();
  }

  private movePlayer2D(dx: number, dy: number, gravity = true): void {
    const playerSize = this.playerEntity()?.entity.size ?? [1, 1, 1];
    const colliders = this.colliders();
    if (dx !== 0) {
      this.player.position.x += dx;
      for (const entry of colliders) {
        if (
          !overlaps(
            this.player.position,
            playerSize,
            vec3(entry.entity.position),
            entry.entity.size,
            '2d',
          )
        ) {
          continue;
        }
        this.player.position.x =
          dx > 0
            ? entry.entity.position[0] - (entry.entity.size[0] + playerSize[0]) / 2
            : entry.entity.position[0] + (entry.entity.size[0] + playerSize[0]) / 2;
        this.player.velocity.x = 0;
        if (this.level.runtime === 'racing') this.player.speed = 0;
      }
    }
    if (dy !== 0) {
      this.player.position.y += dy;
      if (gravity) this.player.grounded = false;
      for (const entry of colliders) {
        if (
          !overlaps(
            this.player.position,
            playerSize,
            vec3(entry.entity.position),
            entry.entity.size,
            '2d',
          )
        ) {
          continue;
        }
        if (dy > 0) {
          this.player.position.y =
            entry.entity.position[1] - (entry.entity.size[1] + playerSize[1]) / 2;
          if (gravity) this.player.grounded = true;
          this.player.velocity.y = 0;
        } else if (dy < 0) {
          this.player.position.y =
            entry.entity.position[1] + (entry.entity.size[1] + playerSize[1]) / 2;
          this.player.velocity.y = 0;
        }
      }
    }
  }

  private movePlayer3D(delta: THREE.Vector3): void {
    const playerSize = this.playerEntity()?.entity.size ?? [1, 1, 1];
    const colliders = this.colliders();
    if (delta.x !== 0) {
      this.player.position.x += delta.x;
      for (const entry of colliders) {
        if (
          !overlaps(
            this.player.position,
            playerSize,
            vec3(entry.entity.position),
            entry.entity.size,
            '3d',
          )
        ) {
          continue;
        }
        this.player.position.x =
          delta.x > 0
            ? entry.entity.position[0] - (entry.entity.size[0] + playerSize[0]) / 2
            : entry.entity.position[0] + (entry.entity.size[0] + playerSize[0]) / 2;
        this.player.velocity.x = 0;
      }
    }
    if (delta.z !== 0) {
      this.player.position.z += delta.z;
      for (const entry of colliders) {
        if (
          !overlaps(
            this.player.position,
            playerSize,
            vec3(entry.entity.position),
            entry.entity.size,
            '3d',
          )
        ) {
          continue;
        }
        this.player.position.z =
          delta.z > 0
            ? entry.entity.position[2] - (entry.entity.size[2] + playerSize[2]) / 2
            : entry.entity.position[2] + (entry.entity.size[2] + playerSize[2]) / 2;
        this.player.velocity.z = 0;
      }
    }
    if (delta.y !== 0) {
      this.player.position.y += delta.y;
      this.player.grounded = false;
      for (const entry of colliders) {
        if (
          !overlaps(
            this.player.position,
            playerSize,
            vec3(entry.entity.position),
            entry.entity.size,
            '3d',
          )
        ) {
          continue;
        }
        if (delta.y < 0) {
          this.player.position.y =
            entry.entity.position[1] + (entry.entity.size[1] + playerSize[1]) / 2;
          this.player.velocity.y = 0;
          this.player.grounded = true;
        } else if (delta.y > 0) {
          this.player.position.y =
            entry.entity.position[1] - (entry.entity.size[1] + playerSize[1]) / 2;
          this.player.velocity.y = 0;
        }
      }
    }
  }
  private renderTwoD(): void {
    const width = this.root.clientWidth;
    const height = this.root.clientHeight;
    this.ctx.clearRect(0, 0, width, height);
    this.ctx.fillStyle = this.level.background;
    this.ctx.fillRect(0, 0, width, height);
    const maxWidth = this.level.runtime === 'racing' ? 1_200 : 960;
    const maxHeight = this.level.runtime === 'racing' ? 760 : 720;
    const scale = Math.max(width / maxWidth, height / maxHeight, 0.25);
    const viewWidth = width / scale;
    const viewHeight = height / scale;
    const camera = this.player.position;
    const centerX = clamp(
      camera.x,
      Math.min(viewWidth / 2, this.level.world.width / 2),
      Math.max(this.level.world.width - viewWidth / 2, viewWidth / 2),
    );
    const centerY = clamp(
      camera.y,
      Math.min(viewHeight / 2, this.level.world.height / 2),
      Math.max(this.level.world.height - viewHeight / 2, viewHeight / 2),
    );
    this.ctx.save();
    this.ctx.translate(width / 2 - centerX * scale, height / 2 - centerY * scale);
    this.ctx.scale(scale, scale);
    this.drawTwoDBackground(centerX, centerY, viewWidth, viewHeight);
    const ordered = [...this.entities].sort((a, b) => this.entityLayer(a) - this.entityLayer(b));
    for (const entry of ordered) {
      if (!entry.active || entry.collected) continue;
      if (entry.entity.kind === 'player' || entry.entity.kind === 'vehicle') continue;
      this.drawEntity2D(entry);
    }
    this.drawPlayer2D();
    this.ctx.restore();
  }

  private drawTwoDBackground(
    centerX: number,
    centerY: number,
    viewWidth: number,
    viewHeight: number,
  ): void {
    const left = centerX - viewWidth / 2;
    const top = centerY - viewHeight / 2;
    this.ctx.fillStyle = this.level.background;
    this.ctx.fillRect(left, top, viewWidth, viewHeight);
    this.ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    this.ctx.lineWidth = 1;
    const grid = 64;
    const startX = Math.floor(left / grid) * grid;
    const startY = Math.floor(top / grid) * grid;
    this.ctx.beginPath();
    for (let x = startX; x < left + viewWidth; x += grid) {
      this.ctx.moveTo(x, top);
      this.ctx.lineTo(x, top + viewHeight);
    }
    for (let y = startY; y < top + viewHeight; y += grid) {
      this.ctx.moveTo(left, y);
      this.ctx.lineTo(left + viewWidth, y);
    }
    this.ctx.stroke();
    this.ctx.strokeStyle = 'rgba(212,175,55,0.18)';
    this.ctx.lineWidth = 2;
    this.ctx.strokeRect(0, 0, this.level.world.width, this.level.world.height);
  }

  private entityLayer(entry: RuntimeEntity): number {
    const kind = entry.entity.kind;
    if (kind === 'platform' || kind === 'wall' || kind === 'door') return 0;
    if (kind === 'scenery') return 1;
    if (kind === 'moving_platform') return 2;
    if (kind === 'trigger' || kind === 'switch') return 3;
    if (kind === 'checkpoint' || kind === 'goal') return 4;
    if (kind === 'npc') return 5;
    if (kind === 'collectible' || kind === 'hazard') return 6;
    return 2;
  }

  private drawEntity2D(entry: RuntimeEntity): void {
    const entity = entry.entity;
    const [x, y] = entity.position;
    const [w, h] = entity.size;
    const color = entity.color;
    this.ctx.save();
    if (entity.kind === 'platform' || entity.kind === 'wall' || entity.kind === 'door') {
      this.ctx.fillStyle = entity.kind === 'door' ? '#3a3f47' : this.level.groundColor;
      this.ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      this.ctx.lineWidth = 1.5;
      this.ctx.fillRect(x - w / 2, y - h / 2, w, h);
      this.ctx.strokeRect(x - w / 2, y - h / 2, w, h);
      this.ctx.fillStyle = 'rgba(255,255,255,0.06)';
      this.ctx.fillRect(x - w / 2, y - h / 2, w, Math.min(4, h));
    } else if (entity.kind === 'moving_platform') {
      this.ctx.fillStyle = color;
      this.ctx.strokeStyle = 'rgba(240,207,115,0.45)';
      this.ctx.lineWidth = 1.5;
      this.ctx.fillRect(x - w / 2, y - h / 2, w, h);
      this.ctx.strokeRect(x - w / 2, y - h / 2, w, h);
    } else if (entity.kind === 'collectible') {
      this.ctx.shadowColor = color;
      this.ctx.shadowBlur = this.reducedMotion ? 0 : 18;
      this.ctx.fillStyle = color;
      this.ctx.beginPath();
      this.ctx.moveTo(x, y - h / 2);
      this.ctx.lineTo(x + w / 2, y);
      this.ctx.lineTo(x, y + h / 2);
      this.ctx.lineTo(x - w / 2, y);
      this.ctx.closePath();
      this.ctx.fill();
    } else if (entity.kind === 'hazard') {
      this.ctx.fillStyle = color;
      const spikes = Math.max(2, Math.floor(w / 14));
      this.ctx.beginPath();
      for (let index = 0; index < spikes; index += 1) {
        const sx = x - w / 2 + (w / spikes) * index;
        this.ctx.moveTo(sx, y + h / 2);
        this.ctx.lineTo(sx + w / spikes / 2, y - h / 2);
        this.ctx.lineTo(sx + w / spikes, y + h / 2);
      }
      this.ctx.closePath();
      this.ctx.fill();
    } else if (entity.kind === 'checkpoint') {
      this.ctx.strokeStyle = entry.activated ? this.level.accent : color;
      this.ctx.lineWidth = 3;
      this.ctx.beginPath();
      this.ctx.arc(x, y, Math.max(10, w / 2), 0, Math.PI * 2);
      this.ctx.stroke();
      this.ctx.fillStyle = entry.activated ? this.level.accent : 'rgba(255,255,255,0.18)';
      this.ctx.fill();
    } else if (entity.kind === 'goal') {
      this.ctx.shadowColor = color;
      this.ctx.shadowBlur = this.reducedMotion ? 0 : 26;
      this.ctx.strokeStyle = color;
      this.ctx.lineWidth = 3;
      this.ctx.strokeRect(x - w / 2, y - h / 2, w, h);
      this.ctx.fillStyle = 'rgba(212,175,55,0.12)';
      this.ctx.fillRect(x - w / 2, y - h / 2, w, h);
    } else if (entity.kind === 'switch') {
      this.ctx.fillStyle = entry.activated ? this.level.accent : color;
      this.ctx.fillRect(x - w / 2, y - h / 2, w, h);
      this.ctx.fillStyle = 'rgba(0,0,0,0.4)';
      this.ctx.fillRect(x - w / 2 + 5, y - h / 2 + 5, w - 10, h - 10);
    } else if (entity.kind === 'trigger') {
      this.ctx.fillStyle = 'rgba(212,175,55,0.08)';
      this.ctx.strokeStyle = 'rgba(212,175,55,0.3)';
      this.ctx.setLineDash([6, 6]);
      this.ctx.fillRect(x - w / 2, y - h / 2, w, h);
      this.ctx.strokeRect(x - w / 2, y - h / 2, w, h);
    } else if (entity.kind === 'npc') {
      this.ctx.fillStyle = color;
      this.ctx.beginPath();
      this.ctx.arc(x, y, Math.max(12, w / 2), 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.fillStyle = 'rgba(0,0,0,0.45)';
      this.ctx.beginPath();
      this.ctx.arc(x, y - 4, Math.max(4, w / 8), 0, Math.PI * 2);
      this.ctx.fill();
      this.drawLabel(entity.label || entity.name, x, y - h / 2 - 10);
    } else {
      this.ctx.fillStyle = color;
      this.ctx.fillRect(x - w / 2, y - h / 2, w, h);
    }
    this.ctx.restore();
  }

  private drawLabel(value: string, x: number, y: number): void {
    if (!value) return;
    this.ctx.save();
    this.ctx.font = '600 12px Inter, ui-sans-serif, sans-serif';
    this.ctx.textAlign = 'center';
    this.ctx.fillStyle = 'rgba(244,241,232,0.72)';
    this.ctx.fillText(value.slice(0, 40), x, y);
    this.ctx.restore();
  }

  private drawPlayer2D(): void {
    const entity = this.playerEntity()?.entity;
    if (!entity) return;
    const size = entity.size;
    const x = this.player.position.x;
    const y = this.player.position.y;
    if (this.level.runtime === 'racing') {
      this.ctx.save();
      this.ctx.translate(x, y);
      this.ctx.rotate(this.player.yaw);
      this.ctx.fillStyle = entity.color;
      this.ctx.fillRect(-size[0] / 2, -size[1] / 2, size[0], size[1]);
      this.ctx.fillStyle = 'rgba(0,0,0,0.5)';
      this.ctx.fillRect(-size[0] / 6, -size[1] / 2 + 4, size[0] / 3, size[1] - 8);
      this.ctx.fillStyle = 'rgba(255,255,255,0.8)';
      this.ctx.fillRect(size[0] / 2 - 5, -size[1] / 2 + 5, 4, 4);
      this.ctx.restore();
      return;
    }
    this.ctx.save();
    this.ctx.shadowColor = entity.color;
    this.ctx.shadowBlur = this.reducedMotion ? 0 : 16;
    this.ctx.fillStyle = entity.color;
    const radius = Math.min(8, size[0] / 3);
    this.ctx.beginPath();
    this.ctx.roundRect(x - size[0] / 2, y - size[1] / 2, size[0], size[1], radius);
    this.ctx.fill();
    this.ctx.fillStyle = 'rgba(0,0,0,0.45)';
    const eyeOffset = Math.cos(this.player.yaw) * size[0] * 0.18;
    this.ctx.beginPath();
    this.ctx.arc(x + eyeOffset, y - size[1] * 0.18, Math.max(2.5, size[0] * 0.08), 0, Math.PI * 2);
    this.ctx.fill();
    this.ctx.restore();
  }
  private teardownThree(): void {
    this.threePlayer = null;
    this.threeColliders = [];
    if (!this.threeScene) return;
    this.threeScene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const material = mesh.material;
      if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
      else if (material) material.dispose();
    });
    this.threeScene.clear();
    this.threeScene = null;
  }

  private buildThreeScene(): void {
    this.teardownThree();
    if (!this.threeRenderer) {
      this.threeRenderer = new THREE.WebGLRenderer({
        antialias: !this.touchCapable,
        alpha: false,
        powerPreference: 'high-performance',
      });
      this.threeRenderer.setPixelRatio(Math.min(1.6, window.devicePixelRatio || 1));
      this.threeRenderer.setSize(this.root.clientWidth, this.root.clientHeight, false);
      this.canvas.style.display = 'none';
      this.threeRenderer.domElement.className = 'ae-game-canvas';
      this.threeRenderer.domElement.setAttribute('aria-label', '3D game viewport');
      this.root.insertBefore(this.threeRenderer.domElement, this.canvas);
    }
    this.canvas.style.display = 'none';
    this.threeRenderer.domElement.style.display = 'block';
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(this.level.background);
    if (this.level.lighting.fogFar > 0) {
      scene.fog = new THREE.Fog(
        this.level.lighting.fogColor,
        this.level.lighting.fogNear,
        this.level.lighting.fogFar,
      );
    }
    const camera = new THREE.PerspectiveCamera(
      this.level.camera.fov,
      Math.max(1, this.root.clientWidth) / Math.max(1, this.root.clientHeight),
      0.1,
      500,
    );
    this.threeRenderer.shadowMap.enabled = this.level.lighting.shadows && !this.touchCapable;
    const ambient = new THREE.AmbientLight(this.level.lighting.ambient, 0.9);
    scene.add(ambient);
    const sun = new THREE.DirectionalLight(this.level.lighting.sun, 1.6);
    sun.position.set(6, 12, 8);
    sun.castShadow = this.threeRenderer.shadowMap.enabled;
    sun.shadow.mapSize.set(1_024, 1_024);
    scene.add(sun);
    const rim = new THREE.DirectionalLight('#8d99a8', 0.5);
    rim.position.set(-8, 6, -6);
    scene.add(rim);
    scene.add(new THREE.GridHelper(60, 30, '#2a2e35', '#17191d'));
    this.threeScene = scene;
    this.threeCamera = camera;
    for (const entry of this.entities) {
      if (!entry.active) continue;
      if (entry.entity.kind === 'player') {
        const geometry = new THREE.CapsuleGeometry(0.42, 1.1, 6, 12);
        const material = new THREE.MeshStandardMaterial({
          color: entry.entity.color,
          metalness: 0.35,
          roughness: 0.32,
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = true;
        mesh.position.copy(this.player.position);
        scene.add(mesh);
        this.threePlayer = mesh;
      } else {
        this.addThreeEntity(entry);
      }
    }
    if (this.level.threeScene) this.addThreeSceneSnapshot();
    this.threeRenderer.render(scene, camera);
  }

  private addThreeEntity(entry: RuntimeEntity): void {
    if (!this.threeScene) return;
    const entity = entry.entity;
    if (!entity.visible) return;
    const size = entity.size;
    let geometry: THREE.BufferGeometry;
    if (entity.kind === 'collectible' || entity.kind === 'checkpoint') {
      geometry = new THREE.SphereGeometry(Math.max(0.25, size[0] / 2), 18, 14);
    } else if (entity.kind === 'goal') {
      geometry = new THREE.TorusGeometry(Math.max(0.5, size[0] / 2), 0.12, 10, 28);
    } else if (entity.kind === 'npc') {
      geometry = new THREE.CapsuleGeometry(0.38, 0.8, 5, 10);
    } else {
      geometry = new THREE.BoxGeometry(size[0], size[1], size[2]);
    }
    const material = new THREE.MeshStandardMaterial({
      color: entity.color,
      metalness: entity.kind === 'collectible' || entity.kind === 'goal' ? 0.7 : 0.12,
      roughness: entity.kind === 'collectible' || entity.kind === 'goal' ? 0.25 : 0.68,
      emissive:
        entity.kind === 'collectible' || entity.kind === 'goal'
          ? new THREE.Color(entity.color)
          : new THREE.Color('#000000'),
      emissiveIntensity: entity.kind === 'collectible' || entity.kind === 'goal' ? 0.4 : 0,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(entity.position[0], entity.position[1], entity.position[2]);
    mesh.rotation.set(entity.rotation[0], entity.rotation[1], entity.rotation[2]);
    mesh.castShadow = entity.kind !== 'trigger';
    mesh.receiveShadow = entity.kind === 'platform' || entity.kind === 'wall';
    this.threeScene.add(mesh);
    entry.mesh = mesh;
    if (entity.assetId) {
      const asset = this.assets.get(entity.assetId);
      if (asset && entity.modelFormat) {
        void this.loadModel(asset.dataUrl, entity.modelFormat, mesh);
      }
    }
  }

  private async loadModel(
    dataUrl: string,
    format: 'glb' | 'gltf' | 'obj',
    placeholder: THREE.Mesh,
  ): Promise<void> {
    try {
      if (format === 'obj') {
        const object = await this.objLoader.loadAsync(dataUrl);
        object.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (mesh.isMesh) {
            mesh.castShadow = true;
            mesh.receiveShadow = true;
          }
        });
        placeholder.add(object);
      } else {
        const gltf = await this.loader.loadAsync(dataUrl);
        gltf.scene.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (mesh.isMesh) {
            mesh.castShadow = true;
            mesh.receiveShadow = true;
          }
        });
        placeholder.add(gltf.scene);
      }
      placeholder.material = new THREE.MeshBasicMaterial({ visible: false });
    } catch {
      // A failed model keeps the visible primitive placeholder.
    }
  }

  private addThreeSceneSnapshot(): void {
    if (!this.threeScene || !this.level.threeScene) return;
    const sceneDocument = this.level.threeScene.scene;
    const materials = new Map(sceneDocument.materials.map((material) => [material.id, material]));
    for (const object of sceneDocument.objects) {
      if (object.type === 'group') continue;
      let geometry: THREE.BufferGeometry | null = null;
      if (object.geometry) {
        if (object.geometry.type === 'box') {
          geometry = new THREE.BoxGeometry(
            object.geometry.width,
            object.geometry.height,
            object.geometry.depth,
          );
        } else if (object.geometry.type === 'sphere') {
          geometry = new THREE.SphereGeometry(
            object.geometry.radius,
            Math.min(32, object.geometry.widthSegments),
            Math.min(24, object.geometry.heightSegments),
          );
        } else if (object.geometry.type === 'cylinder') {
          geometry = new THREE.CylinderGeometry(
            object.geometry.radiusTop,
            object.geometry.radiusBottom,
            object.geometry.height,
            Math.min(32, object.geometry.radialSegments),
          );
        } else if (object.geometry.type === 'cone') {
          geometry = new THREE.ConeGeometry(
            object.geometry.radius,
            object.geometry.height,
            Math.min(32, object.geometry.radialSegments),
          );
        } else if (object.geometry.type === 'plane') {
          geometry = new THREE.PlaneGeometry(
            object.geometry.width,
            object.geometry.height,
            object.geometry.widthSegments,
            object.geometry.heightSegments,
          );
        } else if (object.geometry.type === 'torus') {
          geometry = new THREE.TorusGeometry(
            object.geometry.radius,
            object.geometry.tube,
            Math.min(24, object.geometry.radialSegments),
            Math.min(64, object.geometry.tubularSegments),
          );
        } else if (object.geometry.type === 'icosahedron') {
          geometry = new THREE.IcosahedronGeometry(object.geometry.radius, object.geometry.detail);
        }
      }
      if (!geometry) geometry = new THREE.BoxGeometry(0.5, 0.5, 0.5);
      const source = object.materialId ? materials.get(object.materialId) : null;
      const material = new THREE.MeshStandardMaterial({
        color: source?.baseColor ?? '#8d99a8',
        metalness: source?.metalness ?? 0.1,
        roughness: source?.roughness ?? 0.7,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(object.position[0], object.position[1], object.position[2]);
      mesh.rotation.set(object.rotation[0], object.rotation[1], object.rotation[2]);
      mesh.scale.set(object.scale[0], object.scale[1], object.scale[2]);
      mesh.castShadow = object.castShadow;
      mesh.receiveShadow = object.receiveShadow;
      this.threeScene.add(mesh);
      if (object.collision.type !== 'none') {
        const size: Vec3 = object.collision.size
          ? [
              Math.max(0.05, object.collision.size[0] * object.scale[0]),
              Math.max(0.05, object.collision.size[1] * object.scale[1]),
              Math.max(0.05, object.collision.size[2] * object.scale[2]),
            ]
          : [
              Math.max(0.05, object.scale[0]),
              Math.max(0.05, object.scale[1]),
              Math.max(0.05, object.scale[2]),
            ];
        this.threeColliders.push(this.virtualCollider(`scene-${object.id}`, object.position, size));
      }
    }
  }

  private virtualCollider(id: string, position: Vec3, size: Vec3): RuntimeEntity {
    return {
      entity: {
        id,
        name: id,
        kind: 'scenery',
        position: [...position] as Vec3,
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        size,
        color: '#000000',
        collision: 'box',
        physics: 'static',
        assetId: null,
        modelFormat: null,
        visible: false,
        label: '',
        tags: [],
        behavior: {
          type: 'none',
          speed: 0,
          axis: 'x',
          distance: 0,
          phase: 0,
          targetId: null,
          message: '',
          dialogue: [],
          choices: [],
          points: 0,
          damage: 0,
          flag: null,
          requireFlag: null,
          nextLevelId: null,
          item: null,
        },
      },
      basePosition: [...position] as Vec3,
      collected: false,
      activated: false,
      triggered: false,
      active: true,
      mesh: null,
    };
  }

  private renderThree(): void {
    if (!this.threeRenderer || !this.threeScene || !this.threeCamera) return;
    for (const entry of this.entities) {
      if (entry.mesh) {
        entry.mesh.position.set(
          entry.entity.position[0],
          entry.entity.position[1],
          entry.entity.position[2],
        );
        if (entry.entity.kind === 'collectible' && !this.reducedMotion) {
          entry.mesh.rotation.y += 0.01;
          entry.mesh.position.y += Math.sin(this.elapsed * 2 + entry.entity.position[2]) * 0.08;
        }
      }
    }
    const target = this.player.position.clone().add(new THREE.Vector3(0, 1, 0));
    const firstPerson = this.level.camera.mode === 'first_person';
    if (firstPerson) {
      this.threeCamera.position.copy(this.player.position).add(new THREE.Vector3(0, 1.55, 0));
      const direction = new THREE.Vector3(
        -Math.sin(this.cameraYaw) * Math.cos(this.cameraPitch),
        -Math.sin(this.cameraPitch),
        -Math.cos(this.cameraYaw) * Math.cos(this.cameraPitch),
      );
      this.threeCamera.lookAt(this.threeCamera.position.clone().add(direction));
    } else {
      const distance = this.cameraDistance;
      const height = this.cameraHeight;
      this.threeCamera.position.set(
        target.x + Math.sin(this.cameraYaw) * distance,
        target.y + height + Math.sin(this.cameraPitch) * distance * 0.4,
        target.z + Math.cos(this.cameraYaw) * distance,
      );
      this.threeCamera.lookAt(target);
    }
    this.threeRenderer.render(this.threeScene, this.threeCamera);
  }
  private updateNpcInteraction(): void {
    if (!this.input.interactPressed || this.dialogueOpen) return;
    const playerSize = this.playerEntity()?.entity.size ?? [1, 1, 1];
    const npc = this.entities.find((entry) => {
      if (entry.entity.kind !== 'npc' || !entry.active) return false;
      const target = vec3(entry.entity.position);
      return this.level.runtime === 'exploration'
        ? distance3D(this.player.position, target) < 3
        : distance2D(this.player.position, target) <
            Math.max(50, entry.entity.size[0] / 2 + playerSize[0] / 2 + 34);
    });
    if (npc) this.openDialogue(npc);
  }

  private openDialogue(entry: RuntimeEntity): void {
    this.dialogueOpen = true;
    this.dialogueEntity = entry;
    this.dialoguePanel.replaceChildren();
    const lines =
      entry.entity.behavior.dialogue.length > 0
        ? entry.entity.behavior.dialogue
        : [{ speaker: entry.entity.name, text: entry.entity.behavior.message || 'Hello.' }];
    for (const line of lines) {
      const paragraph = document.createElement('p');
      paragraph.className = 'ae-game-dialogue__line';
      const speaker = document.createElement('span');
      speaker.className = 'ae-game-dialogue__speaker';
      speaker.textContent = line.speaker;
      paragraph.append(speaker, document.createTextNode(line.text));
      this.dialoguePanel.appendChild(paragraph);
    }
    const choices = document.createElement('div');
    choices.className = 'ae-game-dialogue__choices';
    if (entry.entity.behavior.choices.length > 0) {
      for (const choice of entry.entity.behavior.choices) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ae-game-button';
        button.textContent = choice.label;
        button.addEventListener('click', () => {
          this.audio.beep('click');
          if (choice.setFlag) this.flags.add(choice.setFlag);
          const response = document.createElement('p');
          response.className = 'ae-game-dialogue__line';
          response.textContent = choice.response;
          this.dialoguePanel.insertBefore(response, choices);
          choices.replaceChildren();
          const close = document.createElement('button');
          close.type = 'button';
          close.className = 'ae-game-button ae-game-button--primary';
          close.textContent = 'Continue';
          close.addEventListener('click', () => this.closeDialogue());
          choices.appendChild(close);
        });
        choices.appendChild(button);
      }
    } else {
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'ae-game-button ae-game-button--primary';
      close.textContent = 'Continue';
      close.addEventListener('click', () => this.closeDialogue());
      choices.appendChild(close);
    }
    this.dialoguePanel.appendChild(choices);
    this.dialoguePanel.hidden = false;
    this.syncTouchVisibility();
  }

  private closeDialogue(): void {
    this.dialogueOpen = false;
    this.dialogueEntity = null;
    this.dialoguePanel.hidden = true;
    this.input.interactPressed = false;
    this.syncTouchVisibility();
  }

  private setQuizPanel(): void {
    this.quizPanel.hidden = true;
  }

  private renderQuiz(): void {
    if (this.level.runtime !== 'quiz') {
      this.quizPanel.hidden = true;
      return;
    }
    if (this.quizIndex >= this.level.questions.length) {
      this.quizPanel.hidden = true;
      this.completeLevel();
      return;
    }
    const question = this.level.questions[this.quizIndex]!;
    this.quizPanel.replaceChildren();
    const card = document.createElement('div');
    card.className = 'ae-game-quiz__card';
    const counter = document.createElement('h2');
    counter.textContent = `Question ${this.quizIndex + 1} / ${this.level.questions.length}`;
    const prompt = document.createElement('p');
    prompt.textContent = question.prompt;
    const options = document.createElement('div');
    options.className = 'ae-game-quiz__options';
    for (const [index, option] of question.options.entries()) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ae-game-button';
      button.textContent = option;
      button.dataset.answer = String(index);
      button.addEventListener('click', () => this.answerQuiz(index, options, card));
      options.appendChild(button);
    }
    card.append(counter, prompt, options);
    this.quizPanel.appendChild(card);
    this.quizPanel.hidden = false;
  }

  private answerQuiz(index: number, options: HTMLElement, card: HTMLElement): void {
    const question = this.level.questions[this.quizIndex];
    if (!question) return;
    const correct = index === question.correctIndex;
    if (correct) {
      this.quizCorrect += 1;
      this.score += 1;
      this.audio.beep('collect');
    } else {
      this.audio.beep('hit');
    }
    for (const button of options.querySelectorAll('button')) {
      button.disabled = true;
      if (button.dataset.answer === String(question.correctIndex)) {
        button.classList.add('ae-game-button--primary');
      }
    }
    const feedback = document.createElement('div');
    feedback.className = 'ae-game-quiz__feedback';
    feedback.textContent = `${correct ? 'Correct. ' : 'Not quite. '}${question.explanation}`;
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'ae-game-button ae-game-button--primary';
    next.textContent =
      this.quizIndex + 1 >= this.level.questions.length ? 'Finish' : 'Next question';
    next.addEventListener('click', () => {
      this.quizIndex += 1;
      if (this.quizIndex >= this.level.questions.length) this.completeLevel();
      else this.renderQuiz();
    });
    card.append(feedback, next);
    this.updateHud();
  }

  private transitionLevel(levelId: string): void {
    const index = this.project.levels.findIndex((entry) => entry.id === levelId);
    if (index < 0) {
      this.completeLevel();
      return;
    }
    this.loadLevel(index);
    this.hideOverlay();
    this.status = 'playing';
    if (this.level.runtime === 'quiz') this.renderQuiz();
    this.syncTouchVisibility();
  }

  private updateTelemetry(time: number): void {
    if (time - this.lastTelemetry < 120) return;
    this.lastTelemetry = time;
    const snapshot = this.snapshot();
    const body = document.body.dataset;
    body.aeStatus = snapshot.status;
    body.aeScore = String(snapshot.score);
    body.aeHealth = String(snapshot.health);
    body.aeLevel = snapshot.levelId;
    body.aePlayerX = snapshot.player.x.toFixed(2);
    body.aePlayerY = snapshot.player.y.toFixed(2);
    body.aePlayerZ = snapshot.player.z.toFixed(2);
    body.aeFps = String(snapshot.fps);
    body.aeCheckpoints = String(snapshot.checkpoints);
    body.aeCollectibles = String(snapshot.collectibles);
    body.aeQuizIndex = String(snapshot.quizIndex);
    body.aeAudio = snapshot.audio;
    body.aeFlags = snapshot.flags.join(',');
    this.root.dataset.aeStatus = snapshot.status;
    this.root.dataset.aeScore = String(snapshot.score);
    this.root.dataset.aeLevel = snapshot.levelId;
    if (window.parent !== window) {
      window.parent.postMessage(
        { source: 'ae-game-studio', type: 'telemetry', payload: snapshot },
        '*',
      );
    }
  }

  snapshot(): DebugSnapshot {
    const collectibles = this.entities.filter(
      (entry) => entry.entity.kind === 'collectible' && entry.collected,
    ).length;
    return {
      status: this.status,
      levelId: this.level.id,
      score: this.score,
      health: this.health,
      timer: Math.round(this.timer),
      fps: this.fps,
      audio: this.audio.status,
      player: {
        x: this.player.position.x,
        y: this.player.position.y,
        z: this.player.position.z,
      },
      collectibles,
      checkpoints: this.checkpointCount,
      quizIndex: this.quizIndex,
      flags: [...this.flags],
      entities: this.entities.length,
    };
  }
}
