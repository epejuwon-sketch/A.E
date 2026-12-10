import { getServerEnv } from '@/lib/platform/env';

import { discoveryKindFor } from './discovery';
import type {
  ResearchFreshness,
  ResearchMode,
  ResearchPlan,
  ResearchScope,
  ResearchSourceCategory,
  ResearchType,
} from './types';

interface TemplateQuestion {
  question: string;
  rationale: string;
  sourceTypes: ResearchSourceCategory[];
}

const GOVERNMENT: ResearchSourceCategory[] = ['government', 'official', 'news'];
const OFFICIAL: ResearchSourceCategory[] = ['official', 'government', 'reference'];
const MARKET: ResearchSourceCategory[] = ['official', 'industry', 'news', 'academic'];
const TECHNICAL: ResearchSourceCategory[] = ['official', 'academic', 'community', 'reference'];
const SCIENTIFIC: ResearchSourceCategory[] = ['academic', 'government', 'reference'];
const REGULATORY: ResearchSourceCategory[] = ['government', 'official', 'news'];
const COMPARATIVE: ResearchSourceCategory[] = ['official', 'news', 'industry', 'reference'];

function has(text: string, pattern: RegExp): boolean {
  return pattern.test(text);
}

export function classifyResearchType(objective: string): ResearchType {
  const text = objective.toLowerCase();
  if (
    has(
      text,
      /\bmy project\b|\bour project\b|previous research|earlier investigation|what do you remember|project status|a e project|internal knowledge|conversation history/,
    )
  ) {
    return 'internal_project';
  }
  if (
    has(
      text,
      /funding|grant|investor|investment|loan|accelerator|incubator|opportunit|application deadline|capital raise/,
    )
  ) {
    return 'funding';
  }
  if (
    has(
      text,
      /\bdocumentation|\bdocs\b|\bapi reference|\bmanual\b|\bguide\b|\bchangelog\b|\brelease notes\b/,
    )
  ) {
    return 'technical';
  }
  if (
    has(
      text,
      /\bacademic|paper|journal|peer.review|preprint|conference proceedings|systematic review\b/,
    )
  ) {
    return 'scientific';
  }
  if (has(text, /due diligence|background check|ownership structure|legal risk|financial risk/)) {
    return 'due_diligence';
  }
  if (has(text, /competitor|competitive landscape|rival|market position/)) {
    return 'competitor';
  }
  if (has(text, /compare|comparison|versus|\bvs\.?\b|difference between|trade.?off/)) {
    return 'comparative';
  }
  if (has(text, /market|industry|sector|landscape|demand|market size|pricing trend/)) {
    return 'market';
  }
  if (
    has(
      text,
      /company|startup|business|founder|ceo|leadership|acquire|acquisition|organisation|organization/,
    )
  ) {
    return 'company';
  }
  if (has(text, /product|specification|\bspecs\b|pricing|availability|device|software|app\b/)) {
    return 'product';
  }
  if (has(text, /regulation|regulatory|policy|compliance|law\b|legal|licen[cs]e|statute/)) {
    return 'regulatory';
  }
  if (
    has(
      text,
      /scientific|study|research paper|peer.review|clinical|biology|physics|chemistry|consensus/,
    )
  ) {
    return 'scientific';
  }
  if (has(text, /history|historical|timeline|origin|past/)) {
    return 'historical';
  }
  if (
    has(
      text,
      /framework|architecture|\bapi\b|database|library|technical|engineering|implementation|technology/,
    )
  ) {
    return 'technical';
  }
  if (
    has(
      text,
      /\bnews\b|\blatest\b|\brecent\b|\bannouncement\b|\bheadline\b|\bbreaking\b|\bdevelopments?\b/,
    )
  ) {
    return 'factual';
  }
  if (has(text, /^what|^who|^when|^where|^how many|^how much|fact|current\b/)) {
    return 'factual';
  }
  return 'general';
}

export function detectMode(objective: string, type: ResearchType): ResearchMode {
  if (type === 'internal_project') return 'internal';
  if (
    has(
      objective,
      /\bmy\b|\bour\b|internal|previous research|earlier investigation|what do you remember/,
    )
  ) {
    return 'internal';
  }
  return 'hybrid';
}

