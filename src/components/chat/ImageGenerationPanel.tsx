'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import type { AttachmentSummary } from '@/lib/modules/attachments';
import type { JobDetail } from '@/lib/modules/jobs';
import type { MediaAssetSummary, MultimodalStatus } from '@/lib/modules/multimodal';

function terminalStatus(status: JobDetail['status']): boolean {
  return ['completed', 'failed', 'cancelled', 'expired', 'blocked'].includes(status);
}

function jobOutput(job: JobDetail | null): MediaAssetSummary[] {
  if (!job || typeof job.result !== 'object' || job.result === null) return [];
  const result = job.result as { assets?: unknown };
  return Array.isArray(result.assets) ? (result.assets as MediaAssetSummary[]) : [];
}

export function ImageGenerationPanel({
  conversationId,
  onComplete,
}: {
  conversationId: string;
  onComplete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [readiness, setReadiness] = useState<MultimodalStatus | null>(null);
  const [readinessError, setReadinessError] = useState<string | null>(null);
  const [images, setImages] = useState<AttachmentSummary[]>([]);
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [numberOfImages, setNumberOfImages] = useState(1);
  const [sourceAttachmentId, setSourceAttachmentId] = useState('');
  const [job, setJob] = useState<JobDetail | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const loadReadiness = useCallback(async () => {
    try {
      const response = await api.get<{ status: MultimodalStatus }>('/api/multimodal/status');
      setReadiness(response.status);
      setReadinessError(null);
      if (!response.status.imageGeneration.aspectRatios.includes(aspectRatio)) {
        setAspectRatio(response.status.imageGeneration.aspectRatios[0] ?? '1:1');
      }
    } catch (caught) {
      setReadinessError(
        caught instanceof ApiError ? caught.message : 'Multimodal status could not be loaded.',
      );
    }
  }, [aspectRatio]);

  const loadImages = useCallback(async () => {
    try {
      const response = await api.get<{ items: AttachmentSummary[] }>(
        `/api/attachments?conversationId=${encodeURIComponent(conversationId)}`,
      );
      setImages(response.items.filter((attachment) => attachment.kind === 'image'));
    } catch {
      setImages([]);
    }
  }, [conversationId]);

  useEffect(() => {
    if (!open || readiness) return;
    queueMicrotask(() => {
      void loadReadiness();
      void loadImages();
    });
  }, [open, readiness, loadReadiness, loadImages]);

  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const check = async () => {
      if (cancelled) return;
      try {
        const response = await api.get<{ job: JobDetail }>(`/api/jobs/${jobId}`);
        if (cancelled) return;
        setJob(response.job);
        if (terminalStatus(response.job.status)) {
          if (response.job.status === 'completed') {
            setNotice(response.job.resultSummary ?? 'Image generated.');
            setError(null);
            onCompleteRef.current();
            void loadImages();
          } else {
            setError(
              response.job.lastErrorDetail ??
                response.job.resultSummary ??
                `Image job ended as ${response.job.status}.`,
            );
          }
          return;
        }
        timer = setTimeout(() => void check(), 2_000);
      } catch (caught) {
        if (!cancelled) {
          setError(
            caught instanceof ApiError ? caught.message : 'Image progress could not be read.',
          );
          timer = setTimeout(() => void check(), 4_000);
        }
      }
    };

    void check();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [jobId, loadImages]);

  async function submit() {
    if (!readiness?.imageGeneration.available) {
      setError(
        readiness?.imageGeneration.detail ??
          'Image generation is not available until the configured provider is ready.',
      );
      return;
    }
    if (prompt.trim().length === 0) {
      setError('Describe the image or the change you want.');
      return;
    }
    setError(null);
    setNotice(null);
    setJob(null);
    setJobId(null);
    try {
      const response = await api.post<{ job: JobDetail; deduplicated: boolean }>(
        '/api/multimodal/images',
        {
          conversationId,
          prompt: prompt.trim(),
          aspectRatio,
          numberOfImages: sourceAttachmentId ? 1 : numberOfImages,
          ...(sourceAttachmentId ? { sourceAttachmentId } : {}),
          clientRequestId: crypto.randomUUID(),
        },
      );
      setJob(response.job);
      setJobId(response.job.id);
      setNotice(
        response.deduplicated
          ? 'This request already exists. Showing the existing job.'
          : 'Image request queued with the background worker.',
      );
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The image request could not be queued.',
      );
    }
  }

  async function cancel() {
    if (!jobId) return;
    try {
      const response = await api.post<{ job: JobDetail }>(`/api/jobs/${jobId}/actions`, {
        action: 'cancel',
      });
      setJob(response.job);
      setNotice('Cancellation requested. Provider work may finish before it can be stopped.');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The job could not be cancelled.');
    }
  }

  const editingAvailable = Boolean(
    readiness?.imageGeneration.available && readiness.imageGeneration.editModel,
  );

  async function uploadSource(file: File | null) {
    if (!file) return;
    if (!editingAvailable) {
      setError(
        'Image editing is unavailable until an edit-capable Gemini image model is configured.',
      );
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.set('conversationId', conversationId);
      form.set('file', file);
      const response = await fetch('/api/attachments', { method: 'POST', body: form });
      const payload = (await response.json()) as {
        attachment?: AttachmentSummary;
        error?: { message?: string };
      };
      if (!response.ok || !payload.attachment) {
        throw new Error(payload.error?.message ?? 'The source image could not be uploaded.');
      }
      const attachment = payload.attachment;
      if (attachment.kind !== 'image') throw new Error('Choose an image file.');
      setImages((current) => [attachment, ...current]);
      setSourceAttachmentId(attachment.id);
      setNotice('Source image uploaded. Describe the edit.');
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'The source image could not be uploaded.',
      );
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  function toggleStudio() {
    if (open) {
      setReadiness(null);
      setReadinessError(null);
    }
    setOpen((current) => !current);
  }

  const status = job?.status;
  const output = jobOutput(job);
  const busy = Boolean(jobId && (!job || !terminalStatus(job.status)));
  const editing = Boolean(sourceAttachmentId);

  return (
    <section className="ae-image-studio" aria-label="Image studio">
      <div className="ae-image-studio__head">
        <div>
          <h2 className="ae-image-studio__title">Create an image</h2>
          <p className="ae-fineprint">
            Real provider output only. The image appears in this conversation and in your media
            library after the file exists.
          </p>
        </div>
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--quiet"
          aria-expanded={open}
          onClick={toggleStudio}
        >
          {open ? 'Close' : 'Open image studio'}
        </button>
      </div>

      {open ? (
        <div className="ae-image-studio__body">
          {readinessError ? (
            <p className="ae-form-error" role="alert">
              {readinessError}
            </p>
          ) : null}
          {readiness ? (
            <div className="ae-inline">
              <StatusPill
                tone={
                  readiness.imageGeneration.available
                    ? readiness.imageGeneration.state === 'verified'
                      ? 'positive'
                      : 'warning'
                    : 'neutral'
                }
              >
                {readiness.imageGeneration.state.replaceAll('_', ' ')}
              </StatusPill>
              <span className="ae-fineprint">{readiness.imageGeneration.detail}</span>
            </div>
          ) : (
            <p className="ae-fineprint">Loading image readiness…</p>
          )}

          <div className="ae-form__grid">
            <label className="ae-field">
              <span>{editing ? 'Describe the change' : 'Describe the image'}</span>
              <textarea
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                maxLength={2_000}
                rows={3}
                placeholder={
                  editing
                    ? 'Change the background to a soft charcoal studio…'
                    : 'A minimal black glass desk illuminated by one soft silver light…'
                }
              />
            </label>

            <label className="ae-field">
              <span>Aspect ratio</span>
              <select
                value={aspectRatio}
                onChange={(event) => setAspectRatio(event.target.value)}
                disabled={busy}
              >
                {(readiness?.imageGeneration.aspectRatios ?? ['1:1']).map((ratio) => (
                  <option key={ratio} value={ratio}>
                    {ratio}
                  </option>
                ))}
              </select>
            </label>

            <label className="ae-field">
              <span>Outputs</span>
              <select
                value={editing ? 1 : numberOfImages}
                onChange={(event) => setNumberOfImages(Number(event.target.value))}
                disabled={editing || busy}
              >
                {Array.from(
                  { length: readiness?.imageGeneration.maxOutputs ?? 1 },
                  (_, index) => index + 1,
                ).map((count) => (
                  <option key={count} value={count}>
                    {count} image{count === 1 ? '' : 's'}
                  </option>
                ))}
              </select>
            </label>

            <label className="ae-field">
              <span>Source image</span>
              <select
                value={sourceAttachmentId}
                onChange={(event) => setSourceAttachmentId(event.target.value)}
                disabled={busy || !editingAvailable}
              >
                <option value="">Generate a new image</option>
                {images.map((image) => (
                  <option key={image.id} value={image.id}>
                    Edit {image.name}
                  </option>
                ))}
              </select>
              {readiness && !readiness.imageGeneration.editModel ? (
                <span className="ae-fineprint">
                  Editing stays unavailable until GEMINI_IMAGE_EDIT_MODEL names an edit-capable
                  model.
                </span>
              ) : null}
            </label>

            <div className="ae-field">
              <span>Upload a source image</span>
              <div className="ae-inline">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(event) => void uploadSource(event.target.files?.[0] ?? null)}
                  disabled={busy || uploading || !editingAvailable}
                  aria-label="Upload a source image to edit"
                />
                {uploading ? <span className="ae-fineprint">Uploading…</span> : null}
              </div>
            </div>
          </div>

          <div className="ae-inline">
            <button
              type="button"
              className="ae-button ae-button--sm"
              onClick={() => void submit()}
              disabled={busy || !readiness?.imageGeneration.available}
            >
              {busy ? 'Working…' : editing ? 'Edit image' : 'Generate image'}
            </button>
            {busy ? (
              <button
                type="button"
                className="ae-button ae-button--sm ae-button--quiet"
                onClick={() => void cancel()}
              >
                Cancel job
              </button>
            ) : null}
            <Link href="/media" className="ae-button ae-button--sm ae-button--quiet">
              Media library
            </Link>
          </div>

          {status ? (
            <p className="ae-fineprint" role="status" aria-live="polite">
              Job status: {status.replaceAll('_', ' ')}
              {job?.resultSummary ? ` · ${job.resultSummary}` : ''}
            </p>
          ) : null}
          {notice ? (
            <p className="ae-form-success" role="status">
              {notice}
            </p>
          ) : null}
          {error ? (
            <p className="ae-form-error" role="alert">
              {error}
            </p>
          ) : null}
          {output.length > 0 ? (
            <div className="ae-image-studio__output">
              {output.map((asset) => (
                <figure key={asset.id}>
                  <a href={asset.url} target="_blank" rel="noreferrer">
                    <img src={asset.url} alt={asset.name} loading="lazy" />
                  </a>
                  <figcaption className="ae-fineprint">
                    {asset.provider}/{asset.model} · version {asset.version}
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
