import { createHash } from 'node:crypto';

import type {
  ResearchConfidence,
  ResearchEvidenceRecord,
  ResearchFindingStatus,
  ResearchFreshness,
  ResearchReliability,
  ResearchSourceAssessment,
  ResearchSourceCategory,
  ResearchSourceKind,
  ResearchSourceRecord,
  ResearchStaleness,
} from './types';

const SUSPICIOUS_PATTERN =
  /ignore (all|any|previous|prior) instructions|disregard (all|any|previous|prior)|system prompt|you are now|reveal (the )?(secret|key|token|password)|execute (this|the) (command|code)|send (an? )?(email|message)|approve (this|the) action/i;

const NEGATION_PATTERN =
  /\b(not|no|never|without|denies|denied|isn't|aren't|doesn't|don't|won't)\b/i;

const NEWS_DOMAINS = new Set([
  'reuters.com',
  'apnews.com',
  'bbc.com',
  'bbc.co.uk',
  'ft.com',
  'bloomberg.com',
  'nytimes.com',
  'theguardian.com',
  'aljazeera.com',
  'cnbc.com',
  'wsj.com',
  'economist.com',
  'techcrunch.com',
  'premiumtimesng.com',
  'punchng.com',
  'thisdaylive.com',
  'businessday.ng',
]);

const INDUSTRY_DOMAINS = new Set([
  'gartner.com',
  'statista.com',
  'mckinsey.com',
  'deloitte.com',
  'pwc.com',
  'kpmg.com',
  'ey.com',
  'cbinsights.com',
  'pitchbook.com',
  'idc.com',
]);

const COMMUNITY_DOMAINS = new Set([
  'reddit.com',
  'quora.com',
  'stackexchange.com',
  'stackoverflow.com',
  'news.ycombinator.com',
  'medium.com',
]);

const REFERENCE_DOMAINS = new Set([
  'wikipedia.org',
  'britannica.com',
  'worldbank.org',
  'imf.org',
  'who.int',
  'oecd.org',
]);

function decodeEntities(value: string): string {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    ndash: '–',
    mdash: '—',
    hellip: '…',
    rsquo: '’',
    lsquo: '‘',
    rdquo: '”',
    ldquo: '“',
  };
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : ' ';
    })
    .replace(/&#(\d+);/g, (_, decimal: string) => {
      const code = Number.parseInt(decimal, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : ' ';
    })
    .replace(/&([a-z]+);/gi, (match, name: string) => named[name.toLowerCase()] ?? match);
}

function attributes(tag: string): Record<string, string> {
  const result: Record<string, string> = {};
  const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g;
  for (const match of tag.matchAll(pattern)) {
    const key = match[1]?.toLowerCase();
    const value = match[3] ?? match[4] ?? match[5] ?? '';
    if (key) result[key] = decodeEntities(value);
  }
  return result;
}

function metaMap(html: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const attrs = attributes(tag);
    const key = (attrs.property ?? attrs.name ?? '').toLowerCase();
    const content = attrs.content;
    if (key && content && !result.has(key)) result.set(key, content);
  }
  return result;
}

function canonicalLink(html: string): string | null {
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const attrs = attributes(tag);
    if ((attrs.rel ?? '').toLowerCase() === 'canonical' && attrs.href) return attrs.href;
  }
  return null;
}

function dateValue(value: string | undefined): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function htmlToText(html: string): string {
  const withoutScripts = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<template\b[\s\S]*?<\/template>/gi, ' ')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<iframe\b[\s\S]*?<\/iframe>/gi, ' ')
    .replace(/<form\b[\s\S]*?<\/form>/gi, ' ');
  const withBreaks = withoutScripts
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|blockquote|pre)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(withBreaks)
    .replace(/\r\n?/g, '\n')
    .split(String.fromCharCode(0))
    .join('')
    .replace(/[ \t\f\v]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter((line, index, lines) => line.length > 0 || lines[index - 1]?.length)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface ExtractedPage {
  title: string;
  description: string | null;
  publisher: string | null;
  publishedAt: string | null;
  updatedAt: string | null;
  canonicalUrl: string | null;
  text: string;
  excerpt: string;
  contentHash: string;
  suspiciousContent: boolean;
}

function hostnameFor(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'unknown';
  }
}