export function detectGeography(objective: string): string | null {
  const text = objective.toLowerCase();
  const places = [
    'nigeria',
    'africa',
    'ghana',
    'kenya',
    'south africa',
    'united kingdom',
    'uk',
    'united states',
    'usa',
    'europe',
    'asia',
    'india',
    'canada',
    'australia',
    'global',
  ];
  const aliases: Record<string, string> = {
    nigerian: 'nigeria',
    british: 'united kingdom',
    american: 'united states',
    ghanaian: 'ghana',
    kenyan: 'kenya',
    indian: 'india',
    canadian: 'canada',
    australian: 'australia',
    european: 'europe',
    asian: 'asia',
    african: 'africa',
  };
  for (const [alias, place] of Object.entries(aliases)) {
    if (new RegExp(`\\b${alias}\\b`).test(text)) return place;
  }
  return (
    places.find((place) => new RegExp(`\\b${place.replace(' ', '\\s+')}\\b`).test(text)) ?? null
  );
}

export function detectTimeRange(objective: string): string | null {
  const text = objective.toLowerCase();
  const relative = text.match(/\b(last|past|next)\s+(\d+)\s+(day|week|month|year)s?\b/);
  if (relative) return relative[0];
  const year = text.match(/\b(19|20)\d{2}\b/);
  if (year) return year[0];
  if (/\bcurrent|currently|latest|today|now\b/.test(text)) return 'current';
  if (/\bhistorical|history|past\b/.test(text)) return 'historical';
  return null;
}

function freshnessFor(type: ResearchType, objective: string): ResearchFreshness {
  if (type === 'historical') return 'historical';
  if (type === 'internal_project') return 'mixed';
  if (type === 'scientific') return 'mixed';
  if (has(objective, /historical|history|past|archive/)) return 'historical';
  if (type === 'general' && !has(objective, /current|latest|today|now|recent/))
    return 'unspecified';
  return 'current';
}

function sourceCategoriesFor(type: ResearchType): ResearchSourceCategory[] {
  switch (type) {
    case 'funding':
      return ['government', 'official', 'news', 'industry'];
    case 'company':
      return ['official', 'news', 'government', 'reference'];
    case 'market':
      return MARKET;
    case 'product':
      return ['official', 'reference', 'news', 'community'];
    case 'competitor':
      return ['official', 'news', 'industry', 'reference'];
    case 'technical':
      return TECHNICAL;
    case 'scientific':
      return SCIENTIFIC;
    case 'regulatory':
      return REGULATORY;
    case 'historical':
      return ['government', 'academic', 'reference', 'news'];
    case 'comparative':
      return COMPARATIVE;
    case 'due_diligence':
      return ['official', 'government', 'news', 'reference'];
    case 'internal_project':
      return ['internal'];
    case 'factual':
      return ['official', 'government', 'reference', 'news'];
    default:
      return ['official', 'government', 'reference', 'news', 'academic'];
  }
}

