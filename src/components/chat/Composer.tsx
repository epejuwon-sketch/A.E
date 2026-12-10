'use client';

import { useEffect, useRef, useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type { AttachmentSummary } from '@/lib/modules/attachments';

function SendGlyph() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 19V5" />
      <path d="m6 11 6-6 6 6" />
    </svg>
  );
}

function StopGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
      <rect x="2.5" y="2.5" width="9" height="9" rx="1.6" fill="currentColor" />
    </svg>
  );
}

function PaperclipGlyph() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="m21 11.5-8.5 8.5a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7l-9 9a2 2 0 0 1-2.8-2.8l8.3-8.3" />
    </svg>
  );
}

function MicGlyph() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <path d="M12 18v3" />
    </svg>
  );
}

export interface ComposerProps {
  conversationId?: string;
  onSubmit: (content: string, attachments?: AttachmentSummary[]) => Promise<void>;
  onPlan?: (content: string) => Promise<boolean>;
  onStop?: () => void;
  streaming?: boolean;
  status: string;
  placeholder?: string;
  storageKey?: string;
  focusOnMount?: boolean;
  disabled?: boolean;
  value?: string;
  onValueChange?: (value: string) => void;
}

const MAX_ATTACHMENTS = 4;
const MAX_RECORDING_SECONDS = 60;
const ACCEPTED_FILES =
  'image/jpeg,image/png,image/webp,audio/wav,audio/mpeg,audio/ogg,audio/webm,audio/mp4,.txt,.md,.markdown,.csv,.json,.pdf,.docx,.xlsx,.pptx';

