/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the repository contract stays Promise-based for future stores. */
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';
import { NotFoundError } from '@/lib/platform/errors';

import type {
  CreateCitationRecordInput,
  CreateEventRecordInput,
  CreateEvidenceRecordInput,
  CreateFindingRecordInput,
  CreateProjectRecordInput,
  CreateQuestionRecordInput,
  CreateReportRecordInput,
  CreateSearchRecordInput,
  CreateSourceRecordInput,
  ListResearchOptions,
  ResearchCitationRecord,
  ResearchDetail,
  ResearchEventRecord,
  ResearchEvidenceRecord,
  ResearchFindingRecord,
  ResearchListResult,
  ResearchPlan,
  ResearchProgress,
  ResearchProjectRecord,
  ResearchQuestion,
  ResearchReportRecord,
  ResearchRepository,
  ResearchScope,
  ResearchSearchRecord,
  ResearchSourceAssessment,
  ResearchSourceRecord,
  ResearchStorageStatus,
  UpdateProjectRecordInput,
} from './types';

function now(): string {
  return new Date().toISOString();
}

function json<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

interface ProjectRow {
  id: string;
  owner_id: string;
  title: string;
  objective: string;
  research_type: ResearchProjectRecord['researchType'];
  mode: ResearchProjectRecord['mode'];
  status: ResearchProjectRecord['status'];
  stage: ResearchProjectRecord['stage'];
  scope_json: string;
  plan_json: string;
  progress_json: string;
  limitations_json: string;
  provider: string | null;
  model: string | null;
  search_provider: string | null;
  parent_research_id: string | null;
  correlation_id: string;
  idempotency_key: string | null;
  report_version: number;
  cancel_requested: number;
  error_code: string | null;
  error_detail: string | null;
  started_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  archived_at: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface QuestionRow {
  id: string;
  research_id: string;
  owner_id: string;
  sequence: number;
  question: string;
  rationale: string;
  source_types_json: string;
  status: ResearchQuestion['status'];
  answer: string | null;
  created_at: string;
  updated_at: string;
}

interface SearchRow {
  id: string;
  research_id: string;
  owner_id: string;
  question_id: string | null;
  query: string;
  provider: string;
  status: ResearchSearchRecord['status'];
  result_count: number;
  error_code: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

interface SourceRow {
  id: string;
  research_id: string;
  owner_id: string;
  question_id: string | null;
  kind: ResearchSourceRecord['kind'];
  url: string | null;
  canonical_url: string | null;
  title: string;
  publisher: string | null;
  published_at: string | null;
  source_updated_at: string | null;
  retrieved_at: string;
  verification: ResearchSourceRecord['verification'];
  category: ResearchSourceRecord['category'];
  primary_source: number;
  reliability: ResearchSourceRecord['reliability'];
  staleness: ResearchSourceRecord['staleness'];
  suspicious_content: number;
  assessment_json: string;
  excerpt: string;
  content_hash: string | null;
  content_chars: number;
  state: ResearchSourceRecord['state'];
  error_code: string | null;
  created_at: string;
}

interface EvidenceRow {
  id: string;
  research_id: string;
  owner_id: string;
  source_id: string;
  question_id: string | null;
  claim: string;
  excerpt: string;
  location: string;
  extraction_method: string;
  verification_state: ResearchEvidenceRecord['verificationState'];
  confidence: ResearchEvidenceRecord['confidence'];
  created_at: string;
}

interface FindingRow {
  id: string;
  research_id: string;
  owner_id: string;
  question_id: string | null;
  statement: string;
  status: ResearchFindingRecord['status'];
  confidence: ResearchFindingRecord['confidence'];
  evidence_ids_json: string;
  conflict_json: string;
  created_at: string;
  updated_at: string;
}

interface CitationRow {
  id: string;
  research_id: string;
  owner_id: string;
  evidence_id: string;
  source_id: string;
  claim: string;
  created_at: string;
}

interface ReportRow {
  id: string;
  research_id: string;
  owner_id: string;
  version: number;
  markdown: string;
  findings_json: string;
  limitations_json: string;
  citations_json: string;
  generated_at: string;
  created_at: string;
}

interface EventRow {
  id: string;
  research_id: string;
  owner_id: string;
  topic: string;
  stage: ResearchEventRecord['stage'];
  payload_json: string;
  correlation_id: string;
  created_at: string;
}

function toProject(row: ProjectRow): ResearchProjectRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    title: row.title,
    objective: row.objective,
    researchType: row.research_type,
    mode: row.mode,
    status: row.status,
    stage: row.stage,
    scope: json<ResearchScope>(row.scope_json, {
      geographic: null,
      timeRange: null,
      freshness: 'unspecified',
      sourceCategories: [],
      notes: [],
    }),
    plan: json<ResearchPlan>(row.plan_json, {
      objective: row.objective,
      title: row.title,
      researchType: row.research_type,
      mode: row.mode,
      scope: {
        geographic: null,
        timeRange: null,
        freshness: 'unspecified',
        sourceCategories: [],
        notes: [],
      },
      questions: [],
      requiredEvidence: [],
      sourceCategories: [],
      deliverables: [],
      limitations: [],
      methodology: '',
      requiresClarification: false,
      clarificationQuestion: null,
    }),
    progress: json<ResearchProgress>(row.progress_json, {
      stage: row.stage,
      message: 'No progress recorded.',
      questionsTotal: 0,
      questionsCompleted: 0,
      searchesCompleted: 0,
      searchesFailed: 0,
      sourcesDiscovered: 0,
      sourcesRetrieved: 0,
      sourcesUnavailable: 0,
      evidenceCount: 0,
      conflicts: 0,
      updatedAt: row.updated_at,
    }),
    limitations: json<string[]>(row.limitations_json, []),
    provider: row.provider,
    model: row.model,
    searchProvider: row.search_provider,
    parentResearchId: row.parent_research_id,
    correlationId: row.correlation_id,
    idempotencyKey: row.idempotency_key,
    reportVersion: row.report_version,
    cancelRequested: row.cancel_requested === 1,
    errorCode: row.error_code,
    errorDetail: row.error_detail,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    cancelledAt: row.cancelled_at,
    archivedAt: row.archived_at,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toQuestion(row: QuestionRow): ResearchQuestion {
  return {
    id: row.id,
    researchId: row.research_id,
    ownerId: row.owner_id,
    sequence: row.sequence,
    question: row.question,
    rationale: row.rationale,
    sourceTypes: json(row.source_types_json, []),
    status: row.status,
    answer: row.answer,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toSearch(row: SearchRow): ResearchSearchRecord {
  return {
    id: row.id,
    researchId: row.research_id,
    ownerId: row.owner_id,
    questionId: row.question_id,
    query: row.query,
    provider: row.provider,
    status: row.status,
    resultCount: row.result_count,
    errorCode: row.error_code,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    createdAt: row.created_at,
  };
}

function toSource(row: SourceRow): ResearchSourceRecord {
  return {
    id: row.id,
    researchId: row.research_id,
    ownerId: row.owner_id,
    questionId: row.question_id,
    kind: row.kind,
    url: row.url,
    canonicalUrl: row.canonical_url,
    title: row.title,
    publisher: row.publisher,
    publishedAt: row.published_at,
    sourceUpdatedAt: row.source_updated_at,
    retrievedAt: row.retrieved_at,
    verification: row.verification,
    category: row.category,
    primarySource: row.primary_source === 1,
    reliability: row.reliability,
    staleness: row.staleness,
    suspiciousContent: row.suspicious_content === 1,
    assessment: json<ResearchSourceAssessment>(row.assessment_json, {
      category: row.category,
      primarySource: row.primary_source === 1,
      reliability: row.reliability,
      independenceKey: row.id,
      staleness: row.staleness,
      suspiciousContent: row.suspicious_content === 1,
      rationale: [],
    }),
    excerpt: row.excerpt,
    contentHash: row.content_hash,
    contentChars: row.content_chars,
    state: row.state,
    errorCode: row.error_code,
    createdAt: row.created_at,
  };
}

function toEvidence(row: EvidenceRow): ResearchEvidenceRecord {
  return {
    id: row.id,
    researchId: row.research_id,
    ownerId: row.owner_id,
    sourceId: row.source_id,
    questionId: row.question_id,
    claim: row.claim,
    excerpt: row.excerpt,
    location: row.location,
    extractionMethod: row.extraction_method,
    verificationState: row.verification_state,
    confidence: row.confidence,
    createdAt: row.created_at,
  };
}

function toFinding(row: FindingRow): ResearchFindingRecord {
  return {
    id: row.id,
    researchId: row.research_id,
    ownerId: row.owner_id,
    questionId: row.question_id,
    statement: row.statement,
    status: row.status,
    confidence: row.confidence,
    evidenceIds: json(row.evidence_ids_json, []),
    conflict: json(row.conflict_json, null),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toCitation(row: CitationRow): ResearchCitationRecord {
  return {
    id: row.id,
    researchId: row.research_id,
    ownerId: row.owner_id,
    evidenceId: row.evidence_id,
    sourceId: row.source_id,
    claim: row.claim,
    createdAt: row.created_at,
  };
}

function toReport(row: ReportRow): ResearchReportRecord {
  return {
    id: row.id,
    researchId: row.research_id,
    ownerId: row.owner_id,
    version: row.version,
    markdown: row.markdown,
    findings: json(row.findings_json, []),
    limitations: json(row.limitations_json, []),
    citations: json(row.citations_json, []),
    generatedAt: row.generated_at,
    createdAt: row.created_at,
  };
}

function toEvent(row: EventRow): ResearchEventRecord {
  return {
    id: row.id,
    researchId: row.research_id,
    ownerId: row.owner_id,
    topic: row.topic,
    stage: row.stage,
    payload: json(row.payload_json, {}),
    correlationId: row.correlation_id,
    createdAt: row.created_at,
  };
}

function db(): DatabaseSync {
  return getDatabase();
}

export function createSqliteResearchRepository(): ResearchRepository {
  return {
    async describe(ownerId?: string): Promise<ResearchStorageStatus> {
      try {
        const where = ownerId
          ? 'WHERE owner_id = ? AND deleted_at IS NULL'
          : 'WHERE deleted_at IS NULL';
        const params = ownerId ? [ownerId] : [];
        const projects = db()
          .prepare(`SELECT COUNT(*) AS count FROM research_projects ${where}`)
          .get(...params) as { count: number };
        const sources = db()
          .prepare(
            ownerId
              ? 'SELECT COUNT(*) AS count FROM research_sources WHERE owner_id = ?'
              : 'SELECT COUNT(*) AS count FROM research_sources',
          )
          .get(...params) as { count: number };
        const evidence = db()
          .prepare(
            ownerId
              ? 'SELECT COUNT(*) AS count FROM research_evidence WHERE owner_id = ?'
              : 'SELECT COUNT(*) AS count FROM research_evidence',
          )
          .get(...params) as { count: number };
        return {
          state: 'ready',
          detail: `${projects.count} research project${projects.count === 1 ? '' : 's'}, ${sources.count} source${sources.count === 1 ? '' : 's'}, ${evidence.count} evidence record${evidence.count === 1 ? '' : 's'}.`,
          projects: projects.count,
          sources: sources.count,
          evidence: evidence.count,
        };
      } catch {
        return {
          state: 'error',
          detail: 'Research storage could not be read.',
          projects: 0,
          sources: 0,
          evidence: 0,
        };
      }
    },

    async createProject(input: CreateProjectRecordInput) {
      db()
        .prepare(
          `INSERT INTO research_projects (
            id, owner_id, title, objective, research_type, mode, status, stage,
            scope_json, plan_json, progress_json, limitations_json, provider, model,
            search_provider, parent_research_id, correlation_id, idempotency_key,
            report_version, cancel_requested, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
        )
        .run(
          input.id,
          input.ownerId,
          input.title,
          input.objective,
          input.researchType,
          input.mode,
          input.status,
          input.stage,
          JSON.stringify(input.scope),
          JSON.stringify(input.plan),
          JSON.stringify({
            stage: input.stage,
            message: 'Research project created.',
            questionsTotal: 0,
            questionsCompleted: 0,
            searchesCompleted: 0,
            searchesFailed: 0,
            sourcesDiscovered: 0,
            sourcesRetrieved: 0,
            sourcesUnavailable: 0,
            evidenceCount: 0,
            conflicts: 0,
            updatedAt: input.updatedAt,
          } satisfies ResearchProgress),
          JSON.stringify(input.limitations),
          input.provider,
          input.model,
          input.searchProvider,
          input.parentResearchId,
          input.correlationId,
          input.idempotencyKey,
          input.createdAt,
          input.updatedAt,
        );
      const project = await this.getProject(input.ownerId, input.id);
      if (!project) throw new NotFoundError('Research project not found after creation.');
      return project;
    },

    async updateProject(ownerId, researchId, patch: UpdateProjectRecordInput) {
      const fields: string[] = [];
      const params: Array<string | number | null> = [];
      const set = (column: string, value: string | number | null) => {
        fields.push(`${column} = ?`);
        params.push(value);
      };
      if (patch.title !== undefined) set('title', patch.title);
      if (patch.objective !== undefined) set('objective', patch.objective);
      if (patch.mode !== undefined) set('mode', patch.mode);
      if (patch.status !== undefined) set('status', patch.status);
      if (patch.stage !== undefined) set('stage', patch.stage);
      if (patch.scope !== undefined) set('scope_json', JSON.stringify(patch.scope));
      if (patch.plan !== undefined) set('plan_json', JSON.stringify(patch.plan));
      if (patch.progress !== undefined) set('progress_json', JSON.stringify(patch.progress));
      if (patch.limitations !== undefined)
        set('limitations_json', JSON.stringify(patch.limitations));
      if (patch.provider !== undefined) set('provider', patch.provider);
      if (patch.model !== undefined) set('model', patch.model);
      if (patch.searchProvider !== undefined) set('search_provider', patch.searchProvider);
      if (patch.reportVersion !== undefined) set('report_version', patch.reportVersion);
      if (patch.cancelRequested !== undefined)
        set('cancel_requested', patch.cancelRequested ? 1 : 0);
      if (patch.errorCode !== undefined) set('error_code', patch.errorCode);
      if (patch.errorDetail !== undefined) set('error_detail', patch.errorDetail);
      if (patch.startedAt !== undefined) set('started_at', patch.startedAt);
      if (patch.completedAt !== undefined) set('completed_at', patch.completedAt);
      if (patch.cancelledAt !== undefined) set('cancelled_at', patch.cancelledAt);
      if (patch.archivedAt !== undefined) set('archived_at', patch.archivedAt);
      if (patch.deletedAt !== undefined) set('deleted_at', patch.deletedAt);
      set('updated_at', patch.updatedAt ?? now());
      params.push(ownerId, researchId);
      const result = db()
        .prepare(`UPDATE research_projects SET ${fields.join(', ')} WHERE owner_id = ? AND id = ?`)
        .run(...params);
      if (Number(result.changes) === 0) throw new NotFoundError('Research project not found.');
      const project = await this.getProject(ownerId, researchId);
      if (!project) throw new NotFoundError('Research project not found.');
      return project;
    },

    async getProject(ownerId, researchId) {
      const row = db()
        .prepare(
          'SELECT * FROM research_projects WHERE owner_id = ? AND id = ? AND deleted_at IS NULL',
        )
        .get(ownerId, researchId) as ProjectRow | undefined;
      return row ? toProject(row) : null;
    },

    async listProjects(ownerId, options: ListResearchOptions = {}): Promise<ResearchListResult> {
      const conditions = ['owner_id = ?', 'deleted_at IS NULL'];
      const params: Array<string | number> = [ownerId];
      if (!options.includeArchived) conditions.push("status <> 'archived' AND archived_at IS NULL");
      if (options.status) {
        conditions.push('status = ?');
        params.push(options.status);
      }
      const limit = Math.min(100, Math.max(1, options.limit ?? 50));
      const rows = db()
        .prepare(
          `SELECT * FROM research_projects WHERE ${conditions.join(' AND ')}
           ORDER BY updated_at DESC LIMIT ?`,
        )
        .all(...params, limit) as unknown as ProjectRow[];
      return { items: rows.map(toProject), total: rows.length };
    },

    async replaceQuestions(ownerId, researchId, questions: readonly CreateQuestionRecordInput[]) {
      db().exec('BEGIN IMMEDIATE');
      try {
        db()
          .prepare('DELETE FROM research_questions WHERE owner_id = ? AND research_id = ?')
          .run(ownerId, researchId);
        const insert = db().prepare(
          `INSERT INTO research_questions (
            id, research_id, owner_id, sequence, question, rationale, source_types_json,
            status, answer, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const question of questions) {
          insert.run(
            question.id,
            question.researchId,
            question.ownerId,
            question.sequence,
            question.question,
            question.rationale,
            JSON.stringify(question.sourceTypes),
            question.status,
            question.answer,
            question.createdAt,
            question.updatedAt,
          );
        }
        db().exec('COMMIT');
      } catch (error) {
        db().exec('ROLLBACK');
        throw error;
      }
      return this.listQuestions(ownerId, researchId);
    },

    async listQuestions(ownerId, researchId) {
      const rows = db()
        .prepare(
          'SELECT * FROM research_questions WHERE owner_id = ? AND research_id = ? ORDER BY sequence ASC',
        )
        .all(ownerId, researchId) as unknown as QuestionRow[];
      return rows.map(toQuestion);
    },

    async updateQuestion(ownerId, questionId, patch) {
      const fields: string[] = [];
      const params: Array<string | null> = [];
      if (patch.status !== undefined) {
        fields.push('status = ?');
        params.push(patch.status);
      }
      if (patch.answer !== undefined) {
        fields.push('answer = ?');
        params.push(patch.answer);
      }
      fields.push('updated_at = ?');
      params.push(now());
      params.push(ownerId, questionId);
      const result = db()
        .prepare(`UPDATE research_questions SET ${fields.join(', ')} WHERE owner_id = ? AND id = ?`)
        .run(...params);
      if (Number(result.changes) === 0) return null;
      const row = db()
        .prepare('SELECT * FROM research_questions WHERE owner_id = ? AND id = ?')
        .get(ownerId, questionId) as QuestionRow | undefined;
      return row ? toQuestion(row) : null;
    },

    async createSearch(input: CreateSearchRecordInput) {
      db()
        .prepare(
          `INSERT INTO research_searches (
            id, research_id, owner_id, question_id, query, provider, status,
            result_count, error_code, started_at, completed_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.researchId,
          input.ownerId,
          input.questionId,
          input.query,
          input.provider,
          input.status,
          input.resultCount,
          input.errorCode,
          input.startedAt,
          input.completedAt,
          input.createdAt,
        );
      const row = db()
        .prepare('SELECT * FROM research_searches WHERE owner_id = ? AND id = ?')
        .get(input.ownerId, input.id) as SearchRow | undefined;
      if (!row) throw new NotFoundError('Research search not found.');
      return toSearch(row);
    },

    async updateSearch(ownerId, searchId, patch) {
      const fields: string[] = [];
      const params: Array<string | number | null> = [];
      if (patch.status !== undefined) {
        fields.push('status = ?');
        params.push(patch.status);
      }
      if (patch.resultCount !== undefined) {
        fields.push('result_count = ?');
        params.push(patch.resultCount);
      }
      if (patch.errorCode !== undefined) {
        fields.push('error_code = ?');
        params.push(patch.errorCode);
      }
      if (patch.completedAt !== undefined) {
        fields.push('completed_at = ?');
        params.push(patch.completedAt);
      }
      if (fields.length === 0) return null;
      params.push(ownerId, searchId);
      const result = db()
        .prepare(`UPDATE research_searches SET ${fields.join(', ')} WHERE owner_id = ? AND id = ?`)
        .run(...params);
      if (Number(result.changes) === 0) return null;
      const row = db()
        .prepare('SELECT * FROM research_searches WHERE owner_id = ? AND id = ?')
        .get(ownerId, searchId) as SearchRow | undefined;
      return row ? toSearch(row) : null;
    },

    async listSearches(ownerId, researchId) {
      const rows = db()
        .prepare(
          'SELECT * FROM research_searches WHERE owner_id = ? AND research_id = ? ORDER BY created_at ASC',
        )
        .all(ownerId, researchId) as unknown as SearchRow[];
      return rows.map(toSearch);
    },

    async createSource(input: CreateSourceRecordInput) {
      db()
        .prepare(
          `INSERT INTO research_sources (
            id, research_id, owner_id, question_id, kind, url, canonical_url, title, publisher,
            published_at, source_updated_at, retrieved_at, verification, category, primary_source,
            reliability, staleness, suspicious_content, assessment_json, excerpt, content_hash,
            content_chars, state, error_code, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.researchId,
          input.ownerId,
          input.questionId,
          input.kind,
          input.url,
          input.canonicalUrl,
          input.title,
          input.publisher,
          input.publishedAt,
          input.sourceUpdatedAt,
          input.retrievedAt,
          input.verification,
          input.assessment.category,
          input.assessment.primarySource ? 1 : 0,
          input.assessment.reliability,
          input.assessment.staleness,
          input.assessment.suspiciousContent ? 1 : 0,
          JSON.stringify(input.assessment),
          input.excerpt,
          input.contentHash,
          input.contentChars,
          input.state,
          input.errorCode,
          input.createdAt,
        );
      const row = db()
        .prepare('SELECT * FROM research_sources WHERE owner_id = ? AND id = ?')
        .get(input.ownerId, input.id) as SourceRow | undefined;
      if (!row) throw new NotFoundError('Research source not found.');
      return toSource(row);
    },

    async listSources(ownerId, researchId) {
      const rows = db()
        .prepare(
          'SELECT * FROM research_sources WHERE owner_id = ? AND research_id = ? ORDER BY created_at ASC',
        )
        .all(ownerId, researchId) as unknown as SourceRow[];
      return rows.map(toSource);
    },

    async getSource(ownerId, sourceId) {
      const row = db()
        .prepare('SELECT * FROM research_sources WHERE owner_id = ? AND id = ?')
        .get(ownerId, sourceId) as SourceRow | undefined;
      return row ? toSource(row) : null;
    },

    async createEvidence(input: CreateEvidenceRecordInput) {
      db()
        .prepare(
          `INSERT INTO research_evidence (
            id, research_id, owner_id, source_id, question_id, claim, excerpt, location,
            extraction_method, verification_state, confidence, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.researchId,
          input.ownerId,
          input.sourceId,
          input.questionId,
          input.claim,
          input.excerpt,
          input.location,
          input.extractionMethod,
          input.verificationState,
          input.confidence,
          input.createdAt,
        );
      const row = db()
        .prepare('SELECT * FROM research_evidence WHERE owner_id = ? AND id = ?')
        .get(input.ownerId, input.id) as EvidenceRow | undefined;
      if (!row) throw new NotFoundError('Research evidence not found.');
      return toEvidence(row);
    },

    async listEvidence(ownerId, researchId) {
      const rows = db()
        .prepare(
          'SELECT * FROM research_evidence WHERE owner_id = ? AND research_id = ? ORDER BY created_at ASC',
        )
        .all(ownerId, researchId) as unknown as EvidenceRow[];
      return rows.map(toEvidence);
    },

    async createFinding(input: CreateFindingRecordInput) {
      db()
        .prepare(
          `INSERT INTO research_findings (
            id, research_id, owner_id, question_id, statement, status, confidence,
            evidence_ids_json, conflict_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.researchId,
          input.ownerId,
          input.questionId,
          input.statement,
          input.status,
          input.confidence,
          JSON.stringify(input.evidenceIds),
          JSON.stringify(input.conflict),
          input.createdAt,
          input.updatedAt,
        );
      const row = db()
        .prepare('SELECT * FROM research_findings WHERE owner_id = ? AND id = ?')
        .get(input.ownerId, input.id) as FindingRow | undefined;
      if (!row) throw new NotFoundError('Research finding not found.');
      return toFinding(row);
    },

    async listFindings(ownerId, researchId) {
      const rows = db()
        .prepare(
          'SELECT * FROM research_findings WHERE owner_id = ? AND research_id = ? ORDER BY created_at ASC',
        )
        .all(ownerId, researchId) as unknown as FindingRow[];
      return rows.map(toFinding);
    },

    async createCitation(input: CreateCitationRecordInput) {
      db()
        .prepare(
          `INSERT INTO research_citations (
            id, research_id, owner_id, evidence_id, source_id, claim, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.researchId,
          input.ownerId,
          input.evidenceId,
          input.sourceId,
          input.claim,
          input.createdAt,
        );
      const row = db()
        .prepare('SELECT * FROM research_citations WHERE owner_id = ? AND id = ?')
        .get(input.ownerId, input.id) as CitationRow | undefined;
      if (!row) throw new NotFoundError('Research citation not found.');
      return toCitation(row);
    },

    async listCitations(ownerId, researchId) {
      const rows = db()
        .prepare(
          'SELECT * FROM research_citations WHERE owner_id = ? AND research_id = ? ORDER BY created_at ASC',
        )
        .all(ownerId, researchId) as unknown as CitationRow[];
      return rows.map(toCitation);
    },

    async createReport(input: CreateReportRecordInput) {
      db()
        .prepare(
          `INSERT INTO research_reports (
            id, research_id, owner_id, version, markdown, findings_json, limitations_json,
            citations_json, generated_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.researchId,
          input.ownerId,
          input.version,
          input.markdown,
          JSON.stringify(input.findings),
          JSON.stringify(input.limitations),
          JSON.stringify(input.citations),
          input.generatedAt,
          input.createdAt,
        );
      const row = db()
        .prepare('SELECT * FROM research_reports WHERE owner_id = ? AND id = ?')
        .get(input.ownerId, input.id) as ReportRow | undefined;
      if (!row) throw new NotFoundError('Research report not found.');
      return toReport(row);
    },

    async listReports(ownerId, researchId) {
      const rows = db()
        .prepare(
          'SELECT * FROM research_reports WHERE owner_id = ? AND research_id = ? ORDER BY version DESC',
        )
        .all(ownerId, researchId) as unknown as ReportRow[];
      return rows.map(toReport);
    },

    async searchReports(ownerId, query, limit = 5) {
      const term = `%${query.trim().replace(/[%_]/g, ' ')}%`;
      const rows = db()
        .prepare(
          `SELECT * FROM research_reports WHERE owner_id = ? AND markdown LIKE ?
           ORDER BY version DESC, generated_at DESC LIMIT ?`,
        )
        .all(ownerId, term, Math.min(20, Math.max(1, limit))) as unknown as ReportRow[];
      return rows.map(toReport);
    },

    async appendEvent(input: CreateEventRecordInput) {
      db()
        .prepare(
          `INSERT INTO research_events (
            id, research_id, owner_id, topic, stage, payload_json, correlation_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.researchId,
          input.ownerId,
          input.topic,
          input.stage,
          JSON.stringify(input.payload),
          input.correlationId,
          input.createdAt,
        );
      const row = db()
        .prepare('SELECT * FROM research_events WHERE owner_id = ? AND id = ?')
        .get(input.ownerId, input.id) as EventRow | undefined;
      if (!row) throw new NotFoundError('Research event not found.');
      return toEvent(row);
    },

    async listEvents(ownerId, researchId, limit = 100) {
      const rows = db()
        .prepare(
          `SELECT * FROM research_events WHERE owner_id = ? AND research_id = ?
           ORDER BY created_at DESC LIMIT ?`,
        )
        .all(ownerId, researchId, Math.min(200, Math.max(1, limit))) as unknown as EventRow[];
      return rows.reverse().map(toEvent);
    },
  };
}

export async function detailFor(
  repository: ResearchRepository,
  ownerId: string,
  researchId: string,
): Promise<ResearchDetail | null> {
  const project = await repository.getProject(ownerId, researchId);
  if (!project) return null;
  const [questions, searches, sources, evidence, findings, citations, reports, events] =
    await Promise.all([
      repository.listQuestions(ownerId, researchId),
      repository.listSearches(ownerId, researchId),
      repository.listSources(ownerId, researchId),
      repository.listEvidence(ownerId, researchId),
      repository.listFindings(ownerId, researchId),
      repository.listCitations(ownerId, researchId),
      repository.listReports(ownerId, researchId),
      repository.listEvents(ownerId, researchId),
    ]);
  const latestReport = reports[0] ?? null;
  return {
    ...project,
    questions,
    searches,
    sources,
    evidence,
    findings: latestReport?.findings ?? findings,
    citations: latestReport?.citations ?? citations,
    reports,
    latestReport,
    events,
  };
}

let repository: ResearchRepository | null = null;

export function getResearchRepository(): ResearchRepository {
  repository ??= createSqliteResearchRepository();
  return repository;
}

export function resetResearchRepositoryForTests(): void {
  repository = null;
}
