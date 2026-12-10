'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

import { MarkdownMessage } from '@/components/chat/MarkdownMessage';
import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import type {
  ResearchDetail,
  ResearchStatus,
  ResearchTaskConversion,
  ResearchVersionComparison,
} from '@/lib/modules/research';

function statusTone(status: ResearchStatus): 'neutral' | 'positive' | 'warning' | 'danger' {
  if (status === 'completed') return 'positive';
  if (status === 'needs_review' || status === 'blocked') return 'warning';
  if (status === 'failed') return 'danger';
  return 'neutral';
}

function formatDate(value: string | null): string {
  if (!value) return 'not recorded';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function sourceHref(url: string | null): string | null {
  if (!url) return null;
  if (url.startsWith('/')) return url;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

function toneForFinding(status: string): 'neutral' | 'positive' | 'warning' | 'danger' {
  if (status === 'corroborated') return 'positive';
  if (status === 'conflicting') return 'warning';
  if (status === 'insufficient') return 'danger';
  return 'neutral';
}

export function ResearchDetailView({ initialResearch }: { initialResearch: ResearchDetail }) {
  const router = useRouter();
  const [research, setResearch] = useState(initialResearch);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(initialResearch.title);
  const [objectiveDraft, setObjectiveDraft] = useState(initialResearch.objective);
  const [questionsDraft, setQuestionsDraft] = useState(
    initialResearch.questions.map((question) => question.question).join('\n'),
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(
    initialResearch.latestReport?.id ?? null,
  );
  const [comparison, setComparison] = useState<ResearchVersionComparison | null>(null);
  const [comparing, setComparing] = useState(false);
  const [taskConversion, setTaskConversion] = useState<ResearchTaskConversion | null>(null);

  const running = research.status === 'running';
  const selectedReport = useMemo(
    () =>
      research.reports.find((report) => report.id === selectedReportId) ?? research.latestReport,
    [research.latestReport, research.reports, selectedReportId],
  );

  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      void (async () => {
        try {
          const result = await api.get<{ research: ResearchDetail }>(
            `/api/research/${research.id}`,
          );
          if (!cancelled && result.research) {
            setResearch(result.research);
            if (result.research.latestReport) setSelectedReportId(result.research.latestReport.id);
          }
        } catch {
          // Polling failures leave the last known state visible; the next poll retries.
        }
      })();
    }, 1_200);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [research.id, running]);

  async function createTasks() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ conversion: ResearchTaskConversion }>(
        `/api/research/${research.id}/tasks`,
      );
      setTaskConversion(result.conversion);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The tasks could not be created.');
    } finally {
      setBusy(false);
    }
  }

  async function action(path: string, method: 'post' | 'delete' = 'post') {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (method === 'delete') {
        await api.delete(`/api/research/${research.id}`);
        router.push('/research');
        router.refresh();
        return;
      }
      const result = await api.post<{ research: ResearchDetail }>(
        `/api/research/${research.id}/${path}`,
      );
      if (path === 'continue' || path === 'refresh') {
        router.push(`/research/${result.research.id}`);
        router.refresh();
        return;
      }
      setResearch(result.research);
      if (result.research.latestReport) setSelectedReportId(result.research.latestReport.id);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The research action failed.');
    } finally {
      setBusy(false);
    }
  }

  async function savePlan() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const questions = questionsDraft
        .split('\n')
        .map((question) => question.trim())
        .filter(Boolean)
        .map((question) => ({ question }));
      const result = await api.patch<{ research: ResearchDetail }>(`/api/research/${research.id}`, {
        title: titleDraft.trim() || undefined,
        objective: objectiveDraft.trim(),
        ...(questions.length > 0 ? { questions } : {}),
      });
      setResearch(result.research);
      setEditing(false);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The plan could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  async function compareVersions() {
    if (comparing || research.reports.length < 2) return;
    setComparing(true);
    setError(null);
    try {
      const result = await api.get<{ comparison: ResearchVersionComparison }>(
        `/api/research/${research.id}/compare`,
      );
      setComparison(result.comparison);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The versions could not be compared.');
    } finally {
      setComparing(false);
    }
  }

  const canStart = ['planned', 'needs_review', 'blocked', 'failed', 'cancelled', 'paused'].includes(
    research.status,
  );
  const canFollowUp = ['completed', 'needs_review', 'blocked'].includes(research.status);
  const canEdit = ['draft', 'planned', 'needs_review', 'blocked', 'failed', 'cancelled'].includes(
    research.status,
  );

  return (
    <div className="ae-page ae-research ae-research-detail">
      <div className="ae-page__inner">
        <header className="ae-page-header ae-research-detail__header">
          <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
            <Link href="/research" className="ae-button ae-button--sm ae-button--quiet">
              Back to research
            </Link>
            <StatusPill tone={statusTone(research.status)}>
              {research.status.replaceAll('_', ' ')}
            </StatusPill>
          </div>
          <h1 className="ae-title">{research.title}</h1>
          <p className="ae-lede">{research.objective}</p>
          <div className="ae-research__meta">
            <span>{research.researchType.replaceAll('_', ' ')}</span>
            <span>{research.mode === 'internal' ? 'internal knowledge only' : 'hybrid'}</span>
            <span>Stage: {research.stage.replaceAll('_', ' ')}</span>
            <span>Updated {formatDate(research.updatedAt)}</span>
            {research.parentResearchId ? (
              <Link href={`/research/${research.parentResearchId}`}>Parent investigation</Link>
            ) : null}
          </div>
        </header>

        {research.errorDetail ? (
          <p className="ae-notice" role="alert">
            {research.errorDetail}
          </p>
        ) : null}
        {error ? (
          <p className="ae-form-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="ae-inline ae-research__actions ae-research-detail__actions">
          {canStart ? (
            <button
              type="button"
              className="ae-button"
              onClick={() => void action('start')}
              disabled={busy}
            >
              {busy ? 'Working…' : research.status === 'planned' ? 'Start research' : 'Run again'}
            </button>
          ) : null}
          {running ? (
            <>
              <button
                type="button"
                className="ae-button ae-button--quiet"
                onClick={() => void action('pause')}
                disabled={busy}
              >
                Pause
              </button>
              <button
                type="button"
                className="ae-button ae-button--danger"
                onClick={() => void action('cancel')}
                disabled={busy}
              >
                Cancel research
              </button>
            </>
          ) : null}
          {research.status === 'paused' ? (
            <button
              type="button"
              className="ae-button"
              onClick={() => void action('resume')}
              disabled={busy}
            >
              Resume investigation
            </button>
          ) : null}
          {canFollowUp ? (
            <>
              <button
                type="button"
                className="ae-button ae-button--quiet"
                onClick={() => void action('continue')}
                disabled={busy}
              >
                Continue
              </button>
              <button
                type="button"
                className="ae-button ae-button--quiet"
                onClick={() => void action('refresh')}
                disabled={busy}
              >
                Refresh evidence
              </button>
            </>
          ) : null}
          {canEdit && !editing ? (
            <button
              type="button"
              className="ae-button ae-button--quiet"
              onClick={() => setEditing(true)}
              disabled={busy}
            >
              Edit plan
            </button>
          ) : null}
          {research.latestReport ? (
            <>
              <a
                className="ae-button ae-button--quiet"
                href={`/api/research/${research.id}/export?format=markdown`}
              >
                Export Markdown
              </a>
              <a
                className="ae-button ae-button--quiet"
                href={`/api/research/${research.id}/export?format=txt`}
              >
                Export text
              </a>
              <button
                type="button"
                className="ae-button ae-button--quiet"
                onClick={() => void createTasks()}
                disabled={busy}
              >
                Create review tasks
              </button>
            </>
          ) : null}
          {canFollowUp ? (
            <button
              type="button"
              className="ae-button ae-button--quiet"
              onClick={() => void action('archive')}
              disabled={busy}
            >
              Archive
            </button>
          ) : null}
          <button
            type="button"
            className="ae-button ae-button--quiet ae-button--danger"
            onClick={() => setConfirmDelete(true)}
            disabled={busy || running}
          >
            Delete
          </button>
        </div>

        {taskConversion ? (
          <div className="ae-card" role="status" style={{ marginTop: '1rem' }}>
            <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
              <strong>Review plan created</strong>
              <StatusPill tone="warning">
                {taskConversion.planStatus.replaceAll('_', ' ')}
              </StatusPill>
            </div>
            <p className="ae-fineprint">{taskConversion.summary}</p>
            <p className="ae-fineprint">{taskConversion.disclaimer}</p>
            <div className="ae-inline">
              <Link href="/chat" className="ae-button ae-button--sm ae-button--quiet">
                Open chat
              </Link>
              <span className="ae-fineprint">
                {taskConversion.tasks.length} tasks · {taskConversion.approvalsRequired} approvals
                required
              </span>
            </div>
          </div>
        ) : null}

        {confirmDelete ? (
          <div className="ae-confirm" role="alertdialog" aria-label="Delete research">
            <p className="ae-confirm__text">
              Delete “{research.title}”? The investigation is hidden from your workspace. Stored
              reports and audit events are retained but no longer listed.
            </p>
            <div className="ae-inline">
              <button
                type="button"
                className="ae-button ae-button--sm ae-button--danger"
                onClick={() => void action('', 'delete')}
                disabled={busy}
              >
                Delete research
              </button>
              <button
                type="button"
                className="ae-button ae-button--sm ae-button--quiet"
                onClick={() => setConfirmDelete(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}

        <section className="ae-section" aria-labelledby="research-progress">
          <h2 className="ae-section__title" id="research-progress">
            Progress
          </h2>
          <div className="ae-card ae-research__progress" role="status" aria-live="polite">
            <div className="ae-research__progress-head">
              <strong>{research.progress.message}</strong>
              <span className="ae-fineprint">
                Stage: {research.progress.stage.replaceAll('_', ' ')}
              </span>
            </div>
            <div className="ae-research__metrics">
              <span>
                <b>{research.progress.questionsCompleted}</b> / {research.progress.questionsTotal}{' '}
                questions
              </span>
              <span>
                <b>{research.progress.searchesCompleted}</b> searches completed
              </span>
              <span>
                <b>{research.progress.sourcesRetrieved}</b> sources retrieved
              </span>
              <span>
                <b>{research.progress.evidenceCount}</b> evidence records
              </span>
              <span>
                <b>{research.progress.conflicts}</b> conflicts
              </span>
            </div>
            {running ? (
              <p className="ae-fineprint">This view refreshes from recorded events.</p>
            ) : null}
          </div>
        </section>

        <section className="ae-section" aria-labelledby="research-timeline">
          <h2 className="ae-section__title" id="research-timeline">
            Investigation timeline
          </h2>
          {research.stages.length === 0 ? (
            <div className="ae-card">
              <p className="ae-fineprint">
                Stages are created when the investigation starts. Nothing is marked complete before
                its questions and evidence conditions are recorded.
              </p>
            </div>
          ) : (
            <ol className="ae-research__timeline">
              {research.stages.map((stage) => (
                <li key={stage.id} className="ae-card ae-research__stage">
                  <div className="ae-research__stage-head">
                    <div>
                      <strong>{stage.title}</strong>
                      <p className="ae-fineprint">{stage.objective}</p>
                    </div>
                    <StatusPill
                      tone={
                        stage.status === 'completed'
                          ? 'positive'
                          : stage.status === 'failed' || stage.status === 'blocked'
                            ? 'warning'
                            : 'neutral'
                      }
                    >
                      {stage.status}
                    </StatusPill>
                  </div>
                  <div className="ae-research__meta">
                    <span>{stage.questionIds.length} questions</span>
                    <span>Attempt {stage.attempt}</span>
                    <span>Started {formatDate(stage.startedAt)}</span>
                    <span>Completed {formatDate(stage.completedAt)}</span>
                    {stage.dependencies.length > 0 ? (
                      <span>Depends on {stage.dependencies.join(', ')}</span>
                    ) : null}
                  </div>
                  {stage.errorDetail ? <p className="ae-fineprint">{stage.errorDetail}</p> : null}
                  {stage.questionIds.length > 0 ? (
                    <details className="ae-research__stage-details">
                      <summary>Inspect stage questions and evidence</summary>
                      <ul className="ae-research__stage-questions">
                        {research.questions
                          .filter((question) => stage.questionIds.includes(question.id))
                          .map((question) => (
                            <li key={question.id}>
                              <span>{question.question}</span>
                              <span className="ae-fineprint">
                                {' '}
                                —{' '}
                                {
                                  research.evidence.filter(
                                    (item) => item.questionId === question.id,
                                  ).length
                                }{' '}
                                evidence records
                              </span>
                            </li>
                          ))}
                      </ul>
                    </details>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="ae-section" aria-labelledby="research-gaps">
          <h2 className="ae-section__title" id="research-gaps">
            Evidence gaps
          </h2>
          {research.gaps.length === 0 ? (
            <div className="ae-card">
              <p className="ae-fineprint">
                No evidence gaps recorded. This does not prove the evidence is complete.
              </p>
            </div>
          ) : (
            <ul className="ae-research__gaps">
              {research.gaps.map((gap) => (
                <li key={gap.id} className="ae-card ae-research__gap">
                  <div className="ae-research__gap-head">
                    <StatusPill
                      tone={
                        gap.importance === 'high'
                          ? 'danger'
                          : gap.importance === 'medium'
                            ? 'warning'
                            : 'neutral'
                      }
                    >
                      {gap.importance}
                    </StatusPill>
                    <strong>{gap.kind.replaceAll('_', ' ')}</strong>
                    <StatusPill tone={gap.status === 'resolved' ? 'positive' : 'neutral'}>
                      {gap.status}
                    </StatusPill>
                  </div>
                  <p>{gap.reason}</p>
                  <p className="ae-fineprint">Follow-up: {gap.recommendedFollowup}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="ae-section" aria-labelledby="research-budget">
          <h2 className="ae-section__title" id="research-budget">
            Investigation budget
          </h2>
          <div className="ae-card">
            {research.budget ? (
              <div className="ae-research__budget">
                <span>
                  Queries <b>{research.budget.used.queries}</b> /{' '}
                  {research.budget.limits.maxQueries}
                </span>
                <span>
                  Sources <b>{research.budget.used.sources}</b> /{' '}
                  {research.budget.limits.maxSources}
                </span>
                <span>
                  Retrievals <b>{research.budget.used.retrievals}</b> /{' '}
                  {research.budget.limits.maxRetrievals}
                </span>
                <span>
                  Stages <b>{research.budget.used.stagesStarted}</b> /{' '}
                  {research.budget.limits.maxStages}
                </span>
                <span>
                  Follow-ups <b>{research.budget.used.followupRounds}</b> /{' '}
                  {research.budget.limits.maxFollowupRounds}
                </span>
                <span>
                  Content <b>{research.budget.used.contentChars}</b> /{' '}
                  {research.budget.limits.maxContentChars} chars
                </span>
              </div>
            ) : (
              <p className="ae-fineprint">No budget has been recorded yet.</p>
            )}
            {research.budget?.exhaustedReason ? (
              <p className="ae-form-error" role="alert">
                {research.budget.exhaustedReason}
              </p>
            ) : null}
          </div>
        </section>

        <section className="ae-section" aria-labelledby="research-plan">
          <h2 className="ae-section__title" id="research-plan">
            Plan
          </h2>
          {editing ? (
            <div className="ae-card">
              <form
                className="ae-research__form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void savePlan();
                }}
              >
                <label className="ae-field">
                  <span className="ae-field__label">Title</span>
                  <input
                    className="ae-input"
                    value={titleDraft}
                    onChange={(event) => setTitleDraft(event.target.value)}
                    maxLength={200}
                  />
                </label>
                <label className="ae-field">
                  <span className="ae-field__label">Objective</span>
                  <textarea
                    className="ae-input ae-textarea"
                    value={objectiveDraft}
                    onChange={(event) => setObjectiveDraft(event.target.value)}
                    rows={3}
                    maxLength={2_000}
                  />
                </label>
                <label className="ae-field">
                  <span className="ae-field__label">Questions, one per line</span>
                  <textarea
                    className="ae-input ae-textarea"
                    value={questionsDraft}
                    onChange={(event) => setQuestionsDraft(event.target.value)}
                    rows={8}
                  />
                </label>
                <div className="ae-inline ae-research__actions">
                  <button type="submit" className="ae-button" disabled={busy}>
                    Save plan
                  </button>
                  <button
                    type="button"
                    className="ae-button ae-button--quiet"
                    onClick={() => setEditing(false)}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="ae-card">
              <div className="ae-research__scope">
                <span>
                  Geographic scope: <b>{research.scope.geographic ?? 'not specified'}</b>
                </span>
                <span>
                  Time scope: <b>{research.scope.timeRange ?? 'not specified'}</b>
                </span>
                <span>
                  Freshness: <b>{research.scope.freshness}</b>
                </span>
              </div>
              <ol className="ae-research__questions">
                {research.questions.map((question) => (
                  <li key={question.id} className="ae-research__question">
                    <div className="ae-research__question-head">
                      <span>{question.question}</span>
                      <StatusPill
                        tone={
                          question.status === 'answered'
                            ? 'positive'
                            : question.status === 'conflicting'
                              ? 'warning'
                              : question.status === 'insufficient'
                                ? 'danger'
                                : 'neutral'
                        }
                      >
                        {question.status}
                      </StatusPill>
                    </div>
                    <p className="ae-fineprint">{question.rationale}</p>
                    {question.answer ? (
                      <p className="ae-research__answer">{question.answer}</p>
                    ) : null}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>

        {research.findings.some((finding) => finding.status === 'conflicting') ? (
          <section className="ae-section" aria-labelledby="research-conflicts">
            <h2 className="ae-section__title" id="research-conflicts">
              Conflicts and disagreements
            </h2>
            <div className="ae-card">
              {research.findings
                .filter((finding) => finding.status === 'conflicting')
                .map((finding) => (
                  <div key={finding.id} className="ae-research__conflict">
                    <p>{finding.statement}</p>
                    <p className="ae-fineprint">{finding.conflict?.reason}</p>
                  </div>
                ))}
            </div>
          </section>
        ) : null}

        <section className="ae-section" aria-labelledby="research-findings">
          <h2 className="ae-section__title" id="research-findings">
            Findings
          </h2>
          {research.findings.length === 0 ? (
            <div className="ae-card">
              <p className="ae-fineprint">
                No findings yet. Start the research to gather evidence.
              </p>
            </div>
          ) : (
            <ul className="ae-research__findings">
              {research.findings.map((finding) => (
                <li key={finding.id} className="ae-card ae-research__finding">
                  <div className="ae-research__finding-head">
                    <StatusPill tone={toneForFinding(finding.status)}>
                      {finding.status.replaceAll('_', ' ')}
                    </StatusPill>
                    <span className="ae-fineprint">
                      {(finding.confidenceLabel ?? finding.confidence).replaceAll('_', ' ')}
                    </span>
                  </div>
                  <p>{finding.statement}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="ae-section" aria-labelledby="research-compare">
          <h2 className="ae-section__title" id="research-compare">
            Version comparison
          </h2>
          <div className="ae-card">
            {research.reports.length < 2 ? (
              <p className="ae-fineprint">
                A comparison becomes available when a second report version is preserved.
              </p>
            ) : (
              <>
                <div className="ae-inline">
                  <button
                    type="button"
                    className="ae-button ae-button--sm"
                    onClick={() => void compareVersions()}
                    disabled={comparing}
                  >
                    {comparing ? 'Comparing…' : 'Compare latest versions'}
                  </button>
                  <span className="ae-fineprint">{research.reports.length} preserved versions</span>
                </div>
                {comparison ? (
                  <div className="ae-research__comparison">
                    <p>
                      Version {comparison.fromVersion} → {comparison.toVersion}
                    </p>
                    <p className="ae-fineprint">
                      New sources: {comparison.newSources.length}; removed sources:{' '}
                      {comparison.removedSources.length}; changed findings:{' '}
                      {comparison.changedFindings.length}; resolved conflicts:{' '}
                      {comparison.resolvedConflicts.length}; new conflicts:{' '}
                      {comparison.newConflicts.length}; newly stale: {comparison.newlyStale.length}.
                    </p>
                    {comparison.changedFindings.length > 0 ? (
                      <ul>
                        {comparison.changedFindings.slice(0, 8).map((change) => (
                          <li key={`${change.from.id}-${change.to.id}`}>
                            {change.to.statement} ({change.from.status} → {change.to.status})
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
              </>
            )}
          </div>
        </section>

        <section className="ae-section" aria-labelledby="research-sources">
          <h2 className="ae-section__title" id="research-sources">
            Sources ({research.sources.length})
          </h2>
          {research.sources.length === 0 ? (
            <div className="ae-card">
              <p className="ae-fineprint">No sources recorded yet.</p>
            </div>
          ) : (
            <ul className="ae-research__sources">
              {research.sources.map((source) => {
                const href = sourceHref(source.url);
                return (
                  <li key={source.id} className="ae-card ae-research__source">
                    <div className="ae-research__source-head">
                      <span className="ae-research__source-title">
                        {href ? (
                          <a href={href} target="_blank" rel="noopener noreferrer nofollow">
                            {source.title}
                          </a>
                        ) : (
                          source.title
                        )}
                      </span>
                      <StatusPill
                        tone={
                          source.state === 'retrieved' || source.state === 'internal'
                            ? 'positive'
                            : source.state === 'rejected'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {source.state}
                      </StatusPill>
                    </div>
                    <div className="ae-research__meta">
                      <span>{source.publisher ?? 'publisher unknown'}</span>
                      <span>{source.kind.replaceAll('_', ' ')}</span>
                      <span>{source.category}</span>
                      <span>{source.reliability}</span>
                      <span>{source.staleness}</span>
                      <span>Retrieved {formatDate(source.retrievedAt)}</span>
                    </div>
                    {source.publishedAt ? (
                      <p className="ae-fineprint">Published {formatDate(source.publishedAt)}</p>
                    ) : (
                      <p className="ae-fineprint">Publication date not available.</p>
                    )}
                    {source.excerpt ? (
                      <p className="ae-research__excerpt">{source.excerpt}</p>
                    ) : null}
                    {source.suspiciousContent ? (
                      <p className="ae-form-error" role="note">
                        This page contained instruction-like text. It was treated as untrusted and
                        its content was not used as evidence.
                      </p>
                    ) : null}
                    {source.errorCode ? (
                      <p className="ae-fineprint">Retrieval note: {source.errorCode}</p>
                    ) : null}
                    <details className="ae-research__details">
                      <summary>Source assessment</summary>
                      <ul>
                        {source.assessment.rationale.map((reason) => (
                          <li key={reason}>{reason}</li>
                        ))}
                      </ul>
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="ae-section" aria-labelledby="research-evidence">
          <h2 className="ae-section__title" id="research-evidence">
            Evidence ({research.evidence.length})
          </h2>
          {research.evidence.length === 0 ? (
            <div className="ae-card">
              <p className="ae-fineprint">No evidence excerpts were retained.</p>
            </div>
          ) : (
            <ul className="ae-research__evidence">
              {research.evidence.map((evidence) => {
                const source = research.sources.find((entry) => entry.id === evidence.sourceId);
                return (
                  <li key={evidence.id} className="ae-card ae-research__evidence-item">
                    <p>“{evidence.excerpt}”</p>
                    <div className="ae-research__meta">
                      <span>{source?.title ?? 'source unavailable'}</span>
                      <span>{evidence.verificationState}</span>
                      <span>{evidence.confidence} confidence</span>
                      <span>{evidence.extractionMethod}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="ae-section" aria-labelledby="research-report">
          <h2 className="ae-section__title" id="research-report">
            Report
          </h2>
          {selectedReport ? (
            <div className="ae-card ae-research__report">
              <div className="ae-inline ae-research__report-head">
                <span className="ae-fineprint">
                  Version {selectedReport.version} · generated{' '}
                  {formatDate(selectedReport.generatedAt)}
                </span>
                {research.reports.length > 1 ? (
                  <select
                    className="ae-input ae-input--compact"
                    aria-label="Report version"
                    value={selectedReport.id}
                    onChange={(event) => setSelectedReportId(event.target.value)}
                  >
                    {research.reports.map((report) => (
                      <option key={report.id} value={report.id}>
                        Version {report.version}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>
              <MarkdownMessage content={selectedReport.markdown} demoteHeadings />
            </div>
          ) : (
            <div className="ae-card">
              <p className="ae-fineprint">
                No report has been generated. A report is created only after a run records evidence
                and completes its comparison step.
              </p>
            </div>
          )}
        </section>

        <section className="ae-section" aria-labelledby="research-events">
          <h2 className="ae-section__title" id="research-events">
            Recorded events
          </h2>
          <div className="ae-card">
            <details className="ae-research__details">
              <summary>Show {research.events.length} events</summary>
              <ol className="ae-research__events">
                {research.events.map((event) => (
                  <li key={event.id}>
                    <span className="ae-numeric">{formatDate(event.createdAt)}</span> {event.topic}
                  </li>
                ))}
              </ol>
            </details>
          </div>
        </section>
      </div>
    </div>
  );
}
