import type {
  GameBehavior,
  GameEntity,
  GameLevel,
  GameProjectDocument,
  GameUiSettings,
} from './types';

export interface GameTemplate {
  id: string;
  name: string;
  genre: GameProjectDocument['genre'];
  dimension: GameProjectDocument['dimension'];
  description: string;
  brief: string;
  accent: string;
  build: () => GameProjectDocument;
}

export interface GameTemplateSummary {
  id: string;
  name: string;
  genre: GameProjectDocument['genre'];
  dimension: GameProjectDocument['dimension'];
  description: string;
  brief: string;
  accent: string;
}

function behavior(overrides: Partial<GameBehavior> = {}): GameBehavior {
  return {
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
    ...overrides,
  };
}

function entity(input: Partial<GameEntity> & Pick<GameEntity, 'id' | 'name' | 'kind'>): GameEntity {
  return {
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    size: [1, 1, 1],
    color: '#d4af37',
    collision: 'box',
    physics: 'static',
    assetId: null,
    modelFormat: null,
    visible: true,
    label: '',
    tags: [],
    behavior: behavior(),
    ...input,
  };
}

const UI: GameUiSettings = {
  accent: '#d4af37',
  panel: '#0c0d10',
  text: '#f4f1e8',
  radius: 12,
  title: 'A E Game',
  subtitle: 'A playable browser game.',
  startLabel: 'Start game',
  pauseTitle: 'Paused',
  restartLabel: 'Restart',
  completeTitle: 'Complete',
  gameOverTitle: 'Game over',
  controlsHint: 'Use the arrow keys or WASD. Press Space to jump.',
  showScore: true,
  showHealth: true,
  showTimer: true,
  showObjective: true,
  showInventory: true,
  showFps: false,
};

function project(input: {
  title: string;
  description: string;
  genre: GameProjectDocument['genre'];
  dimension: GameProjectDocument['dimension'];
  templateId: string;
  levels: GameLevel[];
  startLevelId: string;
  ui?: Partial<GameUiSettings>;
  speed?: number;
  jumpVelocity?: number;
  gravity?: number;
}): GameProjectDocument {
  return {
    schemaVersion: 1,
    title: input.title,
    description: input.description,
    genre: input.genre,
    dimension: input.dimension,
    templateId: input.templateId,
    player: {
      entityId: 'player',
      speed: input.speed ?? 280,
      runMultiplier: 1.6,
      jumpVelocity: input.jumpVelocity ?? 620,
      gravity: input.gravity ?? 1_800,
      health: 3,
      respawnDelay: 0.6,
    },
    controls: {
      keyboard: {
        forward: 'w',
        back: 's',
        left: 'a',
        right: 'd',
        jump: ' ',
        run: 'shift',
        interact: 'e',
        pause: 'escape',
        restart: 'r',
      },
      touch: { show: true, layout: 'dpad', buttonSize: 56, opacity: 0.78, deadZone: 0.18 },
      accessibility: {
        reducedMotion: false,
        highContrast: false,
        largeControls: false,
        screenShake: true,
      },
    },
    ui: { ...UI, title: input.title, ...input.ui },
    audio: {
      master: 0.8,
      music: 0.55,
      sfx: 0.8,
      muted: false,
      musicAttachmentId: null,
      cues: {
        jump: null,
        collect: null,
        hit: null,
        checkpoint: null,
        goal: null,
        click: null,
        complete: null,
      },
    },
    levels: input.levels,
    startLevelId: input.startLevelId,
  };
}

function level(input: Partial<GameLevel> & Pick<GameLevel, 'id' | 'name' | 'runtime'>): GameLevel {
  return {
    background: '#08090b',
    groundColor: '#17191d',
    accent: '#d4af37',
    world: { width: 1_600, height: 700, depth: 80 },
    spawn: [140, 620, 0],
    spawnYaw: 0,
    gravity: 1_800,
    entities: [],
    objective: { type: 'reach', target: 1, label: 'Reach the exit.' },
    timeLimitSeconds: 0,
    nextLevelId: null,
    camera: { mode: 'follow', distance: 8, height: 4, fov: 55, sensitivity: 1 },
    lighting: {
      ambient: '#ffffff',
      sun: '#ffffff',
      fogColor: '#08090b',
      fogNear: 0,
      fogFar: 0,
      shadows: true,
    },
    threeScene: null,
    questions: [],
    musicAttachmentId: null,
    ambientAttachmentId: null,
    ...input,
  };
}

