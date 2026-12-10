import { ValidationError } from '@/lib/platform/errors';

import type { GamePatchPlan } from './schema';
import { GAME_MAX_LEVELS } from './schema';
import type { GameLevel, GameProjectDocument } from './types';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function levelOf(project: GameProjectDocument, levelId: string): GameLevel {
  const level = project.levels.find((entry) => entry.id === levelId);
  if (!level) throw new ValidationError(`The game has no level ${levelId}.`);
  return level;
}

export function applyGamePatch(
  source: GameProjectDocument,
  plan: GamePatchPlan,
): GameProjectDocument {
  const project = clone(source);
  for (const operation of plan.operations) {
    if (operation.op === 'set_player') {
      Object.assign(project.player, operation.changes);
    } else if (operation.op === 'set_ui') {
      Object.assign(project.ui, operation.changes);
    } else if (operation.op === 'set_audio') {
      const cues = operation.changes.cues;
      const rest = { ...operation.changes };
      delete rest.cues;
      Object.assign(project.audio, rest);
      if (cues) Object.assign(project.audio.cues, cues);
    } else if (operation.op === 'update_level') {
      const level = levelOf(project, operation.levelId);
      const changes = operation.changes;
      if (changes.world) Object.assign(level.world, changes.world);
      if (changes.camera) Object.assign(level.camera, changes.camera);
      if (changes.lighting) Object.assign(level.lighting, changes.lighting);
      const rest = { ...changes };
      delete rest.world;
      delete rest.camera;
      delete rest.lighting;
      Object.assign(level, rest);
    } else if (operation.op === 'add_entity') {
      const level = levelOf(project, operation.levelId);
      if (level.entities.some((entity) => entity.id === operation.entity.id)) {
        throw new ValidationError(`The level already contains entity ${operation.entity.id}.`);
      }
      level.entities.push(clone(operation.entity));
    } else if (operation.op === 'update_entity') {
      const level = levelOf(project, operation.levelId);
      const entity = level.entities.find((entry) => entry.id === operation.entityId);
      if (!entity) throw new ValidationError(`The level has no entity ${operation.entityId}.`);
      const changes = operation.changes;
      if (changes.behavior) Object.assign(entity.behavior, changes.behavior);
      const rest = { ...changes };
      delete rest.behavior;
      Object.assign(entity, rest);
    } else if (operation.op === 'remove_entity') {
      const level = levelOf(project, operation.levelId);
      if (!level.entities.some((entity) => entity.id === operation.entityId)) {
        throw new ValidationError(`The level has no entity ${operation.entityId}.`);
      }
      const referenced = level.entities.some(
        (entity) => entity.behavior.targetId === operation.entityId,
      );
      if (referenced) {
        throw new ValidationError(
          `Entity ${operation.entityId} is still referenced by another entity.`,
        );
      }
      level.entities = level.entities.filter((entity) => entity.id !== operation.entityId);
    } else if (operation.op === 'add_level') {
      if (project.levels.length >= GAME_MAX_LEVELS) {
        throw new ValidationError(`A project can contain at most ${GAME_MAX_LEVELS} levels.`);
      }
      if (project.levels.some((entry) => entry.id === operation.level.id)) {
        throw new ValidationError(`The project already contains level ${operation.level.id}.`);
      }
      project.levels.push(clone(operation.level));
    } else if (operation.op === 'remove_level') {
      if (project.levels.length <= 1) throw new ValidationError('A game needs at least one level.');
      if (operation.levelId === project.startLevelId) {
        throw new ValidationError('Choose another start level before removing this one.');
      }
      if (project.levels.some((entry) => entry.nextLevelId === operation.levelId)) {
        throw new ValidationError('Another level transitions to this level.');
      }
      project.levels = project.levels.filter((entry) => entry.id !== operation.levelId);
    } else if (operation.op === 'set_start_level') {
      if (!project.levels.some((entry) => entry.id === operation.levelId)) {
        throw new ValidationError(`The game has no level ${operation.levelId}.`);
      }
      project.startLevelId = operation.levelId;
    } else if (operation.op === 'add_question') {
      const level = levelOf(project, operation.levelId);
      if (level.questions.some((question) => question.id === operation.question.id)) {
        throw new ValidationError(`The level already contains question ${operation.question.id}.`);
      }
      level.questions.push(clone(operation.question));
    } else if (operation.op === 'remove_question') {
      const level = levelOf(project, operation.levelId);
      level.questions = level.questions.filter((question) => question.id !== operation.questionId);
    }
  }
  return project;
}
