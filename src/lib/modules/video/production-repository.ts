import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';

import type {
  VideoDerivedAsset,
  VideoDerivedAssetKind,
  VideoNarrationAudio,
  VideoNarrationAudioKind,
  VideoNarrationScript,
  VideoNarrationSource,
  VideoNarrationStatus,
  VideoNarrationVersion,
} from './types';

interface ScriptRow {
  id: string;
  project_id: string;
  scene_clip_id: string | null;
  title: string;
  status: VideoNarrationStatus;
  current_version: number;
  estimated_seconds: number;
  created_at: string;
  updated_at: string;
}

interface VersionRow {
  id: string;
  script_id: string;
  version: number;
  body: string;
  estimated_seconds: number;
  source: VideoNarrationSource;
  provider: string | null;
  model: string | null;
  created_at: string;
}

interface AudioRow {
  id: string;
  project_id: string;
  script_id: string | null;
  scene_clip_id: string | null;
  attachment_id: string;
  kind: VideoNarrationAudioKind;
  provider: string | null;
  model: string | null;
  voice: string | null;
  language: string | null;
  format: string;
  duration_seconds: number | null;
  job_id: string | null;
  created_at: string;
}

interface DerivedRow {
  id: string;
  project_id: string;
  source_attachment_id: string;
  attachment_id: string;
  kind: VideoDerivedAssetKind;
  time_seconds: number;
  frame_index: number | null;
  width: number;
  height: number;
  method: VideoDerivedAsset['method'];
  selected: number;
  created_at: string;
}

export interface VideoProductionRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
  generateId?: () => string;
}