function platformerTemplate(): GameProjectDocument {
  return project({
    title: 'Skyline Ascent',
    description: 'A compact 2D platformer about collecting shards and reaching the exit.',
    genre: 'platformer',
    dimension: '2d',
    templateId: 'platformer',
    startLevelId: 'level-1',
    levels: [
      level({
        id: 'level-1',
        name: 'Rooftops',
        runtime: 'platformer',
        spawn: [140, 620, 0],
        objective: { type: 'collect', target: 3, label: 'Collect 3 shards, then reach the exit.' },
        entities: [
          entity({
            id: 'ground',
            name: 'Ground',
            kind: 'platform',
            position: [800, 680, 0],
            size: [1_600, 40, 10],
            color: '#1d2025',
          }),
          entity({
            id: 'player',
            name: 'Runner',
            kind: 'player',
            position: [140, 620, 0],
            size: [28, 48, 10],
            color: '#f0cf73',
            physics: 'dynamic',
          }),
          entity({
            id: 'ledge-a',
            name: 'Ledge A',
            kind: 'platform',
            position: [340, 520, 0],
            size: [180, 18, 10],
            color: '#24272d',
          }),
          entity({
            id: 'ledge-b',
            name: 'Ledge B',
            kind: 'platform',
            position: [560, 430, 0],
            size: [150, 18, 10],
            color: '#24272d',
          }),
          entity({
            id: 'ledge-c',
            name: 'Ledge C',
            kind: 'platform',
            position: [780, 340, 0],
            size: [150, 18, 10],
            color: '#24272d',
          }),
          entity({
            id: 'shard-1',
            name: 'Shard 1',
            kind: 'collectible',
            position: [260, 618, 0],
            size: [22, 22, 10],
            color: '#f0cf73',
            collision: 'sphere',
            behavior: behavior({ type: 'collectible', points: 1, item: 'shard' }),
          }),
          entity({
            id: 'shard-2',
            name: 'Shard 2',
            kind: 'collectible',
            position: [430, 618, 0],
            size: [22, 22, 10],
            color: '#f0cf73',
            collision: 'sphere',
            behavior: behavior({ type: 'collectible', points: 1, item: 'shard' }),
          }),
          entity({
            id: 'shard-3',
            name: 'Shard 3',
            kind: 'collectible',
            position: [600, 618, 0],
            size: [22, 22, 10],
            color: '#f0cf73',
            collision: 'sphere',
            behavior: behavior({ type: 'collectible', points: 1, item: 'shard' }),
          }),
          entity({
            id: 'shard-4',
            name: 'High shard',
            kind: 'collectible',
            position: [340, 485, 0],
            size: [20, 20, 10],
            color: '#b9c0ca',
            collision: 'sphere',
            behavior: behavior({ type: 'collectible', points: 1, item: 'shard' }),
          }),
          entity({
            id: 'checkpoint',
            name: 'Checkpoint',
            kind: 'checkpoint',
            position: [430, 618, 0],
            size: [28, 50, 10],
            color: '#8d99a8',
            collision: 'box',
            behavior: behavior({ type: 'checkpoint', message: 'Checkpoint reached.' }),
          }),
          entity({
            id: 'spikes',
            name: 'Spikes',
            kind: 'hazard',
            position: [980, 645, 0],
            size: [90, 30, 10],
            color: '#8c3a3a',
            collision: 'box',
            behavior: behavior({ type: 'hazard', damage: 1 }),
          }),
          entity({
            id: 'goal',
            name: 'Exit',
            kind: 'goal',
            position: [800, 620, 0],
            size: [48, 80, 10],
            color: '#d4af37',
            collision: 'box',
            behavior: behavior({ type: 'goal', message: 'Level complete.' }),
          }),
        ],
      }),
    ],
    ui: {
      subtitle: 'Collect three shards and reach the exit.',
      controlsHint: 'Move with A D or the arrow keys. Jump with Space.',
    },
  });
}

