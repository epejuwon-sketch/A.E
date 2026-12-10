import { z } from 'zod';

import { threeSceneSchema } from '@/lib/modules/three/schema';

import {
  GAME_BEHAVIOR_TYPES,
  GAME_DIMENSIONS,
  GAME_ENTITY_KINDS,
  GAME_GENRES,
  GAME_OBJECTIVES,
  GAME_RUNTIMES,
} from './types';

export const GAME_MAX_LEVELS = 20;
export const GAME_MAX_ENTITIES_PER_LEVEL = 400;
export const GAME_MAX_ENTITIES = 2_000;
export const GAME_MAX_QUESTIONS = 20;
export const GAME_MAX_PROJECT_BYTES = 4_000_000;

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/, 'Use a short alphanumeric id.');
const color = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a six-digit hexadecimal colour.');
const vec3 = z.tuple([
  z.number().finite().min(-100_000).max(100_000),
  z.number().finite().min(-100_000).max(100_000),
  z.number().finite().min(-100_000).max(100_000),
]);
const size3 = z.tuple([
  z.number().finite().min(0.01).max(100_000),
  z.number().finite().min(0.01).max(100_000),
  z.number().finite().min(0.01).max(100_000),
]);

const dialogueLineSchema = z
  .object({
    speaker: z.string().trim().min(1).max(80),
    text: z.string().trim().min(1).max(500),
  })
  .strict();

const dialogueChoiceSchema = z
  .object({
    label: z.string().trim().min(1).max(120),
    response: z.string().trim().min(1).max(500),
    setFlag: id.nullable().default(null),
  })
  .strict();

const behaviorSchema = z
  .object({
    type: z.enum(GAME_BEHAVIOR_TYPES).default('none'),
    speed: z.number().finite().min(0).max(10_000).default(0),
    axis: z.enum(['x', 'y', 'z']).default('x'),
    distance: z.number().finite().min(0).max(10_000).default(0),
    phase: z.number().finite().min(0).max(6.2832).default(0),
    targetId: id.nullable().default(null),
    message: z.string().trim().max(500).default(''),
    dialogue: z.array(dialogueLineSchema).max(20).default([]),
    choices: z.array(dialogueChoiceSchema).max(6).default([]),
    points: z.number().int().min(0).max(100_000).default(0),
    damage: z.number().int().min(0).max(1_000).default(0),
    flag: id.nullable().default(null),
    requireFlag: id.nullable().default(null),
    nextLevelId: id.nullable().default(null),
    item: z.string().trim().max(80).nullable().default(null),
  })
  .strict();

const entityBaseSchema = z
  .object({
    id,
    name: z.string().trim().min(1).max(120),
    kind: z.enum(GAME_ENTITY_KINDS),
    position: vec3,
    rotation: vec3.default([0, 0, 0]),
    scale: vec3.default([1, 1, 1]),
    size: size3.default([1, 1, 1]),
    color: color.default('#d4af37'),
    collision: z.enum(['none', 'box', 'sphere']).default('box'),
    physics: z.enum(['static', 'dynamic', 'kinematic']).default('static'),
    assetId: z.uuid().nullable().default(null),
    modelFormat: z.enum(['glb', 'gltf', 'obj']).nullable().default(null),
    visible: z.boolean().default(true),
    label: z.string().trim().max(200).default(''),
    tags: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
    behavior: behaviorSchema.default({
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
    }),
  })
  .strict();

const cameraSchema = z
  .object({
    mode: z.enum(['follow', 'fixed', 'orbit', 'first_person']).default('follow'),
    distance: z.number().finite().min(0.5).max(500).default(8),
    height: z.number().finite().min(0).max(200).default(4),
    fov: z.number().finite().min(10).max(120).default(55),
    sensitivity: z.number().finite().min(0.1).max(10).default(1),
  })
  .strict();

const lightingSchema = z
  .object({
    ambient: color.default('#ffffff'),
    sun: color.default('#ffffff'),
    fogColor: color.default('#08090b'),
    fogNear: z.number().finite().min(0).max(10_000).default(0),
    fogFar: z.number().finite().min(0).max(10_000).default(0),
    shadows: z.boolean().default(true),
  })
  .strict();

