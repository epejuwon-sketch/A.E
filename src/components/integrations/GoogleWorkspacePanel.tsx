'use client';

import { useEffect, useMemo, useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type {
  DriveFile,
  DriveSearchResult,
  FormSummary,
  SheetValues,
  WorkspaceStatus,
} from '@/lib/modules/google-workspace';
import type { JobRecord } from '@/lib/modules/jobs/types';

type CreateKind = 'docs' | 'sheets' | 'slides' | 'forms';
type PendingJob = JobRecord;

const CREATE_LABELS: Record<CreateKind, string> = {
  docs: 'Google Doc',
  sheets: 'Google Sheet',
  slides: 'Google Slides',
  forms: 'Google Form',
};

const JOB_LABELS: Record<string, string> = {
  queued: 'Queued',
  awaiting_approval: 'Awaiting approval',
  running: 'Running',
  retry_waiting: 'Retry scheduled',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
  expired: 'Expired',
  paused: 'Paused',
};

function mimeLabel(mimeType: string): string {
  if (mimeType === 'application/vnd.google-apps.document') return 'Doc';
  if (mimeType === 'application/vnd.google-apps.spreadsheet') return 'Sheet';
  if (mimeType === 'application/vnd.google-apps.presentation') return 'Slides';
  if (mimeType === 'application/vnd.google-apps.form') return 'Form';
  if (mimeType === 'application/vnd.google-apps.folder') return 'Folder';
  return mimeType.split('/').at(-1) ?? 'File';
}

function resourceUrl(job: JobRecord): string | null {
  const result =
    typeof job.result === 'object' && job.result !== null
      ? (job.result as Record<string, unknown>)
      : {};
  return typeof result.resourceUrl === 'string' ? result.resourceUrl : null;
}

function jobOutput(job: JobRecord): string {
  if (typeof job.resultSummary === 'string' && job.resultSummary.trim()) return job.resultSummary;
  if (typeof job.lastErrorDetail === 'string' && job.lastErrorDetail.trim()) {
    return job.lastErrorDetail;
  }
  return job.status === 'awaiting_approval'
    ? 'This external change is waiting for your approval.'
    : 'No provider detail yet.';
}

function parseSlides(
  value: string,
  title: string,
): {
  slides: { title: string; bullets?: string[] }[];
} {
  const lines = value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return { slides: [{ title }] };
  return {
    slides: lines.slice(0, 30).map((line) => {
      const [slideTitle, ...bullets] = line.split('|').map((part) => part.trim());
      return {
        title: slideTitle || title,
        ...(bullets.filter(Boolean).length > 0
          ? { bullets: bullets.filter(Boolean).slice(0, 12) }
          : {}),
      };
    }),
  };
}

type FormQuestionInput = {
  title: string;
  type: 'short_answer' | 'paragraph' | 'multiple_choice' | 'checkbox' | 'dropdown';
  required?: boolean;
  options?: string[];
};

function parseQuestions(value: string): FormQuestionInput[] {
  const aliases: Record<string, FormQuestionInput['type']> = {
    text: 'short_answer',
    short: 'short_answer',
    short_answer: 'short_answer',
    paragraph: 'paragraph',
    long: 'paragraph',
    radio: 'multiple_choice',
    multiple_choice: 'multiple_choice',
    checkbox: 'checkbox',
    dropdown: 'dropdown',
  };
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 50)
    .map((line) => {
      const [questionTitle, rawType, rawOptions] = line.split('|').map((part) => part.trim());
      const type = aliases[(rawType ?? 'short_answer').toLowerCase()] ?? 'short_answer';
      const options = rawOptions
        ? rawOptions
            .split(',')
            .map((option) => option.trim())
            .filter(Boolean)
            .slice(0, 100)
        : undefined;
      return {
        title: questionTitle || 'Question',
        type,
        ...(options && options.length > 1 ? { options } : {}),
      };
    });
}