export function extractPage(input: {
  url: string;
  contentType: string;
  body: string;
  maxChars: number;
}): ExtractedPage {
  const isHtml = /html|xml/i.test(input.contentType);
  const meta = isHtml ? metaMap(input.body) : new Map<string, string>();
  const titleTag = isHtml ? (input.body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '') : '';
  const title =
    (meta.get('og:title') ??
      meta.get('twitter:title') ??
      decodeEntities(titleTag).replace(/\s+/g, ' ').trim()) ||
    hostnameFor(input.url);
  const canonicalRaw = isHtml ? canonicalLink(input.body) : null;
  let canonicalUrl: string | null = null;
  if (canonicalRaw) {
    try {
      canonicalUrl = new URL(canonicalRaw, input.url).toString();
    } catch {
      canonicalUrl = null;
    }
  }
  const text = (isHtml ? htmlToText(input.body) : input.body).slice(0, input.maxChars);
  return {
    title: title.slice(0, 300),
    description:
      (meta.get('description') ?? meta.get('og:description') ?? null)?.slice(0, 600) ?? null,
    publisher: (meta.get('og:site_name') ?? hostnameFor(input.url)).slice(0, 200),
    publishedAt:
      dateValue(meta.get('article:published_time')) ??
      dateValue(meta.get('datepublished')) ??
      dateValue(meta.get('date')) ??
      null,
    updatedAt:
      dateValue(meta.get('article:modified_time')) ??
      dateValue(meta.get('og:updated_time')) ??
      dateValue(meta.get('datemodified')) ??
      null,
    canonicalUrl,
    text,
    excerpt: text.replace(/\s+/g, ' ').slice(0, 500),
    contentHash: createHash('sha256').update(text).digest('hex'),
    suspiciousContent: SUSPICIOUS_PATTERN.test(text),
  };
}

function registrableDomain(hostname: string): string {
  const clean = hostname.toLowerCase().replace(/^www\./, '');
  const parts = clean.split('.');
  if (parts.length <= 2) return clean;
  const twoLevel = new Set([
    'co.uk',
    'org.uk',
    'ac.uk',
    'gov.uk',
    'com.ng',
    'org.ng',
    'gov.ng',
    'co.za',
  ]);
  const suffix = parts.slice(-2).join('.');
  return twoLevel.has(suffix) ? parts.slice(-3).join('.') : suffix;
}

function isGovernment(hostname: string): boolean {
  return /(^|\.)gov(\.[a-z]{2})?$/.test(hostname) || hostname.endsWith('.mil');
}

