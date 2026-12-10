'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import {
  PERMISSION_LABELS,
  SKILL_CATEGORIES,
  SKILL_LIFECYCLE_STATUSES,
  SKILL_TYPES,
  type SkillCategory,
  type SkillLifecycleStatus,
} from '@/lib/modules/skillforge/catalog';
import type {
  GeneratedSkillDraft,
  SkillDetail,
  SkillGapReport,
  SkillManifest,
  SkillSummary,
  SkillforgeStatus,
} from '@/lib/modules/skillforge/types';

function label(value: string): string {
  return value.replaceAll('_', ' ');
}

function tone(value: string): 'positive' | 'warning' | 'neutral' | 'danger' {
  if (['active', 'healthy', 'runnable', 'passed', 'completed'].includes(value)) return 'positive';
  if (['degraded', 'awaiting_approval', 'unconfigured', 'partial', 'draft_only'].includes(value)) {
    return 'warning';
  }
  if (['failed', 'suspended', 'blocked', 'missing'].includes(value)) return 'danger';
  return 'neutral';
}

function shortDate(value: string | null | undefined): string {
  if (!value) return 'No timestamp';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function manifestPatch(manifest: SkillManifest) {
  return {
    name: manifest.name,
    description: manifest.description,
    purpose: manifest.purpose,
    category: manifest.category,
    type: manifest.type,
    permissions: manifest.permissions,
    requiredCapabilities: manifest.requiredCapabilities,
    requiredIntegrations: manifest.requiredIntegrations,
    inputSchema: manifest.inputSchema,
    outputSchema: manifest.outputSchema,
    instructions: manifest.execution.instructions,
    steps: manifest.execution.steps,
    dependencies: manifest.dependencies,
    source: manifest.source,
    execution: {
      timeoutMs: manifest.execution.timeoutMs,
      maxRetries: manifest.execution.maxRetries,
      idempotent: manifest.execution.idempotent,
      maxInputChars: manifest.execution.maxInputChars,
      maxOutputChars: manifest.execution.maxOutputChars,
      maxRunsPerHour: manifest.execution.maxRunsPerHour,
    },
  };
}

export function SkillforgePanel({
  initialStatus,
  initialSkills,
  initialGaps,
}: {
  initialStatus: SkillforgeStatus;
  initialSkills: SkillSummary[];
  initialGaps: SkillGapReport[];
}) {
  const [status, setStatus] = useState(initialStatus);
  const [skills, setSkills] = useState(initialSkills);
  const [gaps, setGaps] = useState(initialGaps);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<SkillDetail | null>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<SkillCategory | ''>('');
  const [lifecycle, setLifecycle] = useState<SkillLifecycleStatus | ''>('');
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [gapRequest, setGapRequest] = useState('');
  const [gapReport, setGapReport] = useState<SkillGapReport | null>(null);
  const [draftObjective, setDraftObjective] = useState('');
  const [draftCategory, setDraftCategory] = useState<SkillCategory | ''>('');
  const [draftType, setDraftType] = useState('');
  const [generatedDraft, setGeneratedDraft] = useState<GeneratedSkillDraft | null>(null);
  const [manifestText, setManifestText] = useState('');
  const [runInput, setRunInput] = useState('{}');
  const [researchId, setResearchId] = useState('');
  const [suspendReason, setSuspendReason] = useState('');

  const filtered = useMemo(
    () =>
      skills.filter((skill) => {
        if (category && skill.category !== category) return false;
        if (lifecycle && skill.lifecycleStatus !== lifecycle) return false;
        if (!query.trim()) return true;
        const text = `${skill.name} ${skill.description} ${skill.id}`.toLowerCase();
        return text.includes(query.trim().toLowerCase());
      }),
    [skills, query, category, lifecycle],
  );

  async function load(): Promise<void> {
    const [statusResponse, skillResponse, gapResponse] = await Promise.all([
      api.get<{ status: SkillforgeStatus }>('/api/skillforge/status'),
      api.get<{ items: SkillSummary[]; total: number }>('/api/skillforge/skills?limit=200'),
      api.get<{ reports: SkillGapReport[] }>('/api/skillforge/gaps'),
    ]);
    setStatus(statusResponse.status);
    setSkills(skillResponse.items);
    setGaps(gapResponse.reports);
    if (selectedId) await open(selectedId, false);
  }

  async function run(name: string, action: () => Promise<void>): Promise<void> {
    if (pending) return;
    setPending(name);
    setError(null);
    setMessage(null);
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The Skillforge request failed.');
    } finally {
      setPending(null);
    }
  }

  async function open(skillId: string, showPending = true): Promise<void> {
    if (showPending) setPending(`open:${skillId}`);
    try {
      const response = await api.get<{ skill: SkillDetail }>(
        `/api/skillforge/skills/${encodeURIComponent(skillId)}`,
      );
      setSelectedId(skillId);
      setSelected(response.skill);
      setManifestText(JSON.stringify(response.skill.versions[0]?.manifest ?? {}, null, 2));
      setResearchId(response.skill.research[0]?.researchId ?? '');
    } finally {
      if (showPending) setPending(null);
    }
  }

  function analyzeGap(): Promise<void> {
    return run('gap', async () => {
      const response = await api.post<{ report: SkillGapReport }>('/api/skillforge/gaps', {
        request: gapRequest,
      });
      setGapReport(response.report);
      setDraftObjective(response.report.request);
      await load();
      setMessage('Capability gap analysis completed. No capability was claimed as available.');
    });
  }

  function generateDraft(): Promise<void> {
    return run('draft', async () => {
      const response = await api.post<{ draft: GeneratedSkillDraft }>('/api/skillforge/draft', {
        objective: draftObjective,
        ...(draftCategory ? { category: draftCategory } : {}),
        ...(draftType ? { type: draftType } : {}),
      });
      setGeneratedDraft(response.draft);
      setManifestText(JSON.stringify(response.draft.manifest, null, 2));
      setMessage('Gemini returned an untrusted draft. It is not installed or active.');
    });
  }

  function installDraft(): Promise<void> {
    return run('install', async () => {
      if (!generatedDraft) throw new ApiError(0, 'missing_draft', 'Generate a draft first.');
      const manifest = generatedDraft.manifest;
      await api.post('/api/skillforge/skills', {
        id: manifest.id,
        ...manifestPatch(manifest),
      });
      setGeneratedDraft(null);
      await load();
      setMessage('Draft installed. Validate it, review permissions and approve activation.');
    });
  }

  function saveManifest(): Promise<void> {
    return run('save', async () => {
      if (!selected) throw new ApiError(0, 'missing_skill', 'Open a skill first.');
      let manifest: SkillManifest;
      try {
        manifest = JSON.parse(manifestText) as SkillManifest;
      } catch {
        throw new ApiError(0, 'invalid_json', 'The manifest editor does not contain valid JSON.');
      }
      const response = await api.patch<{ skill: SkillDetail }>(
        `/api/skillforge/skills/${encodeURIComponent(selected.id)}`,
        manifestPatch(manifest),
      );
      setSelected(response.skill);
      setManifestText(JSON.stringify(response.skill.versions[0]?.manifest ?? {}, null, 2));
      await load();
      setMessage('Draft revision saved. Any prior validation or approval is invalidated.');
    });
  }

  function validateSkill(version?: number): Promise<void> {
    return run('validate', async () => {
      if (!selected) return;
      const response = await api.post<{
        validation: { status: string; activatable: boolean; warnings: string[] };
      }>(`/api/skillforge/skills/${encodeURIComponent(selected.id)}/validate`, {
        ...(version ? { version } : {}),
      });
      await load();
      setMessage(
        response.validation.activatable
          ? 'Validation passed. Activation still requires an exact owner approval.'
          : `Validation result: ${label(response.validation.status)}. The skill cannot activate yet.`,
      );
    });
  }

  function startResearch(): Promise<void> {
    return run('research', async () => {
      if (!selected) return;
      const response = await api.post<{ result: { researchId: string } }>(
        `/api/skillforge/skills/${encodeURIComponent(selected.id)}/research`,
        { action: 'start' },
      );
      setResearchId(response.result.researchId);
      await load();
      setMessage('Research project created. Open Research to run it, then import the report.');
    });
  }

  function importResearch(): Promise<void> {
    return run('import-research', async () => {
      if (!selected || !researchId.trim()) return;
      await api.post(`/api/skillforge/skills/${encodeURIComponent(selected.id)}/research`, {
        action: 'import',
        researchId: researchId.trim(),
      });
      await load();
      setMessage('Research sources and report evidence were attached to the draft.');
    });
  }

  function queueJob(payload: Record<string, unknown>): Promise<void> {
    return run('job', async () => {
      if (!selected) return;
      const response = await api.post<{ job: { id: string } }>(
        `/api/skillforge/skills/${encodeURIComponent(selected.id)}/jobs`,
        payload,
      );
      await load();
      setMessage(
        `Durable job ${response.job.id} created. It remains blocked until exact approval in Jobs.`,
      );
    });
  }

  function suspend(): Promise<void> {
    return run('suspend', async () => {
      if (!selected || suspendReason.trim().length < 3) return;
      await api.post(`/api/skillforge/skills/${encodeURIComponent(selected.id)}/jobs`, {
        action: 'suspend',
        reason: suspendReason,
      });
      setSuspendReason('');
      await load();
      setMessage('Skill suspended. Execution and activation are blocked until reviewed.');
    });
  }

  function runSkill(): Promise<void> {
    return run('run-skill', async () => {
      if (!selected?.activeVersion) {
        throw new ApiError(0, 'inactive', 'Activate a validated version before running it.');
      }
      let input: Record<string, unknown>;
      try {
        input = JSON.parse(runInput) as Record<string, unknown>;
      } catch {
        throw new ApiError(0, 'invalid_json', 'The execution input is not valid JSON.');
      }
      await queueJob({ action: 'run', version: selected.activeVersion, input });
    });
  }

  return (
    <div className="ae-skillforge">
      <div className="ae-personal__head">
        <div>
          <p className="ae-eyebrow">Capability development</p>
          <h1 className="ae-title">SKILLFORGE</h1>
          <p className="ae-lede">
            Turn verified capability gaps into reusable, owner-approved skills. A manifest is a
            proposal, not a capability. Every activation and execution uses exact approval.
          </p>
        </div>
        <button
          className="ae-button ae-button--sm ae-button--quiet"
          type="button"
          onClick={() => void run('refresh', load)}
          disabled={pending !== null}
        >
          {pending === 'refresh' ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      <div className="ae-skillforge__summary" role="status">
        <span className={`ae-pill ae-pill--${tone(status.storage.state)}`}>
          storage {status.storage.state}
        </span>
        <span
          className={`ae-pill ae-pill--${tone(status.provider.usable ? 'healthy' : status.provider.state)}`}
        >
          Gemini {status.provider.state.replaceAll('_', ' ')}
        </span>
        <span className="ae-pill ae-pill--neutral">{status.counts.total} skills</span>
        <span className="ae-pill ae-pill--positive">{status.counts.active} active</span>
        <span className="ae-pill ae-pill--warning">
          {status.counts.awaitingApproval} awaiting approval
        </span>
        <span className="ae-pill ae-pill--danger">{status.counts.suspended} suspended</span>
      </div>
      <p className="ae-fineprint">
        {status.storage.detail} Gemini: {status.provider.detail}
      </p>

      {error ? <p className="ae-alert ae-alert--error">{error}</p> : null}
      {message ? <p className="ae-alert ae-alert--info">{message}</p> : null}

      <section className="ae-card ae-skillforge__section" aria-labelledby="skillforge-gap">
        <div className="ae-personal__head">
          <div>
            <p className="ae-eyebrow">Discovery</p>
            <h2 className="ae-card__title" id="skillforge-gap">
              Capability gap analysis
            </h2>
            <p className="ae-card__body">
              Describe a task. A E compares it with the live capability registry and explains what
              is runnable, unconfigured, blocked, partial or missing.
            </p>
          </div>
        </div>
        <label className="ae-field">
          <span className="ae-field__label">Task request</span>
          <textarea
            className="ae-input ae-skillforge__textarea"
            value={gapRequest}
            onChange={(event) => setGapRequest(event.target.value)}
            rows={3}
            maxLength={4_000}
            placeholder="Example: research official Maps API rate limits and produce a reusable research skill"
          />
        </label>
        <div className="ae-personal__actions">
          <button
            className="ae-button ae-button--sm"
            type="button"
            onClick={() => void analyzeGap()}
            disabled={pending !== null || gapRequest.trim().length < 3}
          >
            {pending === 'gap' ? 'Analysing…' : 'Analyse capability gap'}
          </button>
        </div>
        {gapReport ? (
          <div className="ae-skillforge__gap" aria-live="polite">
            <p className="ae-fineprint">
              {gapReport.canBridgeWithSkill
                ? 'A reusable skill may bridge the remaining logic gap. It cannot add credentials or provider access.'
                : 'A skill cannot bridge this request without existing provider access or configuration.'}
            </p>
            <ul className="ae-skillforge__requirements">
              {gapReport.requirements.map((requirement) => (
                <li key={requirement.domain} className="ae-skillforge__requirement">
                  <div className="ae-inline">
                    <strong>{requirement.label}</strong>
                    <span className={`ae-pill ae-pill--${tone(requirement.status)}`}>
                      {label(requirement.status)}
                    </span>
                  </div>
                  <p>{requirement.explanation}</p>
                  {requirement.recommendedSkillType ? (
                    <p className="ae-fineprint">
                      Candidate type: {label(requirement.recommendedSkillType)}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
            {gapReport.blockingFactors.length ? (
              <div className="ae-alert ae-alert--warning">
                {gapReport.blockingFactors.map((factor) => (
                  <p key={factor}>{factor}</p>
                ))}
              </div>
            ) : null}
            <div className="ae-skillforge__actions">
              <button
                className="ae-button ae-button--sm"
                type="button"
                onClick={() => void generateDraft()}
                disabled={pending !== null || !gapReport.canBridgeWithSkill}
              >
                {pending === 'draft' ? 'Designing…' : 'Design a draft with Gemini'}
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <section className="ae-card ae-skillforge__section" aria-labelledby="skillforge-draft">
        <div className="ae-personal__head">
          <div>
            <p className="ae-eyebrow">Generation</p>
            <h2 className="ae-card__title" id="skillforge-draft">
              Documented skill design
            </h2>
            <p className="ae-card__body">
              Gemini produces an untrusted manifest proposal from the objective and optional
              research evidence. Permissions are fixed to read-only research.
            </p>
          </div>
        </div>
        <div className="ae-skillforge__form-grid">
          <label className="ae-field ae-skillforge__wide">
            <span className="ae-field__label">Objective</span>
            <input
              className="ae-input"
              value={draftObjective}
              onChange={(event) => setDraftObjective(event.target.value)}
              maxLength={2_000}
              placeholder="What reusable capability should the skill provide?"
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Category</span>
            <select
              className="ae-input"
              value={draftCategory}
              onChange={(event) => setDraftCategory(event.target.value as SkillCategory | '')}
            >
              <option value="">Closest category</option>
              {SKILL_CATEGORIES.map((entry) => (
                <option key={entry} value={entry}>
                  {label(entry)}
                </option>
              ))}
            </select>
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Type</span>
            <select
              className="ae-input"
              value={draftType}
              onChange={(event) => setDraftType(event.target.value)}
            >
              <option value="">Closest type</option>
              {SKILL_TYPES.map((entry) => (
                <option key={entry} value={entry}>
                  {label(entry)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="ae-skillforge__actions">
          <button
            className="ae-button ae-button--sm"
            type="button"
            onClick={() => void generateDraft()}
            disabled={pending !== null || draftObjective.trim().length < 10}
          >
            {pending === 'draft' ? 'Designing…' : 'Generate draft'}
          </button>
          {generatedDraft ? (
            <button
              className="ae-button ae-button--sm ae-button--quiet"
              type="button"
              onClick={() => void installDraft()}
              disabled={pending !== null}
            >
              Install as draft
            </button>
          ) : null}
        </div>
        {generatedDraft ? (
          <div className="ae-skillforge__evidence">
            <p>
              Sources: {generatedDraft.sourceUrls.length} · Assumptions:{' '}
              {generatedDraft.assumptions.length} · Research: {generatedDraft.researchId ?? 'none'}
            </p>
            <p className="ae-fineprint">{generatedDraft.limitations.join(' ')}</p>
            <pre className="ae-skillforge__pre">
              {JSON.stringify(generatedDraft.manifest, null, 2)}
            </pre>
          </div>
        ) : null}
      </section>

      <section className="ae-card ae-skillforge__section" aria-labelledby="skillforge-catalogue">
        <div className="ae-personal__head">
          <div>
            <p className="ae-eyebrow">Registry</p>
            <h2 className="ae-card__title" id="skillforge-catalogue">
              Skill catalogue
            </h2>
            <p className="ae-card__body">
              Search by name, description or stable identifier. Installed skills are not active
              skills, and active skills are not verified external integrations.
            </p>
          </div>
        </div>
        <div className="ae-skillforge__filters">
          <label className="ae-field ae-skillforge__wide">
            <span className="ae-field__label">Search</span>
            <input
              className="ae-input"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search skills"
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Category</span>
            <select
              className="ae-input"
              value={category}
              onChange={(event) => setCategory(event.target.value as SkillCategory | '')}
            >
              <option value="">All</option>
              {SKILL_CATEGORIES.map((entry) => (
                <option key={entry} value={entry}>
                  {label(entry)}
                </option>
              ))}
            </select>
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Lifecycle</span>
            <select
              className="ae-input"
              value={lifecycle}
              onChange={(event) => setLifecycle(event.target.value as SkillLifecycleStatus | '')}
            >
              <option value="">All</option>
              {SKILL_LIFECYCLE_STATUSES.map((entry) => (
                <option key={entry} value={entry}>
                  {label(entry)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <ul className="ae-skillforge__catalogue">
          {filtered.map((skill) => (
            <li key={skill.id}>
              <button
                type="button"
                className={`ae-skillforge__skill ${selectedId === skill.id ? 'ae-skillforge__skill--selected' : ''}`}
                onClick={() => void run(`open:${skill.id}`, () => open(skill.id))}
                disabled={pending !== null}
              >
                <span className="ae-skillforge__skill-head">
                  <strong>{skill.name}</strong>
                  <span className={`ae-pill ae-pill--${tone(skill.lifecycleStatus)}`}>
                    {label(skill.lifecycleStatus)}
                  </span>
                </span>
                <span className="ae-fineprint">{skill.id}</span>
                <span className="ae-skillforge__skill-description">{skill.description}</span>
                <span className="ae-inline ae-fineprint">
                  {label(skill.type)} · {label(skill.category)} · {label(skill.health)} · v
                  {skill.activeVersion ?? '—'} / latest {skill.latestVersion}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {filtered.length === 0 ? (
          <p className="ae-fineprint">No skills match the current filters.</p>
        ) : null}
      </section>

      {selected ? (
        <section className="ae-card ae-skillforge__section" aria-labelledby="skillforge-detail">
          <div className="ae-personal__head">
            <div>
              <p className="ae-eyebrow">Workspace</p>
              <h2 className="ae-card__title" id="skillforge-detail">
                {selected.name}
              </h2>
              <p className="ae-card__body">{selected.description}</p>
            </div>
            <div className="ae-personal__actions">
              <span className={`ae-pill ae-pill--${tone(selected.health)}`}>
                {label(selected.health)}
              </span>
              <span className="ae-pill ae-pill--neutral">{selected.id}</span>
            </div>
          </div>

          <div className="ae-skillforge__grid">
            <div>
              <h3>Permissions</h3>
              <ul className="ae-skillforge__permissions">
                {selected.permissions.map((permission) => (
                  <li key={permission}>
                    <span className="ae-pill ae-pill--neutral">
                      {PERMISSION_LABELS[permission] ?? label(permission)}
                    </span>
                  </li>
                ))}
              </ul>
              <h3>Validation</h3>
              <p className="ae-fineprint">
                {selected.versions[0]?.validation
                  ? `${label(selected.versions[0].validation.status)} · expires ${shortDate(selected.versions[0].validation.expiresAt)}`
                  : 'No validation recorded.'}
              </p>
              {selected.versions[0]?.validation?.warnings.length ? (
                <p className="ae-fineprint">{selected.versions[0].validation.warnings.join(' ')}</p>
              ) : null}
              <div className="ae-skillforge__actions">
                <button
                  className="ae-button ae-button--sm"
                  type="button"
                  onClick={() => void validateSkill()}
                  disabled={pending !== null}
                >
                  {pending === 'validate' ? 'Validating…' : 'Validate latest version'}
                </button>
                <button
                  className="ae-button ae-button--sm ae-button--quiet"
                  type="button"
                  onClick={() => void startResearch()}
                  disabled={pending !== null}
                >
                  Start research
                </button>
              </div>
              <label className="ae-field">
                <span className="ae-field__label">Research project ID</span>
                <input
                  className="ae-input"
                  value={researchId}
                  onChange={(event) => setResearchId(event.target.value)}
                  placeholder="Import a completed research report"
                />
              </label>
              <button
                className="ae-button ae-button--sm ae-button--quiet"
                type="button"
                onClick={() => void importResearch()}
                disabled={pending !== null || !researchId.trim()}
              >
                Import research evidence
              </button>
            </div>
            <div>
              <h3>Execution</h3>
              <p className="ae-fineprint">
                Active version: {selected.activeVersion ?? 'none'} · runnable:{' '}
                {selected.runnable ? 'yes' : 'no'}
              </p>
              <label className="ae-field">
                <span className="ae-field__label">Run input JSON</span>
                <textarea
                  className="ae-input ae-skillforge__textarea ae-skillforge__code"
                  value={runInput}
                  onChange={(event) => setRunInput(event.target.value)}
                  rows={5}
                />
              </label>
              <button
                className="ae-button ae-button--sm"
                type="button"
                onClick={() => void runSkill()}
                disabled={pending !== null || !selected.activeVersion || !selected.runnable}
                title={
                  selected.runnable
                    ? undefined
                    : 'Execution is blocked until an active version has passed validation and its required provider is ready.'
                }
              >
                Queue governed execution
              </button>
              <label className="ae-field">
                <span className="ae-field__label">Suspension reason</span>
                <input
                  className="ae-input"
                  value={suspendReason}
                  onChange={(event) => setSuspendReason(event.target.value)}
                  maxLength={500}
                />
              </label>
              <button
                className="ae-button ae-button--sm ae-button--quiet"
                type="button"
                onClick={() => void suspend()}
                disabled={pending !== null || suspendReason.trim().length < 3}
              >
                Suspend skill
              </button>
            </div>
          </div>

          <h3>Manifest editor</h3>
          <p className="ae-fineprint">
            Editing creates a new draft revision when the skill is active or awaiting approval.
            Permissions are frozen into each version and must be reviewed again.
          </p>
          <textarea
            className="ae-input ae-skillforge__textarea ae-skillforge__code ae-skillforge__manifest"
            value={manifestText}
            onChange={(event) => setManifestText(event.target.value)}
            rows={18}
            spellCheck={false}
          />
          <div className="ae-skillforge__actions">
            <button
              className="ae-button ae-button--sm ae-button--quiet"
              type="button"
              onClick={() => void saveManifest()}
              disabled={pending !== null}
            >
              Save manifest revision
            </button>
          </div>

          <h3>Versions</h3>
          <div className="ae-skillforge__versions">
            {selected.versions.map((version) => (
              <article key={version.id} className="ae-skillforge__version">
                <div className="ae-inline">
                  <strong>v{version.version}</strong>
                  <span className={`ae-pill ae-pill--${tone(version.status)}`}>
                    {label(version.status)}
                  </span>
                  <span className="ae-fineprint">{shortDate(version.updatedAt)}</span>
                </div>
                <p className="ae-fineprint">
                  {version.validation
                    ? `${label(version.validation.status)} · ${version.validation.errors.length} error(s) · ${version.validation.warnings.length} warning(s)`
                    : 'Not validated'}
                </p>
                <div className="ae-skillforge__actions">
                  {version.status === 'awaiting_approval' && version.validation?.activatable ? (
                    <button
                      className="ae-button ae-button--sm ae-button--quiet"
                      type="button"
                      onClick={() =>
                        void queueJob({
                          action: 'activate',
                          version: version.version,
                          validationHash: version.validation!.validationHash,
                        })
                      }
                      disabled={pending !== null}
                    >
                      Activate v{version.version}
                    </button>
                  ) : null}
                  {version.activatedAt &&
                  version.validation?.activatable &&
                  selected.activeVersion !== null &&
                  selected.activeVersion !== version.version ? (
                    <button
                      className="ae-button ae-button--sm ae-button--quiet"
                      type="button"
                      onClick={() =>
                        void queueJob({
                          action: 'rollback',
                          version: version.version,
                          reason: 'Owner selected a previously validated version.',
                        })
                      }
                      disabled={pending !== null}
                    >
                      Roll back to v{version.version}
                    </button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>

          <h3>Recent execution history</h3>
          {selected.runs.length ? (
            <ul className="ae-skillforge__runs">
              {selected.runs.slice(0, 8).map((run) => (
                <li key={run.id}>
                  <span className={`ae-pill ae-pill--${tone(run.status)}`}>
                    {label(run.status)}
                  </span>
                  <span className="ae-fineprint">
                    v{run.skillVersion} · {shortDate(run.createdAt)} · job {run.jobId ?? 'none'}
                  </span>
                  {run.errorDetail ? <p className="ae-fineprint">{run.errorDetail}</p> : null}
                  {run.output ? (
                    <pre className="ae-skillforge__pre">{JSON.stringify(run.output, null, 2)}</pre>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="ae-fineprint">No executions recorded.</p>
          )}

          <h3>Audit history</h3>
          <ul className="ae-skillforge__events">
            {selected.events.slice(0, 12).map((event) => (
              <li key={event.id}>
                <strong>{event.eventType}</strong>
                <span className="ae-fineprint">
                  {' '}
                  · {shortDate(event.createdAt)} · {event.actor}
                </span>
              </li>
            ))}
          </ul>
          {selected.dependencies.length ? (
            <>
              <h3>Dependencies</h3>
              <ul className="ae-skillforge__events">
                {selected.dependencies.map((dependency) => (
                  <li key={dependency.skillId}>
                    <strong>{dependency.name ?? dependency.skillId}</strong>
                    <span
                      className={`ae-pill ae-pill--${dependency.compatible ? 'positive' : 'danger'}`}
                    >
                      {dependency.compatible ? 'compatible' : 'blocked'}
                    </span>
                    <span className="ae-fineprint"> {dependency.detail}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </section>
      ) : (
        <p className="ae-fineprint">Select a skill to open its governed workspace.</p>
      )}

      <section className="ae-card ae-skillforge__section" aria-labelledby="skillforge-gaps-history">
        <div className="ae-personal__head">
          <div>
            <p className="ae-eyebrow">Evidence</p>
            <h2 className="ae-card__title" id="skillforge-gaps-history">
              Recent gap reports
            </h2>
            <p className="ae-card__body">
              Gap analysis is deterministic keyword matching over the live registry. It is not proof
              that a capability is impossible.
            </p>
          </div>
        </div>
        {gaps.length ? (
          <ul className="ae-skillforge__events">
            {gaps.slice(0, 10).map((report) => (
              <li key={report.id ?? report.createdAt}>
                <strong>{report.request.slice(0, 120)}</strong>
                <span className="ae-fineprint">
                  {' '}
                  · {shortDate(report.createdAt)} ·{' '}
                  {report.canBridgeWithSkill ? 'bridgeable logic gap' : 'provider/config blocked'}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ae-fineprint">No gap reports yet.</p>
        )}
      </section>

      <p className="ae-fineprint">
        Draft-only types: api adapter, integration, development workflow and code. The bounded
        runtime never executes generated code. Manage approvals in <Link href="/jobs">Jobs</Link>{' '}
        and optional research in <Link href="/research">Research</Link>.
      </p>
    </div>
  );
}