function puzzleTemplate(): GameProjectDocument {
  return project({
    title: 'Circuit Room',
    description: 'A top-down switch puzzle. Activate both relays to open the blast door.',
    genre: 'puzzle',
    dimension: '2d',
    templateId: 'puzzle',
    startLevelId: 'level-1',
    speed: 260,
    gravity: 0,
    levels: [
      level({
        id: 'level-1',
        name: 'Relay chamber',
        runtime: 'topdown',
        world: { width: 1_200, height: 700, depth: 40 },
        spawn: [100, 350, 0],
        gravity: 0,
        objective: {
          type: 'flags',
          target: 2,
          label: 'Activate both relays, then reach the core.',
        },
        entities: [
          entity({
            id: 'floor',
            name: 'Floor',
            kind: 'platform',
            position: [600, 350, 0],
            size: [1_200, 700, 10],
            color: '#121419',
          }),
          entity({
            id: 'player',
            name: 'Technician',
            kind: 'player',
            position: [100, 350, 0],
            size: [30, 30, 10],
            color: '#f0cf73',
            physics: 'dynamic',
          }),
          entity({
            id: 'switch-a',
            name: 'Relay A',
            kind: 'switch',
            position: [320, 350, 0],
            size: [52, 52, 10],
            color: '#7f8b9a',
            behavior: behavior({ type: 'switch', targetId: 'door', flag: 'relay_a' }),
          }),
          entity({
            id: 'switch-b',
            name: 'Relay B',
            kind: 'switch',
            position: [520, 350, 0],
            size: [52, 52, 10],
            color: '#7f8b9a',
            behavior: behavior({ type: 'switch', targetId: 'door', flag: 'relay_b' }),
          }),
          entity({
            id: 'door',
            name: 'Blast door',
            kind: 'door',
            position: [720, 350, 0],
            size: [26, 220, 10],
            color: '#4a505a',
            behavior: behavior({ type: 'door' }),
          }),
          entity({
            id: 'goal',
            name: 'Core',
            kind: 'goal',
            position: [1_020, 350, 0],
            size: [54, 80, 10],
            color: '#d4af37',
            behavior: behavior({ type: 'goal' }),
          }),
        ],
      }),
    ],
    ui: {
      subtitle: 'Activate both relays to unlock the core.',
      controlsHint: 'Move with WASD or the arrow keys.',
    },
  });
}