const questionSchema = z
  .object({
    id,
    prompt: z.string().trim().min(1).max(500),
    options: z.array(z.string().trim().min(1).max(200)).min(2).max(6),
    correctIndex: z.number().int().min(0).max(5),
    explanation: z.string().trim().max(500).default(''),
  })
  .strict();

const levelBaseSchema = z
  .object({
    id,
    name: z.string().trim().min(1).max(120),
    runtime: z.enum(GAME_RUNTIMES),
    background: color.default('#08090b'),
    groundColor: color.default('#17191d'),
    accent: color.default('#d4af37'),
    world: z
      .object({
        width: z.number().finite().min(10).max(100_000).default(960),
        height: z.number().finite().min(10).max(100_000).default(540),
        depth: z.number().finite().min(10).max(10_000).default(80),
      })
      .strict()
      .default({ width: 960, height: 540, depth: 80 }),
    spawn: vec3.default([0, 0, 0]),
    spawnYaw: z
      .number()
      .finite()
      .min(-Math.PI * 4)
      .max(Math.PI * 4)
      .default(0),
    gravity: z.number().finite().min(0).max(100_000).default(1_800),
    entities: z.array(entityBaseSchema).max(GAME_MAX_ENTITIES_PER_LEVEL).default([]),
    objective: z
      .object({
        type: z.enum(GAME_OBJECTIVES),
        target: z.number().int().min(0).max(100_000).default(0),
        label: z.string().trim().max(200).default(''),
      })
      .strict(),
    timeLimitSeconds: z.number().int().min(0).max(3_600).default(0),
    nextLevelId: id.nullable().default(null),
    camera: cameraSchema.default({
      mode: 'follow',
      distance: 8,
      height: 4,
      fov: 55,
      sensitivity: 1,
    }),
    lighting: lightingSchema.default({
      ambient: '#ffffff',
      sun: '#ffffff',
      fogColor: '#08090b',
      fogNear: 0,
      fogFar: 0,
      shadows: true,
    }),
    threeScene: z
      .object({
        projectId: z.uuid(),
        projectVersion: z.number().int().min(1),
        scene: threeSceneSchema,
      })
      .strict()
      .nullable()
      .default(null),
    questions: z.array(questionSchema).max(GAME_MAX_QUESTIONS).default([]),
    musicAttachmentId: z.uuid().nullable().default(null),
    ambientAttachmentId: z.uuid().nullable().default(null),
  })
  .strict();

const levelSchema = levelBaseSchema.superRefine((level, ctx) => {
  const ids = new Set<string>();
  for (const entity of level.entities) {
    if (ids.has(entity.id)) {
      ctx.addIssue({ code: 'custom', message: `Duplicate entity id ${entity.id}.` });
    }
    ids.add(entity.id);
  }
  const playerCount = level.entities.filter((entity) => entity.kind === 'player').length;
  if (level.runtime !== 'quiz' && playerCount !== 1) {
    ctx.addIssue({
      code: 'custom',
      message: `${level.name} must contain exactly one player entity.`,
    });
  }
  if (level.runtime === 'quiz') {
    if (level.questions.length === 0) {
      ctx.addIssue({ code: 'custom', message: `${level.name} needs at least one question.` });
    }
    for (const question of level.questions) {
      if (question.correctIndex >= question.options.length) {
        ctx.addIssue({
          code: 'custom',
          message: `${question.prompt} has an out-of-range correct answer.`,
        });
      }
    }
  }
  for (const entity of level.entities) {
    if (entity.behavior.targetId && !ids.has(entity.behavior.targetId)) {
      ctx.addIssue({
        code: 'custom',
        message: `${entity.name} targets unknown entity ${entity.behavior.targetId}.`,
      });
    }
    if (entity.behavior.nextLevelId && entity.behavior.nextLevelId === level.id) {
      ctx.addIssue({
        code: 'custom',
        message: `${entity.name} cannot transition to its own level.`,
      });
    }
  }
});

