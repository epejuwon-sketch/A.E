export const STOPWORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'been',
  'but',
  'by',
  'can',
  'could',
  'did',
  'do',
  'does',
  'for',
  'from',
  'had',
  'has',
  'have',
  'how',
  'i',
  'if',
  'in',
  'into',
  'is',
  'it',
  'its',
  'me',
  'my',
  'of',
  'on',
  'or',
  'our',
  'should',
  'so',
  'that',
  'the',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'this',
  'to',
  'was',
  'we',
  'were',
  'what',
  'when',
  'where',
  'which',
  'who',
  'will',
  'with',
  'would',
  'you',
  'your',
]);

export interface KnowledgeConcept {
  name: string;
  terms: readonly string[];
}

export const KNOWLEDGE_CONCEPTS: readonly KnowledgeConcept[] = [
  {
    name: 'mobile',
    terms: [
      'mobile',
      'phone',
      'iphone',
      'android',
      'smartphone',
      'handset',
      'device',
      'responsive',
      'viewport',
      'touch',
      'xr',
    ],
  },
  {
    name: 'architecture',
    terms: [
      'architecture',
      'stack',
      'framework',
      'structure',
      'design',
      'system',
      'module',
      'boundary',
      'frontend',
      'backend',
    ],
  },
  {
    name: 'decision',
    terms: ['decide', 'decided', 'decision', 'chose', 'choice', 'agreed', 'approved', 'settled'],
  },
  {
    name: 'constraint',
    terms: [
      'constraint',
      'must',
      'require',
      'requirement',
      'limit',
      'cannot',
      'avoid',
      'only',
      'mandatory',
    ],
  },
  {
    name: 'research',
    terms: ['research', 'study', 'report', 'finding', 'evidence', 'investigation', 'source'],
  },
  {
    name: 'funding',
    terms: [
      'funding',
      'grant',
      'investment',
      'investor',
      'finance',
      'programme',
      'program',
      'capital',
    ],
  },
  {
    name: 'document',
    terms: ['document', 'file', 'pdf', 'docx', 'xlsx', 'pptx', 'note', 'page', 'upload'],
  },
  {
    name: 'project',
    terms: ['project', 'app', 'application', 'build', 'product', 'initiative', 'milestone'],
  },
  {
    name: 'security',
    terms: ['security', 'secure', 'privacy', 'secret', 'permission', 'access', 'isolation'],
  },
  {
    name: 'status',
    terms: ['status', 'progress', 'current', 'latest', 'changed', 'update', 'state'],
  },
  {
    name: 'task',
    terms: ['task', 'todo', 'outstanding', 'remaining', 'next', 'plan'],
  },
  {
    name: 'person',
    terms: ['person', 'team', 'owner', 'founder', 'user', 'customer'],
  },
];

export function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(value: string): string[] {
  return normalizeText(value)
    .split(' ')
    .filter((term) => term.length >= 2 && !STOPWORDS.has(term))
    .slice(0, 24);
}

function stem(term: string): string {
  if (term.length <= 4) return term;
  for (const suffix of ['ing', 'ed', 'es', 's']) {
    if (term.endsWith(suffix) && term.length - suffix.length >= 3) {
      return term.slice(0, term.length - suffix.length);
    }
  }
  return term;
}

export function stemTerms(terms: readonly string[]): string[] {
  return [...new Set(terms.map(stem))];
}

export function conceptsForTerms(terms: readonly string[]): string[] {
  const set = new Set(terms);
  return KNOWLEDGE_CONCEPTS.filter((concept) => concept.terms.some((term) => set.has(term))).map(
    (concept) => concept.name,
  );
}

export function conceptsInText(text: string): string[] {
  const normalized = normalizeText(text);
  return KNOWLEDGE_CONCEPTS.filter((concept) =>
    concept.terms.some((term) => normalized.includes(term)),
  ).map((concept) => concept.name);
}

export function expandTerms(terms: readonly string[], concepts: readonly string[]): string[] {
  const expanded = new Set(terms);
  for (const concept of KNOWLEDGE_CONCEPTS) {
    if (!concepts.includes(concept.name)) continue;
    for (const term of concept.terms) expanded.add(term);
  }
  return [...expanded].slice(0, 48);
}

export function phraseOf(value: string): string {
  return normalizeText(value);
}

export function bigrams(terms: readonly string[]): string[] {
  const result: string[] = [];
  for (let index = 0; index < terms.length - 1; index += 1) {
    const left = terms[index];
    const right = terms[index + 1];
    if (left && right) result.push(`${left} ${right}`);
  }
  return result.slice(0, 12);
}

export function quotedPhrases(value: string): string[] {
  return [...value.matchAll(/"([^"]{2,80})"|'([^']{2,80})'/g)]
    .map((match) => normalizeText(match[1] ?? match[2] ?? ''))
    .filter((phrase) => phrase.length > 1);
}

export function containsTerm(text: string, term: string): boolean {
  return normalizeText(text).includes(normalizeText(term));
}

export function overlap(left: readonly string[], right: readonly string[]): string[] {
  const rightSet = new Set(right);
  return [...new Set(left.filter((term) => rightSet.has(term)))];
}