function explorationTemplate(): GameProjectDocument {
  return project({
    title: 'Silver Expanse',
    description: 'A third-person 3D exploration space with collectible beacons and an exit gate.',
    genre: 'exploration',
    dimension: '3d',
    templateId: 'exploration',
    startLevelId: 'level-1',
    speed: 6,
    jumpVelocity: 8,
    gravity: 24,
    levels: [
      level({
        id: 'level-1',
        name: 'The expanse',
        runtime: 'exploration',
        world: { width: 50, height: 30, depth: 50 },
        spawn: [0, 1, 4],
        spawnYaw: 0,
        gravity: 24,
        objective: {
          type: 'collect',
          target: 3,
          label: 'Collect three beacons, then enter the gate.',
        },
        camera: { mode: 'follow', distance: 8, height: 4, fov: 55, sensitivity: 1 },
        lighting: {
          ambient: '#8c96a6',
          sun: '#f4e6c0',
          fogColor: '#08090b',
          fogNear: 18,
          fogFar: 70,
          shadows: true,
        },
        entities: [
          entity({
            id: 'ground',
            name: 'Ground',
            kind: 'platform',
            position: [0, -0.5, -4],
            size: [50, 1, 50],
            color: '#1b1d22',
          }),
          entity({
            id: 'player',
            name: 'Explorer',
            kind: 'player',
            position: [0, 1, 4],
            size: [1, 2, 1],
            color: '#f0cf73',
            physics: 'dynamic',
          }),
          entity({
            id: 'pillar-a',
            name: 'Pillar A',
            kind: 'scenery',
            position: [-5, 2, -3],
            size: [2, 4, 2],
            color: '#2b2f36',
          }),
          entity({
            id: 'pillar-b',
            name: 'Pillar B',
            kind: 'scenery',
            position: [5, 2, -7],
            size: [2, 4, 2],
            color: '#2b2f36',
          }),
          entity({
            id: 'beacon-1',
            name: 'Beacon 1',
            kind: 'collectible',
            position: [0, 1, 0],
            size: [0.8, 0.8, 0.8],
            color: '#f0cf73',
            collision: 'sphere',
            behavior: behavior({ type: 'collectible', points: 1, item: 'beacon' }),
          }),
          entity({
            id: 'beacon-2',
            name: 'Beacon 2',
            kind: 'collectible',
            position: [0, 1, -3],
            size: [0.8, 0.8, 0.8],
            color: '#f0cf73',
            collision: 'sphere',
            behavior: behavior({ type: 'collectible', points: 1, item: 'beacon' }),
          }),
          entity({
            id: 'beacon-3',
            name: 'Beacon 3',
            kind: 'collectible',
            position: [0, 1, -6],
            size: [0.8, 0.8, 0.8],
            color: '#f0cf73',
            collision: 'sphere',
            behavior: behavior({ type: 'collectible', points: 1, item: 'beacon' }),
          }),
          entity({
            id: 'goal',
            name: 'Gate',
            kind: 'goal',
            position: [0, 1.5, -10],
            size: [2.4, 3, 2.4],
            color: '#d4af37',
            behavior: behavior({ type: 'goal' }),
          }),
        ],
      }),
    ],
    ui: {
      subtitle: 'Collect three beacons and enter the gate.',
      controlsHint: 'Move with WASD. Drag to look. Space to jump.',
    },
  });
}

function racingTemplate(): GameProjectDocument {
  return project({
    title: 'Night Circuit',
    description: 'A top-down racing prototype with acceleration, steering and ordered checkpoints.',
    genre: 'racing',
    dimension: '2d',
    templateId: 'racing',
    startLevelId: 'level-1',
    speed: 320,
    gravity: 0,
    levels: [
      level({
        id: 'level-1',
        name: 'Night circuit',
        runtime: 'racing',
        world: { width: 2_000, height: 1_200, depth: 40 },
        spawn: [200, 600, 0],
        gravity: 0,
        objective: {
          type: 'checkpoints',
          target: 4,
          label: 'Pass all four checkpoints, then cross the finish line.',
        },
        timeLimitSeconds: 120,
        entities: [
          entity({
            id: 'player',
            name: 'Car',
            kind: 'player',
            position: [200, 600, 0],
            size: [54, 28, 10],
            color: '#f0cf73',
            physics: 'dynamic',
            behavior: behavior({ type: 'vehicle' }),
          }),
          entity({
            id: 'wall-top',
            name: 'North barrier',
            kind: 'wall',
            position: [1_000, 120, 0],
            size: [2_000, 40, 10],
            color: '#22252b',
          }),
          entity({
            id: 'wall-bottom',
            name: 'South barrier',
            kind: 'wall',
            position: [1_000, 1_080, 0],
            size: [2_000, 40, 10],
            color: '#22252b',
          }),
          entity({
            id: 'wall-left',
            name: 'West barrier',
            kind: 'wall',
            position: [20, 600, 0],
            size: [40, 1_000, 10],
            color: '#22252b',
          }),
          entity({
            id: 'wall-right',
            name: 'East barrier',
            kind: 'wall',
            position: [1_980, 600, 0],
            size: [40, 1_000, 10],
            color: '#22252b',
          }),
          entity({
            id: 'cone-a',
            name: 'Cone A',
            kind: 'hazard',
            position: [900, 500, 0],
            size: [34, 34, 10],
            color: '#8c5a3a',
            behavior: behavior({ type: 'hazard', damage: 1 }),
          }),
          entity({
            id: 'cone-b',
            name: 'Cone B',
            kind: 'hazard',
            position: [1_200, 720, 0],
            size: [34, 34, 10],
            color: '#8c5a3a',
            behavior: behavior({ type: 'hazard', damage: 1 }),
          }),
          entity({
            id: 'cp-1',
            name: 'Checkpoint 1',
            kind: 'checkpoint',
            position: [620, 600, 0],
            size: [90, 90, 10],
            color: '#7f8b9a',
            collision: 'sphere',
            behavior: behavior({ type: 'checkpoint', points: 1 }),
          }),
          entity({
            id: 'cp-2',
            name: 'Checkpoint 2',
            kind: 'checkpoint',
            position: [1_200, 380, 0],
            size: [90, 90, 10],
            color: '#7f8b9a',
            collision: 'sphere',
            behavior: behavior({ type: 'checkpoint', points: 1 }),
          }),
          entity({
            id: 'cp-3',
            name: 'Checkpoint 3',
            kind: 'checkpoint',
            position: [1_500, 800, 0],
            size: [90, 90, 10],
            color: '#7f8b9a',
            collision: 'sphere',
            behavior: behavior({ type: 'checkpoint', points: 1 }),
          }),
          entity({
            id: 'cp-4',
            name: 'Checkpoint 4',
            kind: 'checkpoint',
            position: [900, 820, 0],
            size: [90, 90, 10],
            color: '#7f8b9a',
            collision: 'sphere',
            behavior: behavior({ type: 'checkpoint', points: 1 }),
          }),
          entity({
            id: 'finish',
            name: 'Finish line',
            kind: 'goal',
            position: [1_800, 600, 0],
            size: [60, 180, 10],
            color: '#d4af37',
            behavior: behavior({ type: 'goal' }),
          }),
        ],
      }),
    ],
    ui: {
      subtitle: 'Pass four checkpoints, then cross the finish line.',
      controlsHint: 'Accelerate with W or Up. Steer with A D or Left Right.',
    },
  });
}

