'use client';

import { useEffect, useRef, useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type {
  VideoNarrationScript,
  VideoProjectAsset,
  VideoProjectDetail,
  VideoStudioStatus,
} from '@/lib/modules/video/types';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function scenes(project: VideoProjectDetail): Array<{ id: string; title: string }> {
  return project.timeline.tracks
    .flatMap((track) => track.clips)
    .filter((clip) => clip.type === 'image' || clip.type === 'video')
    .sort((left, right) => left.start - right.start)
    .map((clip) => ({ id: clip.id, title: clip.scene.title || 'Untitled scene' }));
}

export function NarrationPanel({
  project,
  assets,
  status,
  onProjectChange,
}: {
  project: VideoProjectDetail;
  assets: VideoProjectAsset[];
  status: VideoStudioStatus;
  onProjectChange: (project: VideoProjectDetail) => void;
}) {
  const [title, setTitle] = useState('Narration');
  const [sceneId, setSceneId] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [voices, setVoices] = useState<Record<string, string>>({});
  const [language, setLanguage] = useState('');
  const [audioAssetId, setAudioAssetId] = useState('');
  const [importScriptId, setImportScriptId] = useState('');
  const [jobId, setJobId] = useState<string | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const sceneOptions = scenes(project);
  const audioAssets = assets.filter((entry) => entry.asset.kind === 'audio');
  const speechAvailable = typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(
    () => () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    },
    [],
  );

  async function refresh(): Promise<VideoProjectDetail | null> {
    const response = await api.get<{ project: VideoProjectDetail }>(
      `/api/video-studio/projects/${project.id}`,
    );
    onProjectChange(response.project);
    return response.project;
  }

  async function createScript() {
    setBusy('create');
    setError(null);
    setNotice(null);
    try {
      const response = await api.post<{ script: VideoNarrationScript }>(
        `/api/video-studio/projects/${project.id}/narration`,
        {
          title: title.trim() || 'Narration',
          body,
          sceneClipId: sceneId || null,
          source: 'owner',
        },
      );
      onProjectChange({
        ...project,
        narration: [...project.narration, response.script],
        narrationCount: project.narrationCount + 1,
      });
      setBody('');
      setNotice('Narration draft created. Save or accept it when it is ready.');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The narration draft was not saved.');
    } finally {
      setBusy(null);
    }
  }

  async function save(script: VideoNarrationScript, nextStatus?: 'draft' | 'accepted') {
    const bodyValue = drafts[script.id] ?? script.versions[0]?.body ?? '';
    setBusy(script.id);
    setError(null);
    setNotice(null);
    try {
      const response = await api.patch<{ project: VideoProjectDetail }>(
        `/api/video-studio/projects/${project.id}/narration/${script.id}`,
        {
          ...(nextStatus ? { status: nextStatus } : {}),
          body: bodyValue,
        },
      );
      onProjectChange(response.project);
      setNotice(
        nextStatus === 'accepted'
          ? 'Narration accepted. Server speech can now be generated when it is configured.'
          : `Narration saved as version ${response.project.narration.find((entry) => entry.id === script.id)?.currentVersion ?? ''}. Accept it again before generating audio.`,
      );
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The narration version was not saved.',
      );
    } finally {
      setBusy(null);
    }
  }

  async function remove(script: VideoNarrationScript) {
    setBusy(script.id);
    setError(null);
    try {
      await api.delete(`/api/video-studio/projects/${project.id}/narration/${script.id}`);
      const next = await refresh();
      if (next) setNotice('Narration script deleted. Stored audio attachments are retained.');
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The narration script was not deleted.',
      );
    } finally {
      setBusy(null);
    }
  }

  async function generate(script: VideoNarrationScript) {
    const voice = voices[script.id] ?? status.narration.voices[0];
    if (!voice) {
      setError('No speech voice is available from the configured model.');
      return;
    }
    setBusy(script.id);
    setError(null);
    setNotice(null);
    setJobId(null);
    try {
      const response = await api.post<{ job: { id: string }; deduplicated: boolean }>(
        `/api/video-studio/projects/${project.id}/narration/${script.id}/generate`,
        { voice, ...(language ? { language } : {}) },
      );
      setJobId(response.job.id);
      setNotice(
        response.deduplicated
          ? `Job ${response.job.id} was already queued for this exact script version.`
          : `Speech job ${response.job.id} queued. Waiting for a validated WAV artifact…`,
      );
      const before = script.audio.length;
      for (let attempt = 0; attempt < 12; attempt += 1) {
        await sleep(2_500);
        const next = await refresh();
        const updated = next?.narration.find((entry) => entry.id === script.id);
        if (updated && updated.audio.length > before) {
          setNotice('Narration audio was generated, validated and attached.');
          return;
        }
        const job = await api
          .get<{ job: { status: string; error?: { message?: string } | null } }>(
            `/api/jobs/${response.job.id}`,
          )
          .catch(() => null);
        if (job && (job.job.status === 'failed' || job.job.status === 'cancelled')) {
          throw new Error(job.job.error?.message ?? 'The speech job did not complete.');
        }
      }
      setNotice(
        'The speech job is still running. Refresh this project later; no audio has been claimed yet.',
      );
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : 'Narration audio generation failed.',
      );
    } finally {
      setBusy(null);
    }
  }

  async function importAudio() {
    if (!audioAssetId) {
      setError('Choose an audio asset from this project.');
      return;
    }
    setBusy('import');
    setError(null);
    setNotice(null);
    try {
      const response = await api.post<{ project: VideoProjectDetail }>(
        `/api/video-studio/projects/${project.id}/narration/import`,
        {
          attachmentId: audioAssetId,
          ...(importScriptId ? { scriptId: importScriptId } : {}),
        },
      );
      onProjectChange(response.project);
      setAudioAssetId('');
      setNotice('Audio linked as imported narration. No generation was claimed.');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The audio was not imported.');
    } finally {
      setBusy(null);
    }
  }

  function preview(script: VideoNarrationScript) {
    setError(null);
    const text = drafts[script.id] ?? script.versions[0]?.body ?? '';
    if (!text.trim()) {
      setError('Write narration before previewing it.');
      return;
    }
    if (!('speechSynthesis' in window)) {
      setError('This device does not expose browser speech synthesis.');
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    if (language) utterance.lang = language;
    utterance.onend = () => (utteranceRef.current = null);
    utteranceRef.current = utterance;
    window.speechSynthesis.speak(utterance);
    setNotice('Previewing with the device speech engine. This creates no audio file.');
  }

  return (
    <section className="ae-video-narration" aria-label="Narration">
      <div className="ae-section__head">
        <div>
          <p className="ae-eyebrow">Voice</p>
          <h3 className="ae-section__title">Narration</h3>
          <p className="ae-muted">
            Write and version scripts, preview them with device speech, import real audio or request
            Gemini speech only when it is configured.
          </p>
        </div>
        <span
          className={`ae-pill ae-pill--${
            status.narration.serverSpeech === 'verified'
              ? 'positive'
              : status.narration.serverSpeech === 'unavailable'
                ? 'warning'
                : 'neutral'
          }`}
        >
          server speech: {status.narration.serverSpeech.replaceAll('_', ' ')}
        </span>
      </div>

      <p className="ae-muted ae-text-xs">{status.narration.detail}</p>
      {!speechAvailable ? (
        <p className="ae-video-alert ae-video-alert--warning">
          Browser speech is not available on this device. Scripts and imported audio still work.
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
      {jobId ? <p className="ae-muted ae-text-xs">Current speech job: {jobId}</p> : null}

      <div className="ae-video-narration__composer">
        <label className="ae-field">
          <span>Script title</span>
          <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} />
        </label>
        <label className="ae-field">
          <span>Scene</span>
          <select value={sceneId} onChange={(event) => setSceneId(event.target.value)}>
            <option value="">Whole video / unassigned</option>
            {sceneOptions.map((scene) => (
              <option key={scene.id} value={scene.id}>
                {scene.title}
              </option>
            ))}
          </select>
        </label>
        <label className="ae-field ae-field--wide">
          <span>Script</span>
          <textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            rows={5}
            maxLength={12_000}
            placeholder="Write narration for this scene…"
          />
        </label>
        <button
          type="button"
          className="ae-button ae-button--primary"
          onClick={() => void createScript()}
          disabled={busy !== null}
        >
          {busy === 'create' ? 'Creating…' : 'Create draft'}
        </button>
      </div>

      <div className="ae-video-narration__speech">
        <label className="ae-field">
          <span>Language</span>
          <select value={language} onChange={(event) => setLanguage(event.target.value)}>
            <option value="">Provider default language</option>
            {status.narration.languages.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </label>
        <span className="ae-muted ae-text-xs">
          Voices come from the configured TTS model.{' '}
          {status.narration.voices.length
            ? status.narration.voices.join(', ')
            : 'None are advertised until GEMINI_TTS_MODEL is configured.'}
        </span>
      </div>

      {project.narration.length === 0 ? (
        <div className="ae-empty">
          <p className="ae-empty__title">No narration scripts yet.</p>
          <p className="ae-muted">
            Create a draft, use the Assistant narration plan, or import an existing audio file.
          </p>
        </div>
      ) : (
        <ul className="ae-video-narration__list">
          {project.narration.map((script) => {
            const current = script.versions[0];
            const scene = sceneOptions.find((entry) => entry.id === script.sceneClipId);
            return (
              <li key={script.id} className="ae-video-narration__card">
                <div className="ae-video-narration__card-head">
                  <div>
                    <strong>{script.title}</strong>
                    <span className="ae-muted ae-text-xs">
                      {scene?.title ?? 'Whole video'} · {script.status} · version{' '}
                      {script.currentVersion} · ~{Math.round(script.estimatedSeconds)}s
                    </span>
                  </div>
                  <span
                    className={`ae-pill ae-pill--${
                      script.status === 'accepted' ? 'positive' : 'neutral'
                    }`}
                  >
                    {script.status}
                  </span>
                </div>
                <textarea
                  value={drafts[script.id] ?? current?.body ?? ''}
                  onChange={(event) =>
                    setDrafts((value) => ({ ...value, [script.id]: event.target.value }))
                  }
                  rows={5}
                  maxLength={12_000}
                />
                <div className="ae-inline">
                  <button
                    type="button"
                    className="ae-button ae-button--sm ae-button--quiet"
                    onClick={() => void save(script)}
                    disabled={busy !== null}
                  >
                    Save version
                  </button>
                  <button
                    type="button"
                    className="ae-button ae-button--sm ae-button--primary"
                    onClick={() => void save(script, 'accepted')}
                    disabled={busy !== null || script.status === 'accepted'}
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    className="ae-button ae-button--sm ae-button--quiet"
                    onClick={() => preview(script)}
                  >
                    Preview with device speech
                  </button>
                  {status.narration.voices.length > 0 ? (
                    <label className="ae-field ae-field--inline">
                      <span>Voice</span>
                      <select
                        value={voices[script.id] ?? status.narration.voices[0]}
                        onChange={(event) =>
                          setVoices((value) => ({ ...value, [script.id]: event.target.value }))
                        }
                      >
                        {status.narration.voices.map((voice) => (
                          <option key={voice} value={voice}>
                            {voice}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  <button
                    type="button"
                    className="ae-button ae-button--sm ae-button--quiet"
                    onClick={() => void generate(script)}
                    disabled={
                      busy !== null ||
                      script.status !== 'accepted' ||
                      status.narration.serverSpeech === 'unavailable'
                    }
                    title={status.narration.detail}
                  >
                    {busy === script.id ? 'Generating…' : 'Generate Gemini audio'}
                  </button>
                  <button
                    type="button"
                    className="ae-button ae-button--sm ae-button--quiet"
                    onClick={() => void remove(script)}
                    disabled={busy !== null}
                  >
                    Delete
                  </button>
                </div>
                {script.audio.length > 0 ? (
                  <ul className="ae-video-narration__audio">
                    {script.audio.map((audio) => (
                      <li key={audio.id}>
                        <span className="ae-muted ae-text-xs">
                          {audio.kind} · {audio.format} ·{' '}
                          {audio.durationSeconds
                            ? `${audio.durationSeconds.toFixed(1)}s`
                            : 'duration unknown'}
                          {audio.voice ? ` · ${audio.voice}` : ''}
                        </span>
                        <audio src={audio.url} controls preload="metadata">
                          <track kind="captions" />
                        </audio>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="ae-muted ae-text-xs">
                    No audio linked to this script. Generated audio appears only after a validated
                    artifact is stored.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {project.narrationAudio.some((audio) => !audio.scriptId) ? (
        <div className="ae-video-narration__import">
          <h4 className="ae-section__title">Unassigned narration audio</h4>
          <p className="ae-muted ae-text-xs">
            Imported audio that is not yet attached to a script. Attach it by importing again with a
            script selected.
          </p>
          <ul className="ae-video-narration__audio">
            {project.narrationAudio
              .filter((audio) => !audio.scriptId)
              .map((audio) => (
                <li key={audio.id}>
                  <span className="ae-muted ae-text-xs">
                    {audio.kind} · {audio.format}
                    {audio.durationSeconds ? ` · ${audio.durationSeconds.toFixed(1)}s` : ''}
                  </span>
                  <audio src={audio.url} controls preload="metadata">
                    <track kind="captions" />
                  </audio>
                </li>
              ))}
          </ul>
        </div>
      ) : null}

      <div className="ae-video-narration__import">
        <h4 className="ae-section__title">Import existing audio</h4>
        <p className="ae-muted ae-text-xs">
          Link a real project audio asset as imported narration. A E does not pretend it was
          generated.
        </p>
        <div className="ae-inline">
          <label className="ae-field">
            <span>Audio asset</span>
            <select value={audioAssetId} onChange={(event) => setAudioAssetId(event.target.value)}>
              <option value="">Choose audio…</option>
              {audioAssets.map((entry) => (
                <option key={entry.asset.id} value={entry.asset.id}>
                  {entry.asset.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ae-field">
            <span>Attach to script</span>
            <select
              value={importScriptId}
              onChange={(event) => setImportScriptId(event.target.value)}
            >
              <option value="">Unassigned</option>
              {project.narration.map((script) => (
                <option key={script.id} value={script.id}>
                  {script.title}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={() => void importAudio()}
            disabled={busy !== null || !audioAssetId}
          >
            Import narration audio
          </button>
        </div>
        {audioAssets.length === 0 ? (
          <p className="ae-muted ae-text-xs">
            Upload audio in the Media tab first, then return here to attach it.
          </p>
        ) : null}
      </div>

      <div className="ae-video-export__limits">
        <h4 className="ae-section__title">Honest speech limits</h4>
        <ul>
          {status.narration.limitations.map((limit) => (
            <li key={limit}>{limit}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