export function GoogleWorkspacePanel({
  initialStatus,
  initialJobs,
}: {
  initialStatus: WorkspaceStatus;
  initialJobs: JobRecord[];
}) {
  const [status, setStatus] = useState(initialStatus);
  const [jobs, setJobs] = useState<PendingJob[]>(initialJobs);
  const [query, setQuery] = useState('');
  const [files, setFiles] = useState<DriveFile[]>([]);
  const [nextToken, setNextToken] = useState<string | null>(null);
  const [kind, setKind] = useState<CreateKind>('docs');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [outline, setOutline] = useState('');
  const [questions, setQuestions] = useState('');
  const [sheetId, setSheetId] = useState('');
  const [sheetRange, setSheetRange] = useState('A1:E20');
  const [sheetValues, setSheetValues] = useState<SheetValues | null>(null);
  const [formId, setFormId] = useState('');
  const [formSummary, setFormSummary] = useState<FormSummary | null>(null);
  const [uploadParent, setUploadParent] = useState('');
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const waiting = useMemo(
    () =>
      jobs.some((job) =>
        ['queued', 'awaiting_approval', 'running', 'retry_waiting', 'paused'].includes(job.status),
      ),
    [jobs],
  );

  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => {
      void refreshJobs();
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [waiting]);

  async function refreshStatus(): Promise<void> {
    const result = await api.get<{ status: WorkspaceStatus }>('/api/workspace/status');
    setStatus(result.status);
  }

  async function refreshJobs(): Promise<void> {
    try {
      const result = await api.get<{ jobs: JobRecord[] }>('/api/workspace/jobs?limit=20');
      setJobs(result.jobs);
    } catch {
      // The visible job list remains the last confirmed server state.
    }
  }

  async function verify(): Promise<void> {
    if (pending) return;
    setPending('verify');
    setError(null);
    setMessage(null);
    try {
      const result = await api.post<{ result: { verified: number; details: string[] } }>(
        '/api/workspace/verify',
        {},
      );
      setMessage(
        result.result.details.length > 0
          ? result.result.details.join(' ')
          : 'No Workspace service could be verified.',
      );
      await refreshStatus();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Verification could not run.');
    } finally {
      setPending(null);
    }
  }

  async function search(next?: string): Promise<void> {
    if (pending) return;
    setPending('search');
    setError(null);
    try {
      const params = new URLSearchParams({ pageSize: '20' });
      if (query.trim()) params.set('nameContains', query.trim());
      if (next) params.set('pageToken', next);
      const result = await api.get<{ result: DriveSearchResult }>(
        `/api/workspace/drive/files?${params.toString()}`,
      );
      setFiles(result.result.files);
      setNextToken(result.result.nextPageToken);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Drive search failed.');
    } finally {
      setPending(null);
    }
  }

  async function create(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (pending) return;
    if (!title.trim()) {
      setError('A title is required.');
      return;
    }
    setPending('create');
    setError(null);
    setMessage(null);
    let operation = '';
    let input: Record<string, unknown> = {};
    try {
      if (kind === 'docs') {
        operation = 'google.docs.create';
        input = { title: title.trim(), ...(body.trim() ? { body } : {}) };
      } else if (kind === 'sheets') {
        operation = 'google.sheets.update';
        input = { action: 'create', title: title.trim() };
      } else if (kind === 'slides') {
        operation = 'google.slides.create';
        input = { title: title.trim(), ...parseSlides(outline, title.trim()) };
      } else {
        operation = 'google.forms.create';
        const parsed = parseQuestions(questions);
        if (parsed.length === 0) {
          throw new ApiError(422, 'validation_error', 'Add at least one form question.');
        }
        input = { title: title.trim(), questions: parsed };
      }
      const result = await api.post<{ job: JobRecord }>('/api/workspace/jobs', {
        operation,
        input,
        idempotencyKey: `workspace:${crypto.randomUUID()}`,
      });
      setJobs((current) => [result.job, ...current.filter((job) => job.id !== result.job.id)]);
      setMessage(
        result.job.status === 'awaiting_approval'
          ? 'Created the operation. Approve it below before A E changes Google.'
          : 'Operation queued. A E will report the provider result below.',
      );
      setTitle('');
      setBody('');
      setOutline('');
      setQuestions('');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The operation could not be created.');
    } finally {
      setPending(null);
    }
  }

  async function upload(event: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || pending) return;
    if (file.size > 5_000_000) {
      setError('The application upload limit is 5 MB.');
      return;
    }
    setPending('upload');
    setUploading(true);
    setError(null);
    setMessage(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = '';
      for (let index = 0; index < bytes.length; index += 1) {
        binary += String.fromCharCode(bytes[index]!);
      }
      const result = await api.post<{ job: JobRecord }>('/api/workspace/jobs', {
        operation: 'google.drive.upload',
        input: {
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          ...(uploadParent.trim() ? { parentId: uploadParent.trim() } : {}),
          contentBase64: btoa(binary),
        },
        idempotencyKey: `workspace:upload:${crypto.randomUUID()}`,
      });
      setJobs((current) => [result.job, ...current.filter((job) => job.id !== result.job.id)]);
      setMessage(
        result.job.status === 'awaiting_approval'
          ? 'Upload prepared. Approve the durable job below to send the file to Drive.'
          : 'Upload queued. A E will verify the provider record below.',
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The upload could not be prepared.');
    } finally {
      setUploading(false);
      setPending(null);
    }
  }

  async function decide(job: PendingJob, action: 'approve' | 'reject'): Promise<void> {
    if (pending) return;
    setPending(job.id);
    setError(null);
    try {
      await api.post(`/api/jobs/${job.id}/actions`, {
        action,
        reason: action === 'reject' ? 'Owner declined the Google Workspace operation.' : undefined,
      });
      await refreshJobs();
      setMessage(action === 'approve' ? 'Approved. The job worker may now run it.' : 'Rejected.');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The decision could not be saved.');
    } finally {
      setPending(null);
    }
  }

  async function reconcileIndex(): Promise<void> {
    if (pending) return;
    setPending('reconcile');
    setError(null);
    setMessage(null);
    try {
      const result = await api.post<{ result: { checked: number; removed: number } }>(
        '/api/workspace/index/reconcile',
        {},
      );
      setMessage(
        `Checked ${result.result.checked} indexed Drive source(s); removed ${result.result.removed} stale index record(s).`,
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Index reconciliation failed.');
    } finally {
      setPending(null);
    }
  }

  async function indexFile(file: DriveFile): Promise<void> {
    if (pending) return;
    setPending(`index:${file.id}`);
    setError(null);
    setMessage(null);
    try {
      const result = await api.post<{ result: { status: string; chunks: number; detail: string } }>(
        '/api/workspace/index',
        { fileId: file.id },
      );
      setMessage(`${file.name}: ${result.result.detail} (${result.result.chunks} chunks).`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The source could not be indexed.');
    } finally {
      setPending(null);
    }
  }

  async function loadSheet(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (pending || !sheetId.trim()) return;
    setPending('sheet');
    setError(null);
    try {
      const params = new URLSearchParams({ range: sheetRange.trim() || 'A1:E20' });
      const result = await api.get<{ values: SheetValues }>(
        `/api/workspace/sheets/${encodeURIComponent(sheetId.trim())}?${params.toString()}`,
      );
      setSheetValues(result.values);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The sheet could not be read.');
    } finally {
      setPending(null);
    }
  }

  async function loadForm(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (pending || !formId.trim()) return;
    setPending('form');
    setError(null);
    try {
      const result = await api.get<{ summary: FormSummary }>(
        `/api/workspace/forms/${encodeURIComponent(formId.trim())}/responses?summarize=true`,
      );
      setFormSummary(result.summary);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Form responses could not be read.');
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="ae-workspace" id="workspace">
      <div className="ae-card ae-workspace__intro">
        <div>
          <span className="ae-eyebrow">Operational Workspace</span>
          <h2 className="ae-card__title" style={{ marginTop: 'var(--ae-space-2)' }}>
            Google Workspace
          </h2>
          <p className="ae-card__body">
            Search Drive, create and update Docs, Sheets, Slides and Forms, and read responses.
            External changes use durable jobs with exact owner approval and provider verification.
          </p>
          {status.legacyDrive.present ? (
            <p className="ae-fineprint">
              A legacy Drive connection is present and retained. Unified Workspace search requires
              reconnecting Google with the Drive scope; A E does not silently use the narrower
              legacy token for owner-wide search.
            </p>
          ) : null}
        </div>
        <div className="ae-inline">
          <span
            className={`ae-pill ${
              status.account.connected ? 'ae-pill--positive' : 'ae-pill--warning'
            }`}
          >
            {status.account.connected
              ? (status.account.email ?? 'Google connected')
              : 'Google not connected'}
          </span>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={() => void verify()}
            disabled={pending !== null}
          >
            {pending === 'verify' ? 'Verifying…' : 'Verify APIs'}
          </button>
        </div>
      </div>

      {message ? <p className="ae-form-success">{message}</p> : null}
      {error ? (
        <p className="ae-form-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="ae-workspace__services">
        {status.services.map((service) => (
          <div className="ae-workspace__service" key={service.id}>
            <div className="ae-workspace__service-head">
              <strong>{service.name}</strong>
              <span
                className={`ae-pill ${
                  service.runtimeAvailability === 'ready'
                    ? service.verified
                      ? 'ae-pill--positive'
                      : 'ae-pill--warning'
                    : 'ae-pill--neutral'
                }`}
              >
                {service.runtimeAvailability === 'ready'
                  ? service.verified
                    ? 'Verified'
                    : 'Ready, unverified'
                  : 'Blocked'}
              </span>
            </div>
            <p className="ae-google__note">{service.detail}</p>
            {service.missingScopes.length > 0 ? (
              <p className="ae-fineprint">Missing scopes: {service.missingScopes.join(', ')}</p>
            ) : null}
          </div>
        ))}
      </div>

      <div className="ae-workspace__grid">
        <section className="ae-card ae-workspace__panel" aria-labelledby="workspace-drive">
          <h3 className="ae-card__title" id="workspace-drive">
            Find a Drive file
          </h3>
          <form
            className="ae-workspace__form"
            onSubmit={(event) => {
              event.preventDefault();
              void search();
            }}
          >
            <label className="ae-field">
              <span className="ae-field__label">Filename contains</span>
              <input
                className="ae-input"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="funding, proposal, CARAVAN"
                maxLength={300}
              />
            </label>
            <button className="ae-button ae-button--sm" type="submit" disabled={pending !== null}>
              {pending === 'search' ? 'Searching…' : 'Search Drive'}
            </button>
          </form>
          {files.length > 0 ? (
            <ul className="ae-workspace__files">
              {files.map((file) => (
                <li key={file.id}>
                  <div>
                    <strong>{file.name}</strong>
                    <span className="ae-fineprint">
                      {mimeLabel(file.mimeType)} ·{' '}
                      {file.modifiedTime?.slice(0, 10) ?? 'unknown date'}
                    </span>
                  </div>
                  <div className="ae-inline">
                    {file.webViewLink ? (
                      <a
                        className="ae-button ae-button--sm ae-button--quiet"
                        href={file.webViewLink}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open
                      </a>
                    ) : null}
                    {file.mimeType !== 'application/vnd.google-apps.folder' ? (
                      <button
                        type="button"
                        className="ae-button ae-button--sm ae-button--quiet"
                        onClick={() => void indexFile(file)}
                        disabled={pending !== null}
                      >
                        Index
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ae-fineprint">No file list has been loaded yet.</p>
          )}
          <div className="ae-inline">
            {nextToken ? (
              <button
                type="button"
                className="ae-button ae-button--sm ae-button--quiet"
                onClick={() => void search(nextToken)}
                disabled={pending !== null}
              >
                More results
              </button>
            ) : null}
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => void reconcileIndex()}
              disabled={pending !== null}
            >
              {pending === 'reconcile' ? 'Reconciling…' : 'Reconcile index'}
            </button>
          </div>
        </section>

        <section className="ae-card ae-workspace__panel" aria-labelledby="workspace-create">
          <h3 className="ae-card__title" id="workspace-create">
            Create in Workspace
          </h3>
          <form className="ae-workspace__form" onSubmit={(event) => void create(event)}>
            <label className="ae-field">
              <span className="ae-field__label">Type</span>
              <select
                className="ae-input"
                value={kind}
                onChange={(event) => setKind(event.target.value as CreateKind)}
              >
                {Object.entries(CREATE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="ae-field">
              <span className="ae-field__label">Title</span>
              <input
                className="ae-input"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={200}
                required
              />
            </label>
            {kind === 'docs' ? (
              <label className="ae-field">
                <span className="ae-field__label">Body</span>
                <textarea
                  className="ae-textarea"
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                  rows={5}
                  maxLength={100_000}
                />
              </label>
            ) : null}
            {kind === 'slides' ? (
              <label className="ae-field">
                <span className="ae-field__label">
                  Slides (one per line: Title | bullet | bullet)
                </span>
                <textarea
                  className="ae-textarea"
                  value={outline}
                  onChange={(event) => setOutline(event.target.value)}
                  rows={5}
                  maxLength={20_000}
                />
              </label>
            ) : null}
            {kind === 'forms' ? (
              <label className="ae-field">
                <span className="ae-field__label">
                  Questions (Question | type | option, option)
                </span>
                <textarea
                  className="ae-textarea"
                  value={questions}
                  onChange={(event) => setQuestions(event.target.value)}
                  rows={5}
                  maxLength={20_000}
                  placeholder="What is your name? | short_answer&#10;Choose a focus | multiple_choice | Funding, Research"
                />
              </label>
            ) : null}
            <button className="ae-button ae-button--sm" type="submit" disabled={pending !== null}>
              {pending === 'create' ? 'Creating…' : `Create ${CREATE_LABELS[kind]}`}
            </button>
          </form>
          <div className="ae-workspace__upload">
            <span className="ae-field__label">Upload a file to Drive</span>
            <input
              className="ae-input"
              value={uploadParent}
              onChange={(event) => setUploadParent(event.target.value)}
              placeholder="Optional destination folder ID"
              maxLength={300}
              aria-label="Optional destination folder ID"
            />
            <label className="ae-button ae-button--sm ae-button--quiet ae-workspace__file-button">
              {uploading ? 'Preparing…' : 'Choose file'}
              <input
                type="file"
                onChange={(event) => void upload(event)}
                disabled={pending !== null}
                hidden
              />
            </label>
            <p className="ae-fineprint">
              Maximum 5 MB. The prepared upload remains unapproved until you approve the job below.
            </p>
          </div>
        </section>
      </div>

      <div className="ae-workspace__grid">
        <details className="ae-card ae-workspace__panel">
          <summary>Read a sheet range</summary>
          <form className="ae-workspace__form" onSubmit={(event) => void loadSheet(event)}>
            <label className="ae-field">
              <span className="ae-field__label">Spreadsheet ID</span>
              <input
                className="ae-input"
                value={sheetId}
                onChange={(event) => setSheetId(event.target.value)}
                maxLength={300}
                required
              />
            </label>
            <label className="ae-field">
              <span className="ae-field__label">Range</span>
              <input
                className="ae-input"
                value={sheetRange}
                onChange={(event) => setSheetRange(event.target.value)}
                maxLength={200}
              />
            </label>
            <button className="ae-button ae-button--sm" type="submit" disabled={pending !== null}>
              {pending === 'sheet' ? 'Reading…' : 'Read values'}
            </button>
          </form>
          {sheetValues ? (
            <pre className="ae-workspace__result">
              {sheetValues.values
                .slice(0, 20)
                .map((row) => row.join(' | '))
                .join('\n') || 'The requested range is empty.'}
            </pre>
          ) : null}
        </details>

        <details className="ae-card ae-workspace__panel">
          <summary>Summarise form responses</summary>
          <form className="ae-workspace__form" onSubmit={(event) => void loadForm(event)}>
            <label className="ae-field">
              <span className="ae-field__label">Form ID</span>
              <input
                className="ae-input"
                value={formId}
                onChange={(event) => setFormId(event.target.value)}
                maxLength={300}
                required
              />
            </label>
            <button className="ae-button ae-button--sm" type="submit" disabled={pending !== null}>
              {pending === 'form' ? 'Reading…' : 'Summarise responses'}
            </button>
          </form>
          {formSummary ? (
            <div className="ae-workspace__result">
              <strong>{formSummary.title}</strong>
              <p className="ae-fineprint">{formSummary.responseCount} response(s).</p>
              <ul>
                {formSummary.questions.map((question) => (
                  <li key={question.questionId}>
                    {question.title}: {question.answered} answered, {question.unanswered} unanswered
                    {question.choiceCounts
                      ? ` (${Object.entries(question.choiceCounts)
                          .map(([value, count]) => `${value}: ${count}`)
                          .join(', ')})`
                      : ''}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </details>
      </div>

      <section className="ae-card ae-workspace__panel" aria-labelledby="workspace-operations">
        <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
          <h3 className="ae-card__title" id="workspace-operations">
            Workspace operations
          </h3>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={() => void refreshJobs()}
          >
            Refresh
          </button>
        </div>
        {jobs.length === 0 ? (
          <p className="ae-fineprint">No Google Workspace jobs have run yet.</p>
        ) : (
          <ul className="ae-workspace__jobs">
            {jobs.map((job) => {
              const link = resourceUrl(job);
              return (
                <li key={job.id} className="ae-workspace__job">
                  <div>
                    <strong>{job.title}</strong>
                    <p className="ae-fineprint">{jobOutput(job)}</p>
                    {link ? (
                      <a href={link} target="_blank" rel="noreferrer" className="ae-link">
                        Open in Google
                      </a>
                    ) : null}
                  </div>
                  <div className="ae-workspace__job-side">
                    <span
                      className={`ae-pill ${
                        job.status === 'completed'
                          ? 'ae-pill--positive'
                          : job.status === 'failed'
                            ? 'ae-pill--warning'
                            : 'ae-pill--neutral'
                      }`}
                    >
                      {JOB_LABELS[job.status] ?? job.status}
                    </span>
                    {job.status === 'awaiting_approval' ? (
                      <div className="ae-inline">
                        <button
                          type="button"
                          className="ae-button ae-button--sm"
                          onClick={() => void decide(job, 'approve')}
                          disabled={pending !== null}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="ae-button ae-button--sm ae-button--quiet"
                          onClick={() => void decide(job, 'reject')}
                          disabled={pending !== null}
                        >
                          Reject
                        </button>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