function questionsFor(type: ResearchType, topic: string): TemplateQuestion[] {
  const question = (text: string, rationale: string, sourceTypes: ResearchSourceCategory[]) => ({
    question: text,
    rationale,
    sourceTypes,
  });
  switch (type) {
    case 'funding':
      return [
        question(
          `Which funding programmes, grants, accelerators or investors are publicly documented as available for ${topic}?`,
          'Establish the actual opportunities rather than a generic list.',
          GOVERNMENT,
        ),
        question(
          'Which government institutions or public agencies provide relevant funding?',
          'Identify primary public-sector sources.',
          GOVERNMENT,
        ),
        question(
          'Which private organisations, funds or accelerators provide relevant funding?',
          'Identify private providers and their documented programmes.',
          ['official', 'news', 'industry'],
        ),
        question(
          'What eligibility criteria, stage requirements and geographic restrictions are documented?',
          'Test whether the owner could actually qualify.',
          GOVERNMENT,
        ),
        question(
          'What funding amounts, ticket sizes or award ranges are publicly documented?',
          'Record only amounts stated by the source.',
          GOVERNMENT,
        ),
        question(
          'What application deadlines, opening dates or rolling processes are confirmed?',
          'Distinguish a confirmed deadline from an old page that remains online.',
          GOVERNMENT,
        ),
        question(
          'Which opportunities explicitly welcome early-stage founders?',
          'Match opportunities to the relevant stage.',
          GOVERNMENT,
        ),
        question(
          'What application requirements and supporting documents are documented?',
          'Capture the practical application burden.',
          GOVERNMENT,
        ),
        question(
          'What evidence indicates each opportunity is currently open rather than expired?',
          'Check current status instead of inferring it from an old page.',
          GOVERNMENT,
        ),
      ];
    case 'company':
      return [
        question(
          `What is the official identity, website and legal or trading name of ${topic}?`,
          'Establish the subject before analysing claims about it.',
          OFFICIAL,
        ),
        question(
          'Who are the documented leaders, founders or directors?',
          'Identify leadership from official or primary sources.',
          OFFICIAL,
        ),
        question(
          'What products, services or operations are officially described?',
          'Separate official description from third-party interpretation.',
          OFFICIAL,
        ),
        question(
          'What funding, revenue, ownership or financial information is publicly documented?',
          'Find only disclosed figures and their dates.',
          ['official', 'news', 'government'],
        ),
        question(
          'Who are the documented customers, partners or markets?',
          'Establish commercial context without inventing relationships.',
          OFFICIAL,
        ),
        question(
          'What recent changes, announcements or news are documented?',
          'Capture current developments and their publication dates.',
          ['news', 'official'],
        ),
        question(
          'What controversies, risks or disputed claims are reported?',
          'Surface credible criticism and preserve the source.',
          ['news', 'government', 'reference'],
        ),
        question(
          'Which important claims are independently corroborated?',
          'Distinguish a company statement from independent reporting.',
          ['news', 'government', 'reference'],
        ),
      ];
    case 'market':
      return [
        question(
          `How is the ${topic} market defined and segmented?`,
          'Fix the market boundary before comparing figures.',
          MARKET,
        ),
        question(
          'What market size, growth or demand figures are published, and for which period?',
          'Preserve definitions and reporting periods.',
          MARKET,
        ),
        question(
          'What documented drivers, constraints or trends affect demand?',
          'Separate evidence from speculation.',
          MARKET,
        ),
        question(
          'Who are the documented competitors or major participants?',
          'Map the landscape using named sources.',
          MARKET,
        ),
        question(
          'What pricing, business-model or distribution evidence is available?',
          'Compare like with like.',
          MARKET,
        ),
        question(
          'What regulation, policy or public-sector factors affect the market?',
          'Identify material regulatory context.',
          REGULATORY,
        ),
        question(
          'What risks, uncertainties or conflicting market estimates are reported?',
          'Preserve disagreements instead of choosing one figure.',
          MARKET,
        ),
        question('What has changed recently?', 'Flag stale market descriptions.', MARKET),
      ];
    case 'product':
      return [
        question(
          `What are the official specifications and capabilities of ${topic}?`,
          'Use the manufacturer or official documentation first.',
          ['official'],
        ),
        question(
          'What is the documented price, plan or licensing model?',
          'Record the price with its currency, region and date.',
          ['official', 'news'],
        ),
        question(
          'What availability, compatibility or regional restrictions are documented?',
          'Distinguish announced from actually available.',
          ['official'],
        ),
        question(
          'What support, warranty or service terms are documented?',
          'Capture practical ownership terms.',
          ['official'],
        ),
        question(
          'What limitations or known issues are documented?',
          'Avoid presenting marketing claims as complete.',
          ['official', 'community'],
        ),
        question(
          'What independent reviews or tests exist?',
          'Add secondary evidence without treating it as official.',
          ['news', 'community', 'reference'],
        ),
        question(
          'What version, model year or release date applies?',
          'Prevent comparisons across incompatible versions.',
          ['official'],
        ),
      ];
    case 'competitor':
      return [
        question(
          `Who are the credible competitors in the ${topic} landscape?`,
          'Identify participants before comparing them.',
          ['official', 'news', 'industry'],
        ),
        question(
          'How does each competitor describe its positioning and target customer?',
          'Use each organisation’s own claims as claims, not facts.',
          ['official'],
        ),
        question(
          'What pricing or commercial terms are publicly documented?',
          'Compare only comparable plans and dates.',
          ['official', 'news'],
        ),
        question(
          'What features, capabilities or service levels are documented?',
          'Build a comparable attribute set.',
          ['official'],
        ),
        question(
          'Which customers, partners or markets are documented?',
          'Look for disclosed evidence rather than inferred logos.',
          ['official', 'news'],
        ),
        question(
          'What strengths and weaknesses are reported by independent sources?',
          'Distinguish independent assessment from marketing.',
          ['news', 'industry', 'community'],
        ),
        question(
          'What recent changes affect the comparison?',
          'Flag version, pricing and ownership changes.',
          ['news', 'official'],
        ),
      ];
    case 'technical':
      return [
        question(
          `What do the official documents say about ${topic}?`,
          'Start from primary technical documentation.',
          ['official'],
        ),
        question(
          'What architecture, interfaces and constraints are documented?',
          'Capture the actual technical contract.',
          ['official', 'academic'],
        ),
        question(
          'What are the known limitations, trade-offs or failure modes?',
          'Avoid presenting a technology as universally suitable.',
          ['official', 'academic', 'community'],
        ),
        question(
          'What alternatives or competing approaches exist?',
          'Establish the comparison set.',
          TECHNICAL,
        ),
        question(
          'What benchmarks or measurements are published, and under what conditions?',
          'Preserve benchmark methodology and date.',
          ['academic', 'official', 'community'],
        ),
        question(
          'What version, release channel or compatibility range applies?',
          'Prevent mixing documentation versions.',
          ['official'],
        ),
        question(
          'What do independent practitioners report?',
          'Add practical evidence without treating it as official.',
          ['community', 'news'],
        ),
      ];
    case 'scientific':
      return [
        question(
          `What is the current scientific consensus, if any, on ${topic}?`,
          'Establish whether a consensus is actually documented.',
          SCIENTIFIC,
        ),
        question(
          'Which primary studies or reviews are directly relevant?',
          'Prefer primary literature and systematic reviews.',
          SCIENTIFIC,
        ),
        question(
          'What methods, sample sizes or limitations constrain the evidence?',
          'Assess evidence quality, not just conclusions.',
          SCIENTIFIC,
        ),
        question(
          'Where do credible sources disagree?',
          'Preserve scientific uncertainty and disagreement.',
          SCIENTIFIC,
        ),
        question(
          'How recent is the evidence, and has it been superseded?',
          'Check retractions, updates and newer reviews.',
          SCIENTIFIC,
        ),
        question(
          'What remains unknown or insufficiently studied?',
          'State gaps rather than filling them by inference.',
          SCIENTIFIC,
        ),
      ];
    case 'regulatory':
      return [
        question(
          `Which regulator or public body is responsible for ${topic}?`,
          'Identify the authoritative institution.',
          REGULATORY,
        ),
        question(
          'What instruments, rules or guidance apply?',
          'Use the actual instrument rather than commentary alone.',
          REGULATORY,
        ),
        question(
          'What requirements, obligations or prohibitions are stated?',
          'Capture the operative requirements.',
          REGULATORY,
        ),
        question(
          'What effective dates, transition periods or deadlines apply?',
          'Distinguish commencement from announcement.',
          REGULATORY,
        ),
        question(
          'What penalties, enforcement or compliance consequences are documented?',
          'Record consequences only where stated.',
          REGULATORY,
        ),
        question(
          'What recent amendments or consultations exist?',
          'Check whether the rule has changed.',
          REGULATORY,
        ),
        question(
          'Which entities, activities or regions are in scope?',
          'Test applicability before offering conclusions.',
          REGULATORY,
        ),
      ];
    case 'historical':
      return [
        question(
          `What is the documented timeline for ${topic}?`,
          'Build a dated chronology from sources.',
          ['government', 'academic', 'reference'],
        ),
        question(
          'Which primary documents, records or archives are available?',
          'Prefer contemporaneous records over later summaries.',
          ['government', 'academic'],
        ),
        question(
          'What interpretations or historiographical disagreements exist?',
          'Preserve competing interpretations.',
          ['academic', 'reference'],
        ),
        question(
          'Which dates, names or causal claims are disputed?',
          'Do not silently choose a disputed account.',
          ['academic', 'reference'],
        ),
        question(
          'What context is needed to understand the period?',
          'Avoid presentism and missing context.',
          ['academic', 'reference'],
        ),
      ];
    case 'comparative':
      return [
        question(
          `Which items are being compared for ${topic}, and on what attributes?`,
          'Fix the comparison set and criteria.',
          COMPARATIVE,
        ),
        question(
          'What does each official source state for every comparable attribute?',
          'Use the same attributes across items.',
          ['official'],
        ),
        question(
          'What information is missing or not comparable?',
          'Expose gaps instead of inventing values.',
          COMPARATIVE,
        ),
        question(
          'What reporting periods, versions or units differ?',
          'Prevent false comparisons.',
          COMPARATIVE,
        ),
        question('Where do independent sources disagree?', 'Preserve conflicting figures.', [
          'news',
          'industry',
          'reference',
        ]),
        question(
          'What uncertainty should the reader carry into a decision?',
          'State the limits of the comparison.',
          COMPARATIVE,
        ),
      ];
    case 'due_diligence':
      return [
        question(
          `What is the documented identity, ownership and control of ${topic}?`,
          'Establish who is behind the entity.',
          ['official', 'government'],
        ),
        question(
          'What financial, funding or solvency information is publicly documented?',
          'Record disclosed figures and dates.',
          ['official', 'news', 'government'],
        ),
        question(
          'What legal, regulatory or licensing issues are documented?',
          'Check primary regulatory sources.',
          ['government', 'official', 'news'],
        ),
        question(
          'What operational, customer or supply-chain dependencies are documented?',
          'Identify material operating risks.',
          ['official', 'news'],
        ),
        question(
          'What reputational or litigation issues are reported?',
          'Preserve allegations as allegations.',
          ['news', 'government', 'reference'],
        ),
        question(
          'What important claims remain unverified?',
          'Separate diligence gaps from conclusions.',
          ['official', 'news', 'reference'],
        ),
      ];
    case 'internal_project':
      return [
        question(
          'What is the current documented status of the project?',
          'Use approved project memory, not conversational guesses.',
          ['internal'],
        ),
        question(
          'What decisions, constraints and architecture have been approved?',
          'Retrieve durable project context with provenance.',
          ['internal'],
        ),
        question(
          'What prior research or earlier investigations exist?',
          'Reuse prior work while checking freshness.',
          ['internal'],
        ),
        question(
          'What open questions, blockers or unresolved risks remain?',
          'Identify what the internal record does not answer.',
          ['internal'],
        ),
        question(
          'What should be checked externally before the internal view is treated as current?',
          'Separate internal history from current external evidence.',
          ['internal'],
        ),
      ];
    case 'factual':
      return [
        question(
          `What are the core documented facts about ${topic}?`,
          'Identify the claim that needs verification.',
          OFFICIAL,
        ),
        question(
          'What is the most authoritative primary source for the claim?',
          'Prefer primary sources over summaries.',
          OFFICIAL,
        ),
        question(
          'What is the publication or effective date of the claim?',
          'Prevent presenting old information as current.',
          OFFICIAL,
        ),
        question('Do independent sources agree?', 'Check corroboration and disagreement.', [
          'news',
          'reference',
          'government',
        ]),
        question(
          'What context or caveats are necessary to interpret the fact?',
          'Avoid misleading decontextualised claims.',
          OFFICIAL,
        ),
      ];
    default:
      return [
        question(
          `What are the main documented facts and definitions relevant to ${topic}?`,
          'Establish the subject and its boundaries.',
          ['official', 'reference'],
        ),
        question('Which authoritative primary sources are available?', 'Prefer primary evidence.', [
          'official',
          'government',
          'academic',
        ]),
        question(
          'What recent changes or current status should be checked?',
          'Test freshness before presenting the finding.',
          ['official', 'news'],
        ),
        question(
          'Where do sources disagree or remain silent?',
          'Preserve uncertainty and conflicting evidence.',
          ['news', 'reference', 'academic'],
        ),
        question(
          'What limitations should the reader know?',
          'State what the evidence cannot establish.',
          ['reference', 'academic'],
        ),
      ];
  }
}