function adventureTemplate(): GameProjectDocument {
  return project({
    title: 'The Lantern',
    description:
      'A short interactive adventure. Talk to the guide, make a choice, reach the passage.',
    genre: 'adventure',
    dimension: '2d',
    templateId: 'adventure',
    startLevelId: 'level-1',
    speed: 250,
    gravity: 0,
    levels: [
      level({
        id: 'level-1',
        name: 'The threshold',
        runtime: 'topdown',
        world: { width: 1_200, height: 700, depth: 40 },
        spawn: [100, 350, 0],
        gravity: 0,
        objective: { type: 'reach', target: 1, label: 'Reach the passage with the lantern.' },
        entities: [
          entity({
            id: 'floor',
            name: 'Floor',
            kind: 'platform',
            position: [600, 350, 0],
            size: [1_200, 700, 10],
            color: '#101216',
          }),
          entity({
            id: 'player',
            name: 'Traveler',
            kind: 'player',
            position: [100, 350, 0],
            size: [30, 30, 10],
            color: '#f0cf73',
            physics: 'dynamic',
          }),
          entity({
            id: 'guide',
            name: 'Guide',
            kind: 'npc',
            position: [250, 350, 0],
            size: [34, 34, 10],
            color: '#8d99a8',
            behavior: behavior({
              type: 'dialogue',
              dialogue: [{ speaker: 'Guide', text: 'The passage is dark. Take the lantern.' }],
              choices: [
                {
                  label: 'Take the lantern',
                  response: 'The guide hands you a warm brass lantern.',
                  setFlag: 'lantern',
                },
                {
                  label: 'Leave it',
                  response: 'The guide steps aside. The passage stays dark.',
                  setFlag: null,
                },
              ],
            }),
          }),
          entity({
            id: 'goal',
            name: 'Passage',
            kind: 'goal',
            position: [760, 350, 0],
            size: [54, 110, 10],
            color: '#d4af37',
            behavior: behavior({
              type: 'goal',
              requireFlag: 'lantern',
              message: 'The lantern lights the way.',
            }),
          }),
        ],
      }),
    ],
    ui: {
      subtitle: 'Talk to the guide. Reach the passage.',
      controlsHint: 'Move with WASD. Press E to interact.',
    },
  });
}