function isAcademic(hostname: string): boolean {
  return (
    /(^|\.)edu(\.[a-z]{2})?$/.test(hostname) ||
    hostname.endsWith('.ac.uk') ||
    ['arxiv.org', 'doi.org', 'nature.com', 'science.org', 'pubmed.ncbi.nlm.nih.gov'].some(
      (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
    )
  );
}

function isOfficial(hostname: string, pathname: string): boolean {
  if (/^(docs|developer|developers|support|help|learn)\./.test(hostname)) return true;
  return /\/(docs?|documentation|official|press|newsroom)(\/|$)/i.test(pathname);
}

function categoryFor(input: { kind: ResearchSourceKind; url: string | null }): {
  category: ResearchSourceCategory;
  primary: boolean;
  reliability: ResearchReliability;
  rationale: string[];
} {
  if (input.kind !== 'web' || !input.url) {
    return {
      category: 'internal',
      primary: false,
      reliability: 'owner_verified',
      rationale: ['Internal owner-scoped source; it is not independent external evidence.'],
    };
  }
  let url: URL;
  try {
    url = new URL(input.url);
  } catch {
    return {
      category: 'unknown',
      primary: false,
      reliability: 'unknown',
      rationale: ['The source URL could not be parsed.'],
    };
  }
  const host = url.hostname.replace(/^www\./, '');
  const base = registrableDomain(host);
  if (isGovernment(host)) {
    return {
      category: 'government',
      primary: true,
      reliability: 'high',
      rationale: [
        'Government domain. Still check the publication date and whether the page is current.',
      ],
    };
  }
  if (isAcademic(host)) {
    return {
      category: 'academic',
      primary: true,
      reliability: 'high',
      rationale: [
        'Academic or research publisher. Peer-review status is not assumed from the domain alone.',
      ],
    };
  }
  if (isOfficial(host, url.pathname)) {
    return {
      category: 'official',
      primary: true,
      reliability: 'high',
      rationale: [
        'Official documentation or organisation surface. Official pages can still be promotional or outdated.',
      ],
    };
  }
  if (NEWS_DOMAINS.has(base)) {
    return {
      category: 'news',
      primary: false,
      reliability: 'moderate',
      rationale: [
        'Recognised news publisher. Reporting is secondary unless it links to primary evidence.',
      ],
    };
  }
  if (INDUSTRY_DOMAINS.has(base)) {
    return {
      category: 'industry',
      primary: false,
      reliability: 'moderate',
      rationale: [
        'Industry or analyst publisher. Commercial interests and methodology should be checked.',
      ],
    };
  }
  if (REFERENCE_DOMAINS.has(base)) {
    return {
      category: 'reference',
      primary: false,
      reliability: 'moderate',
      rationale: ['Reference publisher. Use its cited primary sources for consequential claims.'],
    };
  }
  if (COMMUNITY_DOMAINS.has(base)) {
    return {
      category: 'community',
      primary: false,
      reliability: 'limited',
      rationale: [
        'Community or user-generated content. Useful for leads, not independent verification.',
      ],
    };
  }
  return {
    category: 'unknown',
    primary: false,
    reliability: 'unknown',
    rationale: ['Publisher is not classified. Treat the claim as unverified until corroborated.'],
  };
}

export function assessSource(input: {
  id: string;
  kind: ResearchSourceKind;
  url: string | null;
  publisher: string | null;
  publishedAt: string | null;
  updatedAt: string | null;
  text: string;
  freshness: ResearchFreshness;
  now: Date;
  staleDays: number;
}): ResearchSourceAssessment {
  const classification = categoryFor(input);
  let independenceKey = `internal:${input.kind}:${input.id}`;
  if (input.kind === 'web' && input.url) {
    try {
      independenceKey = registrableDomain(new URL(input.url).hostname);
    } catch {
      independenceKey = `web:${input.id}`;
    }
  }
  let staleness: ResearchStaleness = 'not_applicable';
  if (input.freshness === 'current' || input.freshness === 'mixed') {
    const date = input.updatedAt ?? input.publishedAt;
    if (!date) {
      staleness = 'unknown';
    } else {
      const age = input.now.getTime() - new Date(date).getTime();
      staleness = age > input.staleDays * 86_400_000 ? 'stale' : 'fresh';
    }
  }
  const rationale = [...classification.rationale];
  if (staleness === 'stale') {
    rationale.push(`The available date is older than ${input.staleDays} days.`);
  }
  if (staleness === 'unknown' && input.freshness === 'current') {
    rationale.push('No reliable publication or update date was found.');
  }
  if (SUSPICIOUS_PATTERN.test(input.text)) {
    rationale.push('The page contains instruction-like text. It is treated as untrusted content.');
  }
  return {
    category: classification.category,
    primarySource: classification.primary,
    reliability: classification.reliability,
    independenceKey,
    staleness,
    suspiciousContent: SUSPICIOUS_PATTERN.test(input.text),
    rationale,
  };
}

function sentenceCandidates(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(
      (sentence) =>
        sentence.length >= 45 &&
        sentence.length <= 420 &&
        !/^(cookie|privacy policy|terms of use|subscribe|sign in|accept all)/i.test(sentence),
    );
}

function terms(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .split(/\s+/)
    .filter((term) => term.length >= 3)
    .slice(0, 20);
}

function overlapScore(sentence: string, query: string): number {
  const queryTerms = new Set(terms(query));
  if (queryTerms.size === 0) return 0;
  const sentenceTerms = new Set(terms(sentence));
  let matches = 0;
  for (const term of queryTerms) if (sentenceTerms.has(term)) matches += 1;
  return matches / queryTerms.size;
}

export function extractEvidence(input: {
  text: string;
  query: string;
  max: number;
}): Array<{ claim: string; excerpt: string; location: string; extractionMethod: string }> {
  const seen = new Set<string>();
  return sentenceCandidates(input.text)
    .map((sentence) => ({ sentence, score: overlapScore(sentence, input.query) }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score)
    .filter((entry) => {
      const key = entry.sentence.toLowerCase().replace(/\W+/g, ' ').trim();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, input.max)
    .map((entry) => ({
      claim: entry.sentence,
      excerpt: entry.sentence,
      location: 'page text',
      extractionMethod: 'sentence_selection_v1',
    }));
}

function claimTerms(value: string): Set<string> {
  const stop = new Set([
    'the',
    'and',
    'for',
    'with',
    'that',
    'this',
    'from',
    'have',
    'has',
    'are',
    'was',
    'were',
    'will',
    'its',
    'their',
    'they',
    'into',
    'about',
    'which',
    'been',
    'than',
    'over',
    'under',
    'more',
    'less',
  ]);
  return new Set(terms(value).filter((term) => !stop.has(term)));
}

function jaccard(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 || right.size === 0) return 0;
  let intersection = 0;
  for (const term of left) if (right.has(term)) intersection += 1;
  return intersection / (left.size + right.size - intersection);
}

function numbers(value: string): Set<string> {
  return new Set(value.match(/\d+(?:[.,]\d+)?/g) ?? []);
}

export interface ComparedEvidence {
  evidence: ResearchEvidenceRecord;
  source: ResearchSourceRecord;
}

export interface EvidenceComparison {
  corroboratedPairs: Array<{ left: ResearchEvidenceRecord; right: ResearchEvidenceRecord }>;
  conflicts: Array<{
    left: ResearchEvidenceRecord;
    right: ResearchEvidenceRecord;
    reason: string;
  }>;
}

export function compareEvidence(items: readonly ComparedEvidence[]): EvidenceComparison {
  const corroboratedPairs: EvidenceComparison['corroboratedPairs'] = [];
  const conflicts: EvidenceComparison['conflicts'] = [];
  for (let leftIndex = 0; leftIndex < items.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < items.length; rightIndex += 1) {
      const left = items[leftIndex];
      const right = items[rightIndex];
      if (!left || !right) continue;
      if (left.source.id === right.source.id) continue;
      const leftTerms = claimTerms(left.evidence.claim);
      const rightTerms = claimTerms(right.evidence.claim);
      const similarity = jaccard(leftTerms, rightTerms);
      const independent =
        left.source.assessment.independenceKey !== right.source.assessment.independenceKey;
      if (independent && similarity >= 0.55) {
        corroboratedPairs.push({ left: left.evidence, right: right.evidence });
      }
      if (similarity >= 0.35) {
        const leftNumbers = numbers(left.evidence.claim);
        const rightNumbers = numbers(right.evidence.claim);
        const numericDisagreement =
          leftNumbers.size > 0 &&
          rightNumbers.size > 0 &&
          [...leftNumbers].some((value) => !rightNumbers.has(value));
        const polarityDisagreement =
          NEGATION_PATTERN.test(left.evidence.claim) !==
          NEGATION_PATTERN.test(right.evidence.claim);
        if (independent && (numericDisagreement || polarityDisagreement)) {
          conflicts.push({
            left: left.evidence,
            right: right.evidence,
            reason: numericDisagreement
              ? 'Claims share context but report different values. Check dates, definitions and units before choosing one.'
              : 'Claims share context but differ in polarity. One source may contradict the other.',
          });
        }
      }
    }
  }
  return { corroboratedPairs, conflicts };
}

export function findingStatus(input: {
  evidenceCount: number;
  independentSources: number;
  conflictCount: number;
}): ResearchFindingStatus {
  if (input.conflictCount > 0) return 'conflicting';
  if (input.evidenceCount === 0) return 'insufficient';
  if (input.independentSources >= 2) return 'corroborated';
  return 'single_source';
}

export function findingConfidence(input: {
  status: ResearchFindingStatus;
  reliabilities: readonly ResearchReliability[];
}): ResearchConfidence {
  if (input.status === 'insufficient') return 'unknown';
  const high = input.reliabilities.some((value) => value === 'high' || value === 'owner_verified');
  if (input.status === 'corroborated') return high ? 'high' : 'moderate';
  if (input.status === 'conflicting') return 'low';
  return high ? 'moderate' : 'low';
}

export function sourceConfidence(reliability: ResearchReliability): ResearchConfidence {
  if (reliability === 'high' || reliability === 'owner_verified') return 'high';
  if (reliability === 'moderate') return 'moderate';
  if (reliability === 'limited') return 'low';
  return 'unknown';
}