const playerSchema = z
  .object({
    entityId: id.default('player'),
    speed: z.number().finite().min(0.1).max(2_000).default(280),
    runMultiplier: z.number().finite().min(1).max(10).default(1.6),
    jumpVelocity: z.number().finite().min(0).max(5_000).default(620),
    gravity: z.number().finite().min(0).max(20_000).default(1_800),
    health: z.number().int().min(1).max(100).default(3),
    respawnDelay: z.number().finite().min(0).max(10).default(0.6),
  })
  .strict();

const controlsSchema = z
  .object({
    keyboard: z
      .object({
        forward: z.string().trim().min(1).max(20).default('w'),
        back: z.string().trim().min(1).max(20).default('s'),
        left: z.string().trim().min(1).max(20).default('a'),
        right: z.string().trim().min(1).max(20).default('d'),
        jump: z.string().min(1).max(20).default(' '),
        run: z.string().trim().min(1).max(20).default('shift'),
        interact: z.string().trim().min(1).max(20).default('e'),
        pause: z.string().trim().min(1).max(20).default('escape'),
        restart: z.string().trim().min(1).max(20).default('r'),
      })
      .strict()
      .default({
        forward: 'w',
        back: 's',
        left: 'a',
        right: 'd',
        jump: ' ',
        run: 'shift',
        interact: 'e',
        pause: 'escape',
        restart: 'r',
      }),
    touch: z
      .object({
        show: z.boolean().default(true),
        layout: z.enum(['dpad', 'joystick']).default('dpad'),
        buttonSize: z.number().int().min(44).max(88).default(56),
        opacity: z.number().finite().min(0.3).max(1).default(0.78),
        deadZone: z.number().finite().min(0).max(0.45).default(0.18),
      })
      .strict()
      .default({ show: true, layout: 'dpad', buttonSize: 56, opacity: 0.78, deadZone: 0.18 }),
    accessibility: z
      .object({
        reducedMotion: z.boolean().default(false),
        highContrast: z.boolean().default(false),
        largeControls: z.boolean().default(false),
        screenShake: z.boolean().default(true),
      })
      .strict()
      .default({
        reducedMotion: false,
        highContrast: false,
        largeControls: false,
        screenShake: true,
      }),
  })
  .strict();

const uiSchema = z
  .object({
    accent: color.default('#d4af37'),
    panel: color.default('#0c0d10'),
    text: color.default('#f4f1e8'),
    radius: z.number().int().min(0).max(32).default(12),
    title: z.string().trim().min(1).max(120).default('A E Game'),
    subtitle: z.string().trim().max(240).default('A playable browser game.'),
    startLabel: z.string().trim().min(1).max(40).default('Start game'),
    pauseTitle: z.string().trim().min(1).max(60).default('Paused'),
    restartLabel: z.string().trim().min(1).max(40).default('Restart'),
    completeTitle: z.string().trim().min(1).max(80).default('Complete'),
    gameOverTitle: z.string().trim().min(1).max(80).default('Game over'),
    controlsHint: z.string().trim().max(240).default('Use the arrow keys or WASD.'),
    showScore: z.boolean().default(true),
    showHealth: z.boolean().default(true),
    showTimer: z.boolean().default(true),
    showObjective: z.boolean().default(true),
    showInventory: z.boolean().default(true),
    showFps: z.boolean().default(false),
  })
  .strict();

const audioCuesSchema = z
  .object({
    jump: z.uuid().nullable().default(null),
    collect: z.uuid().nullable().default(null),
    hit: z.uuid().nullable().default(null),
    checkpoint: z.uuid().nullable().default(null),
    goal: z.uuid().nullable().default(null),
    click: z.uuid().nullable().default(null),
    complete: z.uuid().nullable().default(null),
  })
  .strict();