function obstacleTemplate(): GameProjectDocument {
  return project({
    title: 'Vault Run',
    description: 'An obstacle course with a moving lift, gaps and spikes.',
    genre: 'obstacle',
    dimension: '2d',
    templateId: 'obstacle',
    startLevelId: 'level-1',
    speed: 300,
    levels: [
      level({
        id: 'level-1',
        name: 'Vault run',
        runtime: 'platformer',
        spawn: [120, 620, 0],
        objective: { type: 'reach', target: 1, label: 'Reach the vault exit.' },
        entities: [
          entity({
            id: 'start',
            name: 'Start platform',
            kind: 'platform',
            position: [160, 680, 0],
            size: [320, 40, 10],
            color: '#1d2025',
          }),
          entity({
            id: 'player',
            name: 'Runner',
            kind: 'player',
            position: [120, 620, 0],
            size: [28, 48, 10],
            color: '#f0cf73',
            physics: 'dynamic',
          }),
          entity({
            id: 'moving-platform',
            name: 'Lift',
            kind: 'moving_platform',
            position: [520, 560, 0],
            size: [140, 18, 10],
            color: '#2b3037',
            physics: 'kinematic',
            behavior: behavior({ type: 'move_platform', axis: 'y', distance: 120, speed: 1.2 }),
          }),
          entity({
            id: 'mid',
            name: 'Mid platform',
            kind: 'platform',
            position: [800, 520, 0],
            size: [220, 18, 10],
            color: '#24272d',
          }),
          entity({
            id: 'spikes',
            name: 'Spike pit',
            kind: 'hazard',
            position: [980, 670, 0],
            size: [180, 30, 10],
            color: '#8c3a3a',
            behavior: behavior({ type: 'hazard', damage: 1 }),
          }),
          entity({
            id: 'final',
            name: 'Final platform',
            kind: 'platform',
            position: [1_260, 620, 0],
            size: [320, 40, 10],
            color: '#1d2025',
          }),
          entity({
            id: 'shard',
            name: 'Bonus shard',
            kind: 'collectible',
            position: [800, 480, 0],
            size: [20, 20, 10],
            color: '#b9c0ca',
            collision: 'sphere',
            behavior: behavior({ type: 'collectible', points: 1 }),
          }),
          entity({
            id: 'goal',
            name: 'Vault exit',
            kind: 'goal',
            position: [1_360, 560, 0],
            size: [48, 80, 10],
            color: '#d4af37',
            behavior: behavior({ type: 'goal' }),
          }),
        ],
      }),
    ],
    ui: {
      subtitle: 'Cross the vault and reach the exit.',
      controlsHint: 'Move with A D. Jump with Space. Time the lift.',
    },
  });
}

function educationalTemplate(): GameProjectDocument {
  return project({
    title: 'Orbit Quiz',
    description: 'A short educational quiz about the solar system with immediate feedback.',
    genre: 'educational',
    dimension: '2d',
    templateId: 'educational',
    startLevelId: 'level-1',
    levels: [
      level({
        id: 'level-1',
        name: 'Solar system',
        runtime: 'quiz',
        objective: { type: 'quiz', target: 3, label: 'Answer all three questions.' },
        questions: [
          {
            id: 'q1',
            prompt: 'Which planet is closest to the Sun?',
            options: ['Mercury', 'Venus', 'Earth', 'Mars'],
            correctIndex: 0,
            explanation: 'Mercury orbits closest to the Sun.',
          },
          {
            id: 'q2',
            prompt: 'Which planet has the largest ring system?',
            options: ['Jupiter', 'Saturn', 'Neptune', 'Uranus'],
            correctIndex: 1,
            explanation: 'Saturn has the largest and most visible ring system.',
          },
          {
            id: 'q3',
            prompt: 'What is the Sun primarily made of?',
            options: ['Rock', 'Hydrogen and helium', 'Liquid water', 'Iron'],
            correctIndex: 1,
            explanation: 'The Sun is mostly hydrogen and helium plasma.',
          },
        ],
        entities: [],
      }),
    ],
    ui: {
      subtitle: 'Three questions about the solar system.',
      controlsHint: 'Choose an answer to continue.',
    },
  });
}

