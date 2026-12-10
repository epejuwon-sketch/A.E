'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import { stashPendingMessage } from '@/lib/client/pending-message';
import type {
  VideoAssistMode,
  VideoAssistResult,
  VideoOutlineScene,
  VideoProjectDetail,
  VideoStudioStatus,
} from '@/lib/modules/video/types';

export function VideoAssistantPanel({
  project,
  status,
  sceneCount,
  onApplyOutline,
  onAddTitle,
}: {
  project: VideoProjectDetail;
  status: VideoStudioStatus;
  sceneCount: number;
  onApplyOutline: (outline: VideoOutlineScene[]) => void;
  onAddTitle: (text: string) => void;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<VideoAssistMode>('outline');
  const [brief, setBrief] = useState(project.brief);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<VideoAssistResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const usable = status.assistant.provider.usable;

  async function generate() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await api.post<{ result: VideoAssistResult }>(
        `/api/video-studio/projects/${project.id}/assist`,
        { mode, brief: brief.trim() || undefined },
      );
      setResult(response.result);
      setConfirmReplace(false);
      setNotice(
        response.result.mode === 'outline'
          ? 'Storyboard draft ready. Nothing has been added to the timeline yet.'
          : 'Draft ready. It has not been added to the timeline.',
      );
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The video assistant could not respond.',
      );
    } finally {
      setBusy(false);
    }
  }

  function applyOutline() {
    if (!result?.outline) return;
    if (sceneCount > 0 && !confirmReplace) {
      setConfirmReplace(true);
      setNotice('Press apply again to replace the existing scene track with this draft.');
      return;
    }
    const scenes = result.outline;
    onApplyOutline(scenes);
    setConfirmReplace(false);
    setNotice('Draft applied to the unsaved timeline. Save to create a new version.');
  }

  async function copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice('Copied.');
    } catch {
      setError('This browser did not permit clipboard access.');
    }
  }

  function continueInChat() {
    const lines = [
      `Help me refine the video project “${project.name}”.`,
      `Canvas ${project.width}×${project.height} at ${project.fps} fps.`,
      `Saved duration ${project.durationSeconds.toFixed(1)}s across ${project.sceneCount} scenes.`,
      `Project brief: ${project.brief || '(none)'}`,
    ];
    if (result?.outline) {
      lines.push(
        '',
        'Draft scene outline:',
        ...result.outline.map(
          (scene, index) =>
            `${index + 1}. ${scene.title} (${scene.durationSeconds}s) — ${scene.description} Visual: ${scene.visualDirection}`,
        ),
      );
    } else if (result?.text) {
      lines.push('', 'Draft:', result.text);
    }
    stashPendingMessage({ conversationId: project.conversationId, content: lines.join('\n') });
    router.push(`/chat/${project.conversationId}`);
  }

  return (
    <section className="ae-video-assistant ae-card" aria-label="Video assistant">
      <div className="ae-section__head">
        <div>
          <p className="ae-eyebrow">Drafting</p>
          <h3 className="ae-section__title">Video assistant</h3>
          <p className="ae-muted">
            Gemini drafts structure and copy. Every draft stays editable and is not media
            generation.
          </p>
        </div>
        <span className={`ae-pill ae-pill--${usable ? 'positive' : 'neutral'}`}>
          {status.assistant.provider.displayName} · {status.assistant.provider.state}
        </span>
      </div>

      <p className="ae-muted ae-text-xs">{status.assistant.detail}</p>

      <div className="ae-video-assistant__modes" role="group" aria-label="Draft type">
        {(
          [
            ['outline', 'Storyboard'],
            ['titles', 'Titles'],
            ['narration', 'Narration'],
            ['narration_plan', 'Narration plan'],
            ['production', 'Production review'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`ae-button ae-button--sm ${mode === value ? 'ae-button--primary' : 'ae-button--quiet'}`}
            onClick={() => {
              setMode(value);
              setResult(null);
              setConfirmReplace(false);
              setNotice(null);
            }}
            aria-pressed={mode === value}
          >
            {label}
          </button>
        ))}
      </div>

      <label className="ae-field">
        <span>Direction for this draft</span>
        <textarea
          rows={3}
          maxLength={4000}
          value={brief}
          onChange={(event) => setBrief(event.target.value)}
          placeholder={project.brief || 'Optional scene, tone or copy direction'}
        />
      </label>

      <div className="ae-inline">
        <button
          type="button"
          className="ae-button ae-button--primary"
          onClick={() => void generate()}
          disabled={!usable || busy}
          title={usable ? undefined : status.assistant.detail}
        >
          {busy ? 'Drafting…' : 'Generate draft'}
        </button>
        <button type="button" className="ae-button ae-button--quiet" onClick={continueInChat}>
          Continue in Chat
        </button>
      </div>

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

      {result?.outline ? (
        <div className="ae-video-assistant__result">
          <div className="ae-section__head">
            <h4 className="ae-section__title">Draft scenes</h4>
            <span className="ae-muted ae-text-xs">
              {result.provider} · {result.model}
            </span>
          </div>
          <ol className="ae-video-assistant__scenes">
            {result.outline.map((scene, index) => (
              <li key={`${scene.title}-${index}`}>
                <div>
                  <strong>{scene.title}</strong>
                  <span className="ae-muted ae-text-xs">{scene.durationSeconds}s</span>
                </div>
                <p>{scene.description}</p>
                <p className="ae-muted ae-text-xs">{scene.visualDirection}</p>
              </li>
            ))}
          </ol>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--primary"
            onClick={applyOutline}
          >
            {sceneCount > 0 && !confirmReplace
              ? 'Apply draft to scenes'
              : 'Replace scenes with draft'}
          </button>
          {confirmReplace ? (
            <p className="ae-video-alert ae-video-alert--warning">
              This replaces the scene track in the unsaved draft. Saved versions are unchanged.
            </p>
          ) : null}
        </div>
      ) : null}

      {result?.narrationPlan ? (
        <div className="ae-video-assistant__result">
          <div className="ae-section__head">
            <h4 className="ae-section__title">Narration plan</h4>
            <span className="ae-muted ae-text-xs">
              {result.provider} · {result.model}
            </span>
          </div>
          <ol className="ae-video-assistant__scenes">
            {result.narrationPlan.map((scene, index) => (
              <li key={`${scene.sceneTitle}-${index}`}>
                <div>
                  <strong>{scene.sceneTitle}</strong>
                  <span className="ae-muted ae-text-xs">{scene.durationSeconds}s</span>
                </div>
                <p>{scene.text}</p>
              </li>
            ))}
          </ol>
          <div className="ae-inline">
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() =>
                void copyText(
                  result.narrationPlan
                    ?.map((scene) => `${scene.sceneTitle}\n${scene.text}`)
                    .join('\n\n') ?? '',
                )
              }
            >
              Copy plan
            </button>
          </div>
          <p className="ae-muted ae-text-xs">
            This is editable text. Nothing was recorded, generated or attached to the timeline.
          </p>
        </div>
      ) : null}

      {result?.production ? (
        <div className="ae-video-assistant__result">
          <div className="ae-section__head">
            <h4 className="ae-section__title">Production review</h4>
            <span className="ae-muted ae-text-xs">
              {result.provider} · {result.model}
            </span>
          </div>
          <p>{result.production.summary}</p>
          <ul className="ae-video-export__limits">
            {result.production.checklist.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          {result.production.thumbnailMoments.length > 0 ? (
            <p className="ae-muted ae-text-xs">
              Suggested thumbnail moments:{' '}
              {result.production.thumbnailMoments
                .map((entry) => `${entry.sceneTitle} at ${entry.timeSeconds}s`)
                .join(' · ')}
            </p>
          ) : null}
          {result.production.recommendedPresetId ? (
            <p className="ae-muted ae-text-xs">
              Suggested export preset: {result.production.recommendedPresetId}. Verify it against
              the project canvas before recording.
            </p>
          ) : null}
          <p className="ae-muted ae-text-xs">
            The assistant did not inspect image pixels. Limitations:{' '}
            {result.production.limitations.join(' ')}
          </p>
        </div>
      ) : null}

      {result?.text ? (
        <div className="ae-video-assistant__result">
          <div className="ae-section__head">
            <h4 className="ae-section__title">
              {result.mode === 'titles' ? 'Title options' : 'Narration draft'}
            </h4>
            <span className="ae-muted ae-text-xs">
              {result.provider} · {result.model}
            </span>
          </div>
          <pre className="ae-video-assistant__text">{result.text}</pre>
          <div className="ae-inline">
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => void copyText(result.text ?? '')}
            >
              Copy
            </button>
            {result.mode === 'titles' ? (
              <button
                type="button"
                className="ae-button ae-button--sm ae-button--quiet"
                onClick={() => onAddTitle(result.text ?? '')}
              >
                Add as title clip
              </button>
            ) : null}
          </div>
          <p className="ae-muted ae-text-xs">
            Narration is text only. No voice or audio was generated.
          </p>
        </div>
      ) : null}
    </section>
  );
}