const audioSchema = z
  .object({
    master: z.number().finite().min(0).max(1).default(0.8),
    music: z.number().finite().min(0).max(1).default(0.55),
    sfx: z.number().finite().min(0).max(1).default(0.8),
    muted: z.boolean().default(false),
    musicAttachmentId: z.uuid().nullable().default(null),
    cues: audioCuesSchema.default({
      jump: null,
      collect: null,
      hit: null,
      checkpoint: null,
      goal: null,
      click: null,
      complete: null,
    }),
  })
  .strict();

export const gameProjectBaseSchema = z
  .object({
    schemaVersion: z.literal(1),
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2_000).default(''),
    genre: z.enum(GAME_GENRES),
    dimension: z.enum(GAME_DIMENSIONS),
    templateId: z.string().trim().min(1).max(60),
    player: playerSchema.default({
      entityId: 'player',
      speed: 280,
      runMultiplier: 1.6,
      jumpVelocity: 620,
      gravity: 1_800,
      health: 3,
      respawnDelay: 0.6,
    }),
    controls: controlsSchema.default({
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
    }),
    ui: uiSchema.default({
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
      controlsHint: 'Use the arrow keys or WASD.',
      showScore: true,
      showHealth: true,
      showTimer: true,
      showObjective: true,
      showInventory: true,
      showFps: false,
    }),
    audio: audioSchema.default({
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
    }),
    levels: z.array(levelSchema).min(1).max(GAME_MAX_LEVELS),
    startLevelId: id,
  })
  .strict();

export const gameProjectSchema = gameProjectBaseSchema.superRefine((project, ctx) => {
  const levelIds = new Set<string>();
  let entityCount = 0;
  for (const level of project.levels) {
    if (levelIds.has(level.id)) {
      ctx.addIssue({ code: 'custom', message: `Duplicate level id ${level.id}.` });
    }
    levelIds.add(level.id);
    entityCount += level.entities.length;
    if (level.runtime !== 'quiz') {
      const player = level.entities.find((entity) => entity.kind === 'player');
      if (!player || player.id !== project.player.entityId) {
        ctx.addIssue({
          code: 'custom',
          message: `${level.name} needs a player entity with id ${project.player.entityId}.`,
        });
      }
    }
  }
  if (entityCount > GAME_MAX_ENTITIES) {
    ctx.addIssue({
      code: 'custom',
      message: `The project has ${entityCount} entities; the limit is ${GAME_MAX_ENTITIES}.`,
    });
  }
  if (!levelIds.has(project.startLevelId)) {
    ctx.addIssue({ code: 'custom', message: 'The start level does not exist.' });
  }
  for (const level of project.levels) {
    if (level.nextLevelId && !levelIds.has(level.nextLevelId)) {
      ctx.addIssue({
        code: 'custom',
        message: `${level.name} transitions to unknown level ${level.nextLevelId}.`,
      });
    }
    for (const entity of level.entities) {
      if (entity.behavior.nextLevelId && !levelIds.has(entity.behavior.nextLevelId)) {
        ctx.addIssue({
          code: 'custom',
          message: `${entity.name} transitions to unknown level ${entity.behavior.nextLevelId}.`,
        });
      }
    }
  }
});

export const gameProjectCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2_000).optional(),
    brief: z.string().trim().max(4_000).optional(),
    templateId: z.string().trim().min(1).max(60).optional(),
  })
  .strict();

export const gameProjectUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(2_000).optional(),
    brief: z.string().trim().max(4_000).optional(),
    status: z.enum(['active', 'archived']).optional(),
  })
  .strict();

export const gameVersionSaveSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('save'),
      project: gameProjectSchema,
      expectedVersion: z.number().int().min(1),
    })
    .strict(),
  z.object({ action: z.literal('restore'), version: z.number().int().min(1) }).strict(),
]);

export const gameAssetLinkSchema = z
  .object({
    attachmentId: z.uuid(),
    role: z.enum(['model', 'texture', 'audio', 'image', 'reference']),
  })
  .strict();

export const gameBuildCreateSchema = z
  .object({ projectVersion: z.number().int().min(1).optional() })
  .strict();

