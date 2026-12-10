import { GAME_MAX_ENTITIES } from './schema';
import type { GameProjectDocument, GameProjectMetrics } from './types';

export function gameMetrics(project: GameProjectDocument): GameProjectMetrics {
  let entityCount = 0;
  let collectibleCount = 0;
  let modelCount = 0;
  let audioCount = project.audio.musicAttachmentId ? 1 : 0;
  let estimatedTriangles = 0;
  const warnings: string[] = [];

  for (const level of project.levels) {
    entityCount += level.entities.length;
    if (level.musicAttachmentId) audioCount += 1;
    if (level.ambientAttachmentId) audioCount += 1;
    for (const entity of level.entities) {
      if (entity.kind === 'collectible') collectibleCount += 1;
      if (entity.assetId) modelCount += 1;
      if (level.runtime === 'exploration') {
        estimatedTriangles += entity.assetId ? 8_000 : 240;
      }
    }
    if (level.entities.length > 250) {
      warnings.push(
        `${level.name} has ${level.entities.length} entities; mobile rendering may slow.`,
      );
    }
    if (
      level.runtime === 'exploration' &&
      !level.entities.some((entity) => entity.kind === 'platform')
    ) {
      warnings.push(`${level.name} has no platform collider; the player may fall.`);
    }
    if (level.timeLimitSeconds > 0 && level.timeLimitSeconds < 10) {
      warnings.push(`${level.name} has a very short time limit.`);
    }
  }

  if (entityCount > GAME_MAX_ENTITIES * 0.75) {
    warnings.push(
      `The project has ${entityCount} entities; the hard limit is ${GAME_MAX_ENTITIES}.`,
    );
  }
  if (project.levels.length > 10) {
    warnings.push('Projects with more than ten levels take longer to validate and build.');
  }

  return {
    levelCount: project.levels.length,
    entityCount,
    collectibleCount,
    modelCount,
    audioCount,
    estimatedTriangles,
    warnings,
  };
}

export function gameAssetIds(project: GameProjectDocument): string[] {
  const ids = new Set<string>();
  if (project.audio.musicAttachmentId) ids.add(project.audio.musicAttachmentId);
  for (const cue of Object.values(project.audio.cues) as Array<string | null>) {
    if (cue) ids.add(cue);
  }
  for (const level of project.levels) {
    if (level.musicAttachmentId) ids.add(level.musicAttachmentId);
    if (level.ambientAttachmentId) ids.add(level.ambientAttachmentId);
    for (const entity of level.entities) {
      if (entity.assetId) ids.add(entity.assetId);
    }
  }
  return [...ids];
}
