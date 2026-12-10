'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import { stashPendingMessage } from '@/lib/client/pending-message';
import {
  addClip,
  makeImageClip,
  makeTextClip,
  sceneClips,
  sceneDuration,
  sceneTrack,
} from '@/lib/modules/video/editor';
import { timelineDuration } from '@/lib/modules/video/motion';
import { videoTimelineSchema } from '@/lib/modules/video/schema';
import type { MediaListResult } from '@/lib/modules/multimodal';
import type { StudioProjectListResult } from '@/lib/modules/studio/types';
import type {
  VideoOutlineScene,
  VideoProjectDetail,
  VideoStudioStatus,
  VideoTimelineDocument,
} from '@/lib/modules/video/types';

import { ClipInspector } from './ClipInspector';
import { ExportPanel } from './ExportPanel';
import { MediaPanel } from './MediaPanel';
import { NarrationPanel } from './NarrationPanel';
import { ProjectSettingsPanel } from './ProjectSettingsPanel';
import { StoryboardPanel } from './StoryboardPanel';
import { TimelineEditor } from './TimelineEditor';
import { VideoAssistantPanel } from './VideoAssistantPanel';
import { VideoPreview } from './VideoPreview';
import { VersionsPanel } from './VersionsPanel';

type Tab = 'storyboard' | 'media' | 'narration' | 'versions' | 'export' | 'assistant' | 'project';

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function firstLine(value: string): string {
  return (
    value
      .split('\n')
      .map((line) => line.replace(/^[\s#*\-\d.]+/, '').trim())
      .find((line) => line.length > 0) ?? 'New title'
  ).slice(0, 500);
}

export function VideoWorkspace({
  initial,
  status,
  studioProjects,
  availableMedia,
}: {
  initial: VideoProjectDetail;
  status: VideoStudioStatus;
  studioProjects: StudioProjectListResult;
  availableMedia: MediaListResult;
}) {
  const router = useRouter();
  const [project, setProject] = useState(initial);
  const [timeline, setTimeline] = useState(initial.timeline);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<Tab>('storyboard');
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selected =
    timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === selectedClipId) ??
    null;
  const duration = timelineDuration(timeline);
  const scenes = sceneClips(timeline);

  function adoptProject(next: VideoProjectDetail) {
    setProject(next);
  }

  function changeTimeline(next: VideoTimelineDocument) {
    setTimeline(next);
    setDirty(true);
    setNotice(null);
    const nextDuration = timelineDuration(next);
    if (time > nextDuration) setTime(nextDuration);
  }

  const save = useCallback(async () => {
    if (!dirty || saving) return;
    setSaving(true);
    setError(null);
    const parsed = videoTimelineSchema.safeParse(timeline);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setError(
        issue
          ? `${issue.path.join('.') || 'Timeline'}: ${issue.message}`
          : 'The timeline is invalid.',
      );
      setSaving(false);
      return;
    }
    try {
      const response = await api.patch<{ project: VideoProjectDetail }>(
        `/api/video-studio/projects/${project.id}`,
        { timeline: parsed.data, expectedVersion: project.currentVersion },
      );
      setProject(response.project);
      setTimeline(response.project.timeline);
      setDirty(false);
      setSelectedClipId(null);
      setTime((current) => Math.min(current, timelineDuration(response.project.timeline)));
      setNotice(`Saved as version ${response.project.currentVersion}.`);
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The timeline version could not be saved.',
      );
    } finally {
      setSaving(false);
    }
  }, [dirty, saving, timeline, project.id, project.currentVersion, router]);

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = 'The video timeline has unsaved changes.';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [save]);

  async function restore(version: number) {
    if (dirty) {
      setError('Save or discard the current draft before restoring a version.');
      return;
    }
    setRestoring(true);
    setError(null);
    try {
      const response = await api.post<{ project: VideoProjectDetail }>(
        `/api/video-studio/projects/${project.id}/versions`,
        { version },
      );
      setProject(response.project);
      setTimeline(response.project.timeline);
      setSelectedClipId(null);
      setTime(0);
      setNotice(`Version ${version} restored as version ${response.project.currentVersion}.`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The version could not be restored.');
    } finally {
      setRestoring(false);
    }
  }

  function addBlankScene() {
    const track = sceneTrack(timeline);
    if (!track) return;
    const start = sceneDuration(timeline);
    changeTimeline(
      addClip(
        timeline,
        track.id,
        makeImageClip({ assetId: null, start, duration: 4, title: 'New scene' }),
      ),
    );
    setTime(start);
    setTab('storyboard');
  }

  function addTitle(value = 'New title') {
    const track = timeline.tracks.find((entry) => entry.kind === 'text');
    if (!track) {
      setError('This timeline has no title track.');
      return;
    }
    const start = Math.min(time, Math.max(0, duration));
    changeTimeline(
      addClip(timeline, track.id, makeTextClip({ text: firstLine(value), start, duration: 3 })),
    );
    setTab('storyboard');
  }

  function applyOutline(outline: VideoOutlineScene[]) {
    const track = sceneTrack(timeline);
    if (!track) {
      setError('This timeline has no scene track.');
      return;
    }
    let cursor = 0;
    const clips = outline.map((scene) => {
      const clip = makeImageClip({
        assetId: null,
        start: cursor,
        duration: Math.max(0.2, scene.durationSeconds),
        title: scene.title,
        description: scene.description,
      });
      cursor += clip.duration;
      return clip;
    });
    changeTimeline({
      ...timeline,
      tracks: timeline.tracks.map((entry) => (entry.id === track.id ? { ...entry, clips } : entry)),
    });
    setTime(0);
  }

  function continueInChat() {
    const content = [
      `Help me improve the video project “${project.name}”.`,
      `Canvas ${project.width}×${project.height} at ${project.fps} fps.`,
      `Saved version ${project.currentVersion} runs ${project.durationSeconds.toFixed(1)}s with ${project.sceneCount} scenes.`,
      `Brief: ${project.brief || '(none)'}`,
      '',
      'The video media and timeline bytes are not sent here automatically. Ask me for the details you need.',
    ].join('\n');
    stashPendingMessage({ conversationId: project.conversationId, content });
    router.push(`/chat/${project.conversationId}`);
  }

  function discardDraft() {
    setTimeline(project.timeline);
    setDirty(false);
    setSelectedClipId(null);
    setTime(0);
    setNotice(`Restored the saved version ${project.currentVersion}.`);
    setError(null);
  }

  const tabs: Array<{ id: Tab; label: string; count?: number }> = [
    { id: 'storyboard', label: 'Storyboard', count: scenes.length },
    { id: 'media', label: 'Media', count: project.assets.length },
    { id: 'narration', label: 'Narration', count: project.narration.length },
    { id: 'versions', label: 'Versions', count: project.versions.length },
    { id: 'export', label: 'Export', count: project.exports.length },
    { id: 'assistant', label: 'Assistant' },
    { id: 'project', label: 'Project' },
  ];

  return (
    <div className="ae-video-workspace">
      <header className="ae-video-workspace__hero">
        <div>
          <Link href="/video-studio" className="ae-button ae-button--sm ae-button--quiet">
            Back to Video Studio
          </Link>
          <p className="ae-eyebrow">Video project · owner only</p>
          <h1 className="ae-video-workspace__title">{project.name}</h1>
          <p className="ae-muted">
            {project.description || 'No description yet.'} Version {project.currentVersion} ·{' '}
            {dirty ? 'unsaved changes' : 'saved'} · {project.status}
          </p>
          <div className="ae-inline">
            <span className="ae-pill ae-pill--neutral">
              {project.width}×{project.height}
            </span>
            <span className="ae-pill ae-pill--neutral">{project.fps} fps</span>
            <span className="ae-pill ae-pill--neutral">{formatDuration(duration)}</span>
            <span className={`ae-pill ae-pill--${dirty ? 'warning' : 'positive'}`}>
              {dirty ? 'draft not saved' : `version ${project.currentVersion}`}
            </span>
          </div>
        </div>
        <div className="ae-video-workspace__actions">
          <button
            type="button"
            className="ae-button ae-button--primary"
            onClick={() => void save()}
            disabled={!dirty || saving}
          >
            {saving ? 'Saving…' : 'Save version'}
          </button>
          <button
            type="button"
            className="ae-button ae-button--quiet"
            onClick={discardDraft}
            disabled={!dirty || saving}
          >
            Discard draft
          </button>
          <button type="button" className="ae-button ae-button--quiet" onClick={continueInChat}>
            Continue in Chat
          </button>
        </div>
      </header>

      {project.status === 'archived' ? (
        <p className="ae-video-alert ae-video-alert--warning">
          This project is archived. It remains editable, but it is hidden from the active library.
        </p>
      ) : null}
      {error ? (
        <p className="ae-video-alert ae-video-alert--danger" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="ae-video-alert" role="status">
          {notice}
        </p>
      ) : null}

      <div className="ae-video-workspace__stage">
        <VideoPreview
          timeline={timeline}
          time={time}
          playing={playing}
          onTimeChange={setTime}
          onPlayingChange={setPlaying}
        />
        <ClipInspector
          timeline={timeline}
          clip={selected}
          onChange={changeTimeline}
          onSelect={setSelectedClipId}
        />
      </div>

      <div className="ae-video-workspace__toolbar">
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--quiet"
          onClick={addBlankScene}
        >
          Add scene at end
        </button>
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--quiet"
          onClick={() => addTitle()}
        >
          Add title at playhead
        </button>
        <span className="ae-muted ae-text-xs">
          {timeline.tracks.reduce((sum, track) => sum + track.clips.length, 0)} clips ·{' '}
          {timeline.tracks.length} tracks · timeline limit {status.upload.maxProjectSeconds}s
        </span>
      </div>

      <TimelineEditor
        timeline={timeline}
        time={time}
        selectedClipId={selectedClipId}
        onSelect={setSelectedClipId}
        onChange={changeTimeline}
        onSeek={(next) => {
          setPlaying(false);
          setTime(Math.max(0, Math.min(next, duration)));
        }}
      />

      <nav className="ae-video-tabs" aria-label="Video workspace sections">
        {tabs.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={`ae-video-tabs__button ${tab === entry.id ? 'is-active' : ''}`}
            onClick={() => setTab(entry.id)}
            aria-current={tab === entry.id ? 'page' : undefined}
          >
            {entry.label}
            {entry.count !== undefined ? <span>{entry.count}</span> : null}
          </button>
        ))}
      </nav>

      {tab === 'storyboard' ? (
        <StoryboardPanel
          timeline={timeline}
          assets={project.assets}
          onChange={changeTimeline}
          onSelect={setSelectedClipId}
          onSeek={(next) => {
            setPlaying(false);
            setTime(next);
          }}
        />
      ) : null}

      {tab === 'media' ? (
        <MediaPanel
          project={project}
          assets={project.assets}
          availableMedia={availableMedia}
          timeline={timeline}
          time={time}
          status={status}
          onProjectChange={adoptProject}
          onChangeTimeline={changeTimeline}
        />
      ) : null}

      <div hidden={tab !== 'narration'}>
        <NarrationPanel
          project={project}
          assets={project.assets}
          status={status}
          onProjectChange={adoptProject}
        />
      </div>

      {tab === 'versions' ? (
        <VersionsPanel project={project} busy={restoring || dirty} onRestore={restore} />
      ) : null}

      <div hidden={tab !== 'assistant'}>
        <VideoAssistantPanel
          project={project}
          status={status}
          sceneCount={scenes.length}
          onApplyOutline={applyOutline}
          onAddTitle={addTitle}
        />
      </div>

      <div hidden={tab !== 'export'}>
        <ExportPanel
          project={project}
          status={status}
          dirty={dirty}
          onProjectChange={adoptProject}
        />
      </div>

      {tab === 'project' ? (
        <ProjectSettingsPanel
          project={project}
          studioProjects={studioProjects}
          onProjectChange={adoptProject}
          onDeleted={() => {
            router.push('/video-studio');
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}