function formatSeconds(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function uploadFile(
  conversationId: string,
  file: File | Blob,
  name: string,
): Promise<AttachmentSummary> {
  const form = new FormData();
  form.append('conversationId', conversationId);
  form.append('file', file, name);
  return fetch('/api/attachments', {
    method: 'POST',
    body: form,
    credentials: 'same-origin',
    cache: 'no-store',
  }).then(async (response) => {
    const payload = (await response.json().catch(() => null)) as {
      attachment?: AttachmentSummary;
      error?: { message?: string };
    } | null;
    if (!response.ok || !payload?.attachment) {
      throw new ApiError(
        response.status,
        'attachment_upload_failed',
        payload?.error?.message ?? 'The attachment could not be uploaded.',
      );
    }
    return payload.attachment;
  });
}

export function Composer({
  conversationId,
  onSubmit,
  onPlan,
  status,
  placeholder = 'Message A E',
  storageKey,
  focusOnMount = false,
  disabled = false,
  streaming = false,
  onStop,
  value,
  onValueChange,
}: ComposerProps) {
  const [internalDraft, setInternalDraft] = useState('');
  const draft = value ?? internalDraft;
  const setDraft = (next: string) => {
    if (onValueChange) onValueChange(next);
    else setInternalDraft(next);
  };
  const [pending, setPending] = useState(false);
  const [planPending, setPlanPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<AttachmentSummary[]>([]);
  const [uploadingName, setUploadingName] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [transcribingId, setTranscribingId] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const hydratedRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelRecordingRef = useRef(false);
  const recordingTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (recordingTimerRef.current !== null) window.clearInterval(recordingTimerRef.current);
      cancelRecordingRef.current = true;
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    if (!storageKey) return;

    if (!hydratedRef.current) {
      hydratedRef.current = true;
      try {
        const stored = window.localStorage.getItem(storageKey);
        if (stored) {
          queueMicrotask(() => {
            if (onValueChange) onValueChange(stored);
            else setInternalDraft(stored);
          });
        }
      } catch {
        // Storage can be unavailable in private modes; drafting still works in memory.
      }
      return;
    }

    try {
      if (draft) window.localStorage.setItem(storageKey, draft);
      else window.localStorage.removeItem(storageKey);
    } catch {
      // Ignore storage failures; the draft remains in component state.
    }
  }, [draft, storageKey, onValueChange]);

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, window.innerHeight * 0.4)}px`;
  }, [draft]);

  useEffect(() => {
    if (focusOnMount) textareaRef.current?.focus();
  }, [focusOnMount]);

  const canSend =
    !disabled &&
    !pending &&
    !planPending &&
    !streaming &&
    uploadingName === null &&
    (draft.trim().length > 0 || attachments.length > 0);
  const canPlan =
    Boolean(onPlan) &&
    !disabled &&
    !pending &&
    !planPending &&
    !streaming &&
    draft.trim().length > 0;

  async function submit() {
    if (!canSend) return;
    const content = draft.trim();
    setPending(true);
    setError(null);
    setVoiceNotice(null);
    try {
      await onSubmit(content, attachments.length > 0 ? attachments : undefined);
      setDraft('');
      setAttachments([]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The message could not be saved.');
    } finally {
      setPending(false);
    }
  }

  async function submitPlan() {
    if (!canPlan || !onPlan) return;
    const content = draft.trim();
    setPlanPending(true);
    setError(null);
    try {
      const planned = await onPlan(content);
      if (planned) setDraft('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The plan could not be created.');
    } finally {
      setPlanPending(false);
    }
  }

  async function handleFiles(files: FileList | null): Promise<void> {
    if (!files || files.length === 0 || !conversationId) return;
    setError(null);
    const available = MAX_ATTACHMENTS - attachments.length;
    if (available <= 0) {
      setError(`A message can carry at most ${MAX_ATTACHMENTS} attachments.`);
      return;
    }
    for (const file of Array.from(files).slice(0, available)) {
      setUploadingName(file.name);
      try {
        const uploaded = await uploadFile(conversationId, file, file.name);
        if (!mountedRef.current) return;
        setAttachments((current) => [...current, uploaded].slice(0, MAX_ATTACHMENTS));
      } catch (caught) {
        if (mountedRef.current) {
          setError(
            caught instanceof Error ? caught.message : 'The attachment could not be uploaded.',
          );
        }
      } finally {
        if (mountedRef.current) setUploadingName(null);
      }
    }
  }

  async function removeAttachment(attachment: AttachmentSummary): Promise<void> {
    setError(null);
    setAttachments((current) => current.filter((entry) => entry.id !== attachment.id));
    try {
      await api.delete(`/api/attachments/${attachment.id}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The attachment could not be removed.');
    }
  }

  async function startRecording(): Promise<void> {
    if (recording || disabled || streaming || uploadingName) return;
    setError(null);
    setVoiceNotice(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Voice recording is not available in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
      const mimeType = candidates.find((value) => MediaRecorder.isTypeSupported(value)) ?? '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      cancelRecordingRef.current = false;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        if (recordingTimerRef.current !== null) {
          window.clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
        setRecording(false);
        setRecordingSeconds(0);
        if (cancelRecordingRef.current || chunksRef.current.length === 0) return;
        const type = recorder.mimeType || 'audio/webm';
        const extension = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(chunksRef.current, { type });
        chunksRef.current = [];
        if (!conversationId) {
          setError('Open a conversation before recording.');
          return;
        }
        setUploadingName('voice recording');
        void uploadFile(conversationId, blob, `voice-${Date.now()}.${extension}`)
          .then((uploaded) => {
            if (mountedRef.current) {
              setAttachments((current) => [...current, uploaded].slice(0, MAX_ATTACHMENTS));
              setVoiceNotice(
                'Recording attached. Transcribe it to edit the text, or send the audio as it is.',
              );
            }
          })
          .catch((caught: unknown) => {
            if (mountedRef.current) {
              setError(
                caught instanceof Error ? caught.message : 'The recording could not be uploaded.',
              );
            }
          })
          .finally(() => {
            if (mountedRef.current) setUploadingName(null);
          });
      };
      recorder.start();
      setRecording(true);
      setRecordingSeconds(0);
      const startedAt = Date.now();
      recordingTimerRef.current = window.setInterval(() => {
        const seconds = Math.floor((Date.now() - startedAt) / 1000);
        setRecordingSeconds(seconds);
        if (seconds >= MAX_RECORDING_SECONDS) {
          cancelRecordingRef.current = false;
          recorder.stop();
        }
      }, 250);
    } catch (caught) {
      setError(
        caught instanceof DOMException && caught.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow microphone access in the browser, then try again.'
          : 'The microphone could not be started. Check that another app is not using it.',
      );
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setRecording(false);
    }
  }

  function stopRecording(): void {
    cancelRecordingRef.current = false;
    recorderRef.current?.stop();
  }

  function cancelRecording(): void {
    cancelRecordingRef.current = true;
    recorderRef.current?.stop();
    setRecording(false);
    setRecordingSeconds(0);
  }

  async function transcribe(attachment: AttachmentSummary): Promise<void> {
    setError(null);
    setVoiceNotice(null);
    setTranscribingId(attachment.id);
    try {
      const result = await api.post<{ text: string }>(`/api/attachments/${attachment.id}/analyse`, {
        mode: 'transcribe',
      });
      if (result.text.trim().length === 0) {
        throw new Error('The provider returned an empty transcript. Nothing was inserted.');
      }
      setDraft(draft.trim() ? `${draft.trim()}\n${result.text}` : result.text);
      setVoiceNotice('Transcription ready. Review and edit it before sending.');
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'The recording could not be transcribed.',
      );
    } finally {
      setTranscribingId(null);
    }
  }

  return (
    <div>
      {attachments.length > 0 || uploadingName ? (
        <div className="ae-composer__attachments" aria-label="Attachments">
          {attachments.map((attachment) => (
            <div className="ae-attachment" key={attachment.id}>
              {attachment.kind === 'image' ? (
                <img
                  className="ae-attachment__preview"
                  src={attachment.url}
                  alt={attachment.name}
                  width={52}
                  height={52}
                />
              ) : attachment.kind === 'audio' ? (
                <div className="ae-attachment__audio">
                  <audio
                    controls
                    preload="metadata"
                    src={attachment.url}
                    aria-label={attachment.name}
                  >
                    <track kind="captions" />
                  </audio>
                  <button
                    type="button"
                    className="ae-attachment__action"
                    onClick={() => void transcribe(attachment)}
                    disabled={transcribingId !== null || streaming || disabled}
                  >
                    {transcribingId === attachment.id ? 'Transcribing…' : 'Transcribe'}
                  </button>
                </div>
              ) : (
                <span className="ae-attachment__file" aria-hidden="true">
                  DOC
                </span>
              )}
              <div className="ae-attachment__meta">
                <span className="ae-attachment__name" title={attachment.name}>
                  {attachment.name}
                </span>
                <span className="ae-attachment__state">
                  {attachment.extractionState === 'extracted'
                    ? 'Text extracted'
                    : attachment.extractionState === 'provider_native'
                      ? 'Sent as document'
                      : 'Ready'}
                </span>
              </div>
              <button
                type="button"
                className="ae-attachment__remove"
                onClick={() => void removeAttachment(attachment)}
                aria-label={`Remove ${attachment.name}`}
                disabled={streaming}
              >
                ×
              </button>
            </div>
          ))}
          {uploadingName ? (
            <div className="ae-attachment ae-attachment--uploading" role="status">
              <span className="ae-attachment__spinner" aria-hidden="true" />
              <span className="ae-attachment__name">Uploading {uploadingName}…</span>
            </div>
          ) : null}
        </div>
      ) : null}

      {recording ? (
        <div className="ae-recording" role="status" aria-live="polite">
          <span className="ae-recording__dot" aria-hidden="true" />
          <span>Recording {formatSeconds(recordingSeconds)}</span>
          <span className="ae-recording__hint">
            Stops at {formatSeconds(MAX_RECORDING_SECONDS)}
          </span>
          <button type="button" className="ae-button ae-button--sm" onClick={stopRecording}>
            Stop and attach
          </button>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={cancelRecording}
          >
            Cancel
          </button>
        </div>
      ) : null}

      <form
        className="ae-composer"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <input
          ref={fileInputRef}
          className="ae-visually-hidden"
          type="file"
          accept={ACCEPTED_FILES}
          multiple
          tabIndex={-1}
          onChange={(event) => {
            void handleFiles(event.target.files);
            event.target.value = '';
          }}
        />
        {conversationId ? (
          <>
            <button
              type="button"
              className="ae-composer__icon"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Add image, document or audio"
              disabled={
                disabled ||
                streaming ||
                uploadingName !== null ||
                attachments.length >= MAX_ATTACHMENTS
              }
            >
              <PaperclipGlyph />
            </button>
            <button
              type="button"
              className={`ae-composer__icon ${recording ? 'ae-composer__icon--recording' : ''}`}
              onClick={() => (recording ? stopRecording() : void startRecording())}
              aria-label={recording ? 'Stop recording' : 'Record a voice message'}
              aria-pressed={recording}
              disabled={disabled || streaming || uploadingName !== null}
            >
              <MicGlyph />
            </button>
          </>
        ) : null}
        <label className="ae-visually-hidden" htmlFor="ae-composer">
          Message A E
        </label>
        <textarea
          id="ae-composer"
          ref={textareaRef}
          className="ae-composer__input"
          rows={1}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void submit();
            }
          }}
          placeholder={placeholder}
          aria-describedby="ae-composer-status"
          enterKeyHint="send"
          autoComplete="off"
          autoCapitalize="sentences"
          spellCheck
          disabled={disabled || pending || planPending || streaming}
        />
        {onPlan && !streaming ? (
          <button
            type="button"
            className="ae-composer__plan"
            onClick={() => void submitPlan()}
            disabled={!canPlan}
            aria-label="Create a plan from this request"
            aria-describedby="ae-composer-status"
          >
            Plan
          </button>
        ) : null}
        {streaming ? (
          <button
            type="button"
            className="ae-composer__send ae-composer__send--stop"
            onClick={onStop}
            aria-label="Stop generating"
            aria-describedby="ae-composer-status"
          >
            <StopGlyph />
          </button>
        ) : (
          <button
            type="submit"
            className="ae-composer__send"
            disabled={!canSend}
            aria-label="Send message"
            aria-describedby="ae-composer-status"
          >
            <SendGlyph />
          </button>
        )}
      </form>
      <div className="ae-composer__meta">
        <span className="ae-composer__notice" id="ae-composer-status" aria-live="polite">
          {error
            ? error
            : voiceNotice
              ? voiceNotice
              : streaming
                ? 'Gemini is replying…'
                : planPending
                  ? 'Planning…'
                  : pending
                    ? 'Sending…'
                    : uploadingName
                      ? 'Uploading attachment…'
                      : recording
                        ? 'Recording audio locally…'
                        : transcribingId
                          ? 'Transcribing audio with Gemini…'
                          : status}
        </span>
        <span className="ae-composer__hint">
          {streaming ? (
            'Stop to cancel'
          ) : (
            <>
              <span className="ae-kbd">Enter</span> to send
            </>
          )}
        </span>
      </div>
    </div>
  );
}