function blankTemplate(): GameProjectDocument {
  return project({
    title: 'Untitled Game',
    description: 'A minimal editable platformer with a player, ground and exit.',
    genre: 'platformer',
    dimension: '2d',
    templateId: 'blank',
    startLevelId: 'level-1',
    levels: [
      level({
        id: 'level-1',
        name: 'Level 1',
        runtime: 'platformer',
        objective: { type: 'reach', target: 1, label: 'Reach the exit.' },
        entities: [
          entity({
            id: 'ground',
            name: 'Ground',
            kind: 'platform',
            position: [800, 680, 0],
            size: [1_600, 40, 10],
            color: '#1d2025',
          }),
          entity({
            id: 'player',
            name: 'Player',
            kind: 'player',
            position: [140, 620, 0],
            size: [28, 48, 10],
            color: '#f0cf73',
            physics: 'dynamic',
          }),
          entity({
            id: 'goal',
            name: 'Exit',
            kind: 'goal',
            position: [900, 620, 0],
            size: [48, 80, 10],
            color: '#d4af37',
            behavior: behavior({ type: 'goal' }),
          }),
        ],
      }),
    ],
  });
}

export const GAME_TEMPLATES: readonly GameTemplate[] = [
  {
    id: 'platformer',
    name: '2D platformer',
    genre: 'platformer',
    dimension: '2d',
    description: 'Run, jump, collect shards and reach the exit.',
    brief: 'A compact 2D platformer with collectible shards and a checkpoint.',
    accent: '#d4af37',
    build: platformerTemplate,
  },
  {
    id: 'puzzle',
    name: '2D puzzle',
    genre: 'puzzle',
    dimension: '2d',
    description: 'Activate relays to open a blast door and reach the core.',
    brief: 'A top-down switch puzzle with a locked door and a clear objective.',
    accent: '#8fb4c9',
    build: puzzleTemplate,
  },
  {
    id: 'exploration',
    name: '3D exploration',
    genre: 'exploration',
    dimension: '3d',
    description: 'Explore a third-person space, collect beacons and enter the gate.',
    brief: 'A third-person 3D exploration game with collectibles and a follow camera.',
    accent: '#d4af37',
    build: explorationTemplate,
  },
  {
    id: 'racing',
    name: 'Racing',
    genre: 'racing',
    dimension: '2d',
    description: 'Accelerate, steer and pass ordered checkpoints.',
    brief: 'A top-down racing prototype with vehicle physics and checkpoints.',
    accent: '#c9a227',
    build: racingTemplate,
  },
  {
    id: 'adventure',
    name: 'Interactive adventure',
    genre: 'adventure',
    dimension: '2d',
    description: 'Talk to a character, make a choice and reach the passage.',
    brief: 'A short interactive story with dialogue choices and a flag-gated exit.',
    accent: '#a98bd4',
    build: adventureTemplate,
  },
  {
    id: 'obstacle',
    name: 'Obstacle course',
    genre: 'obstacle',
    dimension: '2d',
    description: 'Time a moving lift, cross gaps and avoid spikes.',
    brief: 'A platforming obstacle course with moving platforms and hazards.',
    accent: '#d48a6a',
    build: obstacleTemplate,
  },
  {
    id: 'educational',
    name: 'Educational quiz',
    genre: 'educational',
    dimension: '2d',
    description: 'A quiz experience with instant feedback and completion state.',
    brief: 'An educational quiz with three questions and immediate explanations.',
    accent: '#7fc9a0',
    build: educationalTemplate,
  },
  {
    id: 'blank',
    name: 'Blank platformer',
    genre: 'platformer',
    dimension: '2d',
    description: 'A minimal editable level with a player, ground and exit.',
    brief: 'A minimal starting point for a new game.',
    accent: '#8d99a8',
    build: blankTemplate,
  },
] as const;

export function gameTemplateSummaries(): GameTemplateSummary[] {
  return GAME_TEMPLATES.map(({ id, name, genre, dimension, description, brief, accent }) => ({
    id,
    name,
    genre,
    dimension,
    description,
    brief,
    accent,
  }));
}

export function gameTemplate(id: string | undefined): GameTemplate {
  return GAME_TEMPLATES.find((template) => template.id === id) ?? GAME_TEMPLATES[0]!;
}