function titleFromObjective(objective: string): string {
  const cleaned = objective
    .trim()
    .replace(
      /^(please\s+)?(research|investigate|analyse|analyze|compare|find|check|produce a report on)\s+/i,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 4) return 'Research investigation';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1, 99);
}

function topicFromObjective(objective: string): string {
  return titleFromObjective(objective)
    .replace(/[?.!]+$/, '')
    .slice(0, 120);
}

export function buildResearchPlan(objective: string): ResearchPlan {
  const env = getServerEnv();
  const cleaned = objective.replace(/\s+/g, ' ').trim();
  const type = classifyResearchType(cleaned);
  const mode = detectMode(cleaned, type);
  const geography = detectGeography(cleaned);
  const timeRange = detectTimeRange(cleaned);
  const freshness = freshnessFor(type, cleaned);
  const sourceCategories = sourceCategoriesFor(type);
  const topic = topicFromObjective(cleaned);
  const questions = questionsFor(type, topic).slice(0, env.A_E_RESEARCH_MAX_QUESTIONS);
  const scope: ResearchScope = {
    geographic: geography,
    timeRange,
    freshness,
    sourceCategories,
    notes: [
      geography ? `Geographic scope detected: ${geography}.` : 'No geographic scope was detected.',
      timeRange ? `Time scope detected: ${timeRange}.` : 'No explicit time range was detected.',
    ],
  };
  const requiresClarification =
    cleaned.split(/\s+/).filter(Boolean).length < 4 ||
    /^(research|investigate|look into)\s+(this|that|it)\.?$/i.test(cleaned);
  const limitations = [
    'A research plan is not evidence. It only defines what should be investigated.',
    mode === 'internal'
      ? 'This run uses approved internal knowledge only; it does not establish current external facts.'
      : 'External findings depend on a configured and verified search provider. Internal knowledge is searched independently.',
    'Source classifications are assessments, not guarantees of truth.',
    freshness === 'current'
      ? 'Current-status claims can change after retrieval. Check publication and effective dates.'
      : 'Historical claims can still be disputed; competing accounts are preserved.',
    'The report is generated from retrieved excerpts and deterministic comparison. It does not invent missing values.',
  ];
  return {
    objective: cleaned,
    title: titleFromObjective(cleaned),
    researchType: type,
    discoveryKind: discoveryKindFor(cleaned, type),
    mode,
    scope,
    questions,
    requiredEvidence: [
      'At least one directly relevant source per material claim',
      'Publication or update date where available',
      'Primary or official source for consequential claims',
      'Independent corroboration where a claim is presented as established',
      'Explicit acknowledgement where evidence is missing or conflicting',
    ],
    sourceCategories,
    deliverables: [
      'Executive summary',
      'Research objective and scope',
      'Methodology and limitations',
      'Key findings with citations',
      'Conflicts and disagreements',
      'Source list with retrieval dates',
    ],
    limitations,
    methodology:
      'A E decomposes the objective into bounded questions, searches approved internal knowledge first, then uses a configured external search provider when available. It retrieves readable pages through a private-address-blocking fetcher, extracts short evidence excerpts, compares claims, and generates a deterministic report. No search result, quote, date or statistic is invented.',
    requiresClarification,
    clarificationQuestion: requiresClarification
      ? 'What exactly should A E investigate? Add the company, market, product, person, technology or question.'
      : null,
  };
}