function toScript(
  row: ScriptRow,
  versions: VideoNarrationVersion[],
  audio: VideoNarrationAudio[],
): VideoNarrationScript {
  return {
    id: row.id,
    projectId: row.project_id,
    sceneClipId: row.scene_clip_id,
    sceneTitle: null,
    title: row.title,
    status: row.status,
    currentVersion: Number(row.current_version),
    estimatedSeconds: Number(row.estimated_seconds),
    versions,
    audio,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toVersion(row: VersionRow): VideoNarrationVersion {
  return {
    id: row.id,
    scriptId: row.script_id,
    version: Number(row.version),
    body: row.body,
    estimatedSeconds: Number(row.estimated_seconds),
    source: row.source,
    provider: row.provider,
    model: row.model,
    createdAt: row.created_at,
  };
}

function toAudio(row: AudioRow): VideoNarrationAudio {
  return {
    id: row.id,
    projectId: row.project_id,
    scriptId: row.script_id,
    sceneClipId: row.scene_clip_id,
    attachmentId: row.attachment_id,
    kind: row.kind,
    provider: row.provider,
    model: row.model,
    voice: row.voice,
    language: row.language,
    format: row.format,
    durationSeconds: row.duration_seconds === null ? null : Number(row.duration_seconds),
    jobId: row.job_id,
    url: `/api/attachments/${row.attachment_id}`,
    createdAt: row.created_at,
  };
}

function toDerived(row: DerivedRow): VideoDerivedAsset {
  return {
    id: row.id,
    projectId: row.project_id,
    sourceAttachmentId: row.source_attachment_id,
    attachmentId: row.attachment_id,
    kind: row.kind,
    timeSeconds: Number(row.time_seconds),
    frameIndex: row.frame_index === null ? null : Number(row.frame_index),
    width: Number(row.width),
    height: Number(row.height),
    method: row.method,
    selected: Number(row.selected) === 1,
    url: `/api/attachments/${row.attachment_id}`,
    createdAt: row.created_at,
  };
}

export function createVideoProductionRepository(options: VideoProductionRepositoryOptions = {}) {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? (() => randomUUID());

  function scripts(ownerId: string, projectId: string): VideoNarrationScript[] {
    const rows = db
      .prepare(
        `SELECT id, project_id, scene_clip_id, title, status, current_version,
                estimated_seconds, created_at, updated_at
         FROM video_narration_scripts
         WHERE owner_id = ? AND project_id = ? AND deleted_at IS NULL
         ORDER BY created_at ASC, id ASC`,
      )
      .all(ownerId, projectId) as unknown as ScriptRow[];
    if (rows.length === 0) return [];
    const versions = db
      .prepare(
        `SELECT v.id, v.script_id, v.version, v.body, v.estimated_seconds, v.source,
                v.provider, v.model, v.created_at
         FROM video_narration_versions v
         JOIN video_narration_scripts s ON s.id = v.script_id AND s.owner_id = v.owner_id
         WHERE v.owner_id = ? AND s.project_id = ? AND s.deleted_at IS NULL
         ORDER BY v.script_id ASC, v.version DESC`,
      )
      .all(ownerId, projectId) as unknown as VersionRow[];
    const audio = db
      .prepare(
        `SELECT id, project_id, script_id, scene_clip_id, attachment_id, kind, provider,
                model, voice, language, format, duration_seconds, job_id, created_at
         FROM video_narration_audio
         WHERE owner_id = ? AND project_id = ?
         ORDER BY created_at DESC, id DESC`,
      )
      .all(ownerId, projectId) as unknown as AudioRow[];
    const versionsByScript = new Map<string, VideoNarrationVersion[]>();
    for (const row of versions) {
      const list = versionsByScript.get(row.script_id) ?? [];
      list.push(toVersion(row));
      versionsByScript.set(row.script_id, list);
    }
    const audioByScript = new Map<string, VideoNarrationAudio[]>();
    for (const row of audio) {
      if (!row.script_id) continue;
      const list = audioByScript.get(row.script_id) ?? [];
      list.push(toAudio(row));
      audioByScript.set(row.script_id, list);
    }
    return rows.map((row) =>
      toScript(row, versionsByScript.get(row.id) ?? [], audioByScript.get(row.id) ?? []),
    );
  }

  function getScript(
    ownerId: string,
    projectId: string,
    scriptId: string,
  ): VideoNarrationScript | null {
    return scripts(ownerId, projectId).find((script) => script.id === scriptId) ?? null;
  }

  function createScript(input: {
    ownerId: string;
    projectId: string;
    sceneClipId: string | null;
    title: string;
    body: string;
    estimatedSeconds: number;
    source: VideoNarrationSource;
    provider: string | null;
    model: string | null;
  }): VideoNarrationScript {
    const id = generateId();
    const timestamp = now();
    db.exec('BEGIN IMMEDIATE');
    let open = true;
    try {
      db.prepare(
        `INSERT INTO video_narration_scripts (
           id, owner_id, project_id, scene_clip_id, title, status, current_version,
           estimated_seconds, created_at, updated_at, deleted_at
         ) VALUES (?, ?, ?, ?, ?, 'draft', 1, ?, ?, ?, NULL)`,
      ).run(
        id,
        input.ownerId,
        input.projectId,
        input.sceneClipId,
        input.title,
        input.estimatedSeconds,
        timestamp,
        timestamp,
      );
      db.prepare(
        `INSERT INTO video_narration_versions (
           id, owner_id, script_id, version, body, estimated_seconds, source, provider, model,
           created_at
         ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
      ).run(
        generateId(),
        input.ownerId,
        id,
        input.body,
        input.estimatedSeconds,
        input.source,
        input.provider,
        input.model,
        timestamp,
      );
      db.exec('COMMIT');
      open = false;
    } finally {
      if (open) db.exec('ROLLBACK');
    }
    const created = getScript(input.ownerId, input.projectId, id);
    if (!created) throw new Error('The narration script was not persisted.');
    return created;
  }

  function updateScript(input: {
    ownerId: string;
    projectId: string;
    scriptId: string;
    title?: string;
    body?: string;
    estimatedSeconds?: number;
    sceneClipId?: string | null;
    status?: VideoNarrationStatus;
    source?: VideoNarrationSource;
    provider?: string | null;
    model?: string | null;
  }): VideoNarrationScript | null {
    const row = db
      .prepare(
        `SELECT id, project_id, scene_clip_id, title, status, current_version,
                estimated_seconds, created_at, updated_at
         FROM video_narration_scripts
         WHERE id = ? AND owner_id = ? AND project_id = ? AND deleted_at IS NULL`,
      )
      .get(input.scriptId, input.ownerId, input.projectId) as ScriptRow | undefined;
    if (!row) return null;
    const version =
      input.body === undefined ? Number(row.current_version) : Number(row.current_version) + 1;
    const estimated =
      input.body === undefined
        ? Number(row.estimated_seconds)
        : Number(input.estimatedSeconds ?? 0);
    const timestamp = now();
    db.exec('BEGIN IMMEDIATE');
    let open = true;
    try {
      db.prepare(
        `UPDATE video_narration_scripts SET
           title = ?, status = ?, scene_clip_id = ?, current_version = ?,
           estimated_seconds = ?, updated_at = ?
         WHERE id = ? AND owner_id = ? AND project_id = ?`,
      ).run(
        input.title ?? row.title,
        input.status ?? row.status,
        input.sceneClipId === undefined ? row.scene_clip_id : input.sceneClipId,
        version,
        estimated,
        timestamp,
        input.scriptId,
        input.ownerId,
        input.projectId,
      );
      if (input.body !== undefined) {
        db.prepare(
          `INSERT INTO video_narration_versions (
             id, owner_id, script_id, version, body, estimated_seconds, source, provider, model,
             created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          generateId(),
          input.ownerId,
          input.scriptId,
          version,
          input.body,
          estimated,
          input.source ?? 'owner',
          input.provider ?? null,
          input.model ?? null,
          timestamp,
        );
      }
      db.exec('COMMIT');
      open = false;
    } finally {
      if (open) db.exec('ROLLBACK');
    }
    return getScript(input.ownerId, input.projectId, input.scriptId);
  }

  function deleteScript(ownerId: string, projectId: string, scriptId: string): boolean {
    const timestamp = now();
    const result = db
      .prepare(
        `UPDATE video_narration_scripts SET deleted_at = ?, updated_at = ?
         WHERE id = ? AND owner_id = ? AND project_id = ? AND deleted_at IS NULL`,
      )
      .run(timestamp, timestamp, scriptId, ownerId, projectId);
    return Number(result.changes) > 0;
  }

  function audioFor(ownerId: string, projectId: string): VideoNarrationAudio[] {
    const rows = db
      .prepare(
        `SELECT id, project_id, script_id, scene_clip_id, attachment_id, kind, provider,
                model, voice, language, format, duration_seconds, job_id, created_at
         FROM video_narration_audio
         WHERE owner_id = ? AND project_id = ?
         ORDER BY created_at DESC, id DESC`,
      )
      .all(ownerId, projectId) as unknown as AudioRow[];
    return rows.map(toAudio);
  }

  function findAudioByJob(ownerId: string, jobId: string): VideoNarrationAudio | null {
    const row = db
      .prepare(
        `SELECT id, project_id, script_id, scene_clip_id, attachment_id, kind, provider,
                model, voice, language, format, duration_seconds, job_id, created_at
         FROM video_narration_audio
         WHERE owner_id = ? AND job_id = ?
         LIMIT 1`,
      )
      .get(ownerId, jobId) as AudioRow | undefined;
    return row ? toAudio(row) : null;
  }

  function linkAudio(input: {
    ownerId: string;
    projectId: string;
    scriptId: string | null;
    sceneClipId: string | null;
    attachmentId: string;
    kind: VideoNarrationAudioKind;
    provider: string | null;
    model: string | null;
    voice: string | null;
    language: string | null;
    format: string;
    durationSeconds: number | null;
    jobId: string | null;
  }): VideoNarrationAudio {
    const existing = db
      .prepare(
        `SELECT id, project_id, script_id, scene_clip_id, attachment_id, kind, provider,
                model, voice, language, format, duration_seconds, job_id, created_at
         FROM video_narration_audio
         WHERE owner_id = ? AND project_id = ? AND attachment_id = ?`,
      )
      .get(input.ownerId, input.projectId, input.attachmentId) as AudioRow | undefined;
    if (existing) {
      if (input.scriptId || input.sceneClipId) {
        db.prepare(
          `UPDATE video_narration_audio
           SET script_id = ?, scene_clip_id = ?
           WHERE owner_id = ? AND project_id = ? AND attachment_id = ?`,
        ).run(
          input.scriptId,
          input.sceneClipId,
          input.ownerId,
          input.projectId,
          input.attachmentId,
        );
      }
      return audioFor(input.ownerId, input.projectId).find(
        (entry) => entry.attachmentId === input.attachmentId,
      )!;
    }
    db.prepare(
      `INSERT INTO video_narration_audio (
         id, owner_id, project_id, script_id, scene_clip_id, attachment_id, kind, provider,
         model, voice, language, format, duration_seconds, job_id, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      generateId(),
      input.ownerId,
      input.projectId,
      input.scriptId,
      input.sceneClipId,
      input.attachmentId,
      input.kind,
      input.provider,
      input.model,
      input.voice,
      input.language,
      input.format,
      input.durationSeconds,
      input.jobId,
      now(),
    );
    db.prepare('UPDATE video_projects SET updated_at = ? WHERE id = ? AND owner_id = ?').run(
      now(),
      input.projectId,
      input.ownerId,
    );
    const row = db
      .prepare(
        `SELECT id, project_id, script_id, scene_clip_id, attachment_id, kind, provider,
                model, voice, language, format, duration_seconds, job_id, created_at
         FROM video_narration_audio
         WHERE owner_id = ? AND project_id = ? AND attachment_id = ?`,
      )
      .get(input.ownerId, input.projectId, input.attachmentId) as unknown as AudioRow;
    return toAudio(row);
  }

  function derived(ownerId: string, projectId: string): VideoDerivedAsset[] {
    const rows = db
      .prepare(
        `SELECT id, project_id, source_attachment_id, attachment_id, kind, time_seconds,
                frame_index, width, height, method, selected, created_at
         FROM video_derived_assets
         WHERE owner_id = ? AND project_id = ?
         ORDER BY created_at DESC, id DESC`,
      )
      .all(ownerId, projectId) as unknown as DerivedRow[];
    return rows.map(toDerived);
  }

  function derivedCounts(
    ownerId: string,
    projectId: string,
    sourceAttachmentId?: string,
  ): { total: number; thumbnails: number; frames: number; source: number } {
    const totals = db
      .prepare(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN kind = 'thumbnail' THEN 1 ELSE 0 END), 0) AS thumbnails,
                COALESCE(SUM(CASE WHEN kind = 'filmstrip_frame' THEN 1 ELSE 0 END), 0) AS frames
         FROM video_derived_assets WHERE owner_id = ? AND project_id = ?`,
      )
      .get(ownerId, projectId) as { total: number; thumbnails: number; frames: number };
    const source = sourceAttachmentId
      ? (db
          .prepare(
            `SELECT COUNT(*) AS count FROM video_derived_assets
             WHERE owner_id = ? AND project_id = ? AND source_attachment_id = ?`,
          )
          .get(ownerId, projectId, sourceAttachmentId) as { count: number })
      : { count: 0 };
    return {
      total: Number(totals.total),
      thumbnails: Number(totals.thumbnails),
      frames: Number(totals.frames),
      source: Number(source.count),
    };
  }

  function createDerived(input: {
    ownerId: string;
    projectId: string;
    sourceAttachmentId: string;
    attachmentId: string;
    kind: VideoDerivedAssetKind;
    timeSeconds: number;
    frameIndex: number | null;
    width: number;
    height: number;
    selected: boolean;
  }): VideoDerivedAsset {
    const id = generateId();
    const timestamp = now();
    db.exec('BEGIN IMMEDIATE');
    let open = true;
    try {
      if (input.selected && input.kind === 'thumbnail') {
        db.prepare(
          `UPDATE video_derived_assets SET selected = 0
           WHERE owner_id = ? AND project_id = ? AND kind = 'thumbnail'`,
        ).run(input.ownerId, input.projectId);
      }
      db.prepare(
        `INSERT INTO video_derived_assets (
           id, owner_id, project_id, source_attachment_id, attachment_id, kind, time_seconds,
           frame_index, width, height, method, selected, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'browser_canvas', ?, ?)`,
      ).run(
        id,
        input.ownerId,
        input.projectId,
        input.sourceAttachmentId,
        input.attachmentId,
        input.kind,
        input.timeSeconds,
        input.frameIndex,
        input.width,
        input.height,
        input.selected ? 1 : 0,
        timestamp,
      );
      db.exec('COMMIT');
      open = false;
    } finally {
      if (open) db.exec('ROLLBACK');
    }
    const created = derived(input.ownerId, input.projectId).find((entry) => entry.id === id);
    if (!created) throw new Error('The derived media record was not persisted.');
    return created;
  }

  function selectDerived(
    ownerId: string,
    projectId: string,
    derivedId: string,
    selected: boolean,
  ): VideoDerivedAsset | null {
    const row = db
      .prepare(
        `SELECT kind FROM video_derived_assets
         WHERE id = ? AND owner_id = ? AND project_id = ?`,
      )
      .get(derivedId, ownerId, projectId) as { kind: VideoDerivedAssetKind } | undefined;
    if (!row || row.kind !== 'thumbnail') return null;
    db.exec('BEGIN IMMEDIATE');
    let open = true;
    try {
      if (selected) {
        db.prepare(
          `UPDATE video_derived_assets SET selected = 0
           WHERE owner_id = ? AND project_id = ? AND kind = 'thumbnail'`,
        ).run(ownerId, projectId);
      }
      db.prepare(
        `UPDATE video_derived_assets SET selected = ?
         WHERE id = ? AND owner_id = ? AND project_id = ?`,
      ).run(selected ? 1 : 0, derivedId, ownerId, projectId);
      db.exec('COMMIT');
      open = false;
    } finally {
      if (open) db.exec('ROLLBACK');
    }
    return derived(ownerId, projectId).find((entry) => entry.id === derivedId) ?? null;
  }

  function narrationRequired(ownerId: string, projectId: string): boolean {
    const row = db
      .prepare(
        `SELECT narration_required FROM video_project_settings
         WHERE owner_id = ? AND project_id = ?`,
      )
      .get(ownerId, projectId) as { narration_required: number } | undefined;
    return Number(row?.narration_required ?? 0) === 1;
  }

  function setNarrationRequired(ownerId: string, projectId: string, required: boolean): boolean {
    const exists = db
      .prepare(
        `SELECT 1 AS present FROM video_projects
         WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
      )
      .get(projectId, ownerId) as { present: number } | undefined;
    if (!exists) return false;
    db.prepare(
      `INSERT INTO video_project_settings (
         project_id, owner_id, narration_required, updated_at
       ) VALUES (?, ?, ?, ?)
       ON CONFLICT (project_id) DO UPDATE SET
         narration_required = excluded.narration_required,
         updated_at = excluded.updated_at`,
    ).run(projectId, ownerId, required ? 1 : 0, now());
    return true;
  }

  function counts(ownerId: string): {
    narrationScripts: number;
    narrationAudio: number;
    derivedAssets: number;
    thumbnails: number;
  } {
    const scripts = db
      .prepare(
        `SELECT COUNT(*) AS count FROM video_narration_scripts s
         JOIN video_projects p ON p.id = s.project_id AND p.owner_id = s.owner_id
         WHERE s.owner_id = ? AND s.deleted_at IS NULL AND p.deleted_at IS NULL`,
      )
      .get(ownerId) as { count: number };
    const audio = db
      .prepare(
        `SELECT COUNT(*) AS count FROM video_narration_audio a
         JOIN video_projects p ON p.id = a.project_id AND p.owner_id = a.owner_id
         WHERE a.owner_id = ? AND p.deleted_at IS NULL`,
      )
      .get(ownerId) as { count: number };
    const derived = db
      .prepare(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN d.kind = 'thumbnail' THEN 1 ELSE 0 END), 0) AS thumbnails
         FROM video_derived_assets d
         JOIN video_projects p ON p.id = d.project_id AND p.owner_id = d.owner_id
         WHERE d.owner_id = ? AND p.deleted_at IS NULL`,
      )
      .get(ownerId) as { total: number; thumbnails: number };
    return {
      narrationScripts: Number(scripts.count),
      narrationAudio: Number(audio.count),
      derivedAssets: Number(derived.total),
      thumbnails: Number(derived.thumbnails),
    };
  }

  return {
    scripts,
    getScript,
    createScript,
    updateScript,
    deleteScript,
    audioFor,
    findAudioByJob,
    linkAudio,
    derived,
    derivedCounts,
    createDerived,
    selectDerived,
    narrationRequired,
    setNarrationRequired,
    counts,
  };
}

export type VideoProductionRepository = ReturnType<typeof createVideoProductionRepository>;

let singleton: VideoProductionRepository | null = null;

export function getVideoProductionRepository(): VideoProductionRepository {
  singleton ??= createVideoProductionRepository();
  return singleton;
}

export function resetVideoProductionRepositoryForTests(): void {
  singleton = null;
}