export const gameAssistSchema = z
  .object({
    mode: z.enum(['generate', 'patch']),
    brief: z.string().trim().max(4_000).optional(),
    instruction: z.string().trim().max(4_000).optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict();

export const gameThreeSceneSchema = z
  .object({
    levelId: id,
    threeProjectId: z.uuid(),
    expectedVersion: z.number().int().min(1),
  })
  .strict();

export const gameGeneratedProjectSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    summary: z.string().trim().min(1).max(1_000),
    project: gameProjectSchema,
    limitations: z.array(z.string().trim().min(1).max(500)).max(10).default([]),
  })
  .strict();

const playerPatchSchema = z
  .object({
    entityId: id.optional(),
    speed: z.number().finite().min(0.1).max(2_000).optional(),
    runMultiplier: z.number().finite().min(1).max(10).optional(),
    jumpVelocity: z.number().finite().min(0).max(5_000).optional(),
    gravity: z.number().finite().min(0).max(20_000).optional(),
    health: z.number().int().min(1).max(100).optional(),
    respawnDelay: z.number().finite().min(0).max(10).optional(),
  })
  .strict();

const levelPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    runtime: z.enum(GAME_RUNTIMES).optional(),
    background: color.optional(),
    groundColor: color.optional(),
    accent: color.optional(),
    world: z
      .object({
        width: z.number().finite().min(10).max(100_000).optional(),
        height: z.number().finite().min(10).max(100_000).optional(),
        depth: z.number().finite().min(10).max(10_000).optional(),
      })
      .strict()
      .optional(),
    spawn: vec3.optional(),
    spawnYaw: z
      .number()
      .finite()
      .min(-Math.PI * 4)
      .max(Math.PI * 4)
      .optional(),
    gravity: z.number().finite().min(0).max(100_000).optional(),
    objective: z
      .object({
        type: z.enum(GAME_OBJECTIVES),
        target: z.number().int().min(0).max(100_000).default(0),
        label: z.string().trim().max(200).default(''),
      })
      .strict()
      .optional(),
    timeLimitSeconds: z.number().int().min(0).max(3_600).optional(),
    nextLevelId: id.nullable().optional(),
    camera: cameraSchema.partial().optional(),
    lighting: lightingSchema.partial().optional(),
    musicAttachmentId: z.uuid().nullable().optional(),
    ambientAttachmentId: z.uuid().nullable().optional(),
  })
  .strict();

export const gamePatchPlanSchema = z
  .object({
    summary: z.string().trim().min(1).max(1_000),
    operations: z
      .array(
        z.discriminatedUnion('op', [
          z.object({ op: z.literal('set_player'), changes: playerPatchSchema }).strict(),
          z.object({ op: z.literal('set_ui'), changes: uiSchema.partial() }).strict(),
          z.object({ op: z.literal('set_audio'), changes: audioSchema.partial() }).strict(),
          z
            .object({ op: z.literal('update_level'), levelId: id, changes: levelPatchSchema })
            .strict(),
          z.object({ op: z.literal('add_entity'), levelId: id, entity: entityBaseSchema }).strict(),
          z
            .object({
              op: z.literal('update_entity'),
              levelId: id,
              entityId: id,
              changes: entityBaseSchema.omit({ id: true }).partial(),
            })
            .strict(),
          z.object({ op: z.literal('remove_entity'), levelId: id, entityId: id }).strict(),
          z.object({ op: z.literal('add_level'), level: levelSchema }).strict(),
          z.object({ op: z.literal('remove_level'), levelId: id }).strict(),
          z.object({ op: z.literal('set_start_level'), levelId: id }).strict(),
          z
            .object({
              op: z.literal('add_question'),
              levelId: id,
              question: questionSchema,
            })
            .strict(),
          z
            .object({
              op: z.literal('remove_question'),
              levelId: id,
              questionId: id,
            })
            .strict(),
        ]),
      )
      .max(40),
    limitations: z.array(z.string().trim().min(1).max(500)).max(10).default([]),
  })
  .strict();

export type GamePatchPlan = z.infer<typeof gamePatchPlanSchema>;

export type GameBuildCreateInput = z.infer<typeof gameBuildCreateSchema>;
