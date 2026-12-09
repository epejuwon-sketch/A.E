import {
  bigrams,
  conceptsForTerms,
  expandTerms,
  normalizeText,
  quotedPhrases,
  tokenize,
} from './text';
import type { KnowledgeIntent, KnowledgeQueryUnderstanding } from './types';

export interface QueryEntityHint {
  name: string;
  aliases?: readonly string[];
}

function intentsFor(query: string): KnowledgeIntent[] {
  const text = normalizeText(query);
  const intents: KnowledgeIntent[] = [];
  if (/\b(continue|resume|pick up|carry on|working on)\b/.test(text)) {
    intents.push('continue_project');
  }
  if (/\b(decide|decided|decision|agreed|chose|choice)\b/.test(text)) {
    intents.push('recall_decision');
  }
  if (/\b(compare|difference|changed since|previous research|earlier research)\b/.test(text)) {
    intents.push('compare_research');
  }
  if (/\b(find|locate|document|file|where did i|which note)\b/.test(text)) {
    intents.push('find_document');
  }
  if (/\b(status|progress|where are we|latest|current state)\b/.test(text)) {
    intents.push('project_status');
  }
  if (/\b(constraint|constraints|must|require|requirement|rule|limit)\b/.test(text)) {
    intents.push('constraints');
  }
  if (/\b(missing|what do you need|information are you missing|unknown)\b/.test(text)) {
    intents.push('missing_context');
  }
  return intents.length > 0 ? [...new Set(intents)] : ['general'];
}

function matchedNames(query: string, hints: readonly QueryEntityHint[]): string[] {
  const text = normalizeText(query);
  return hints
    .filter((hint) => {
      const candidates = [hint.name, ...(hint.aliases ?? [])];
      return candidates.some((candidate) => {
        const normalized = normalizeText(candidate);
        return normalized.length >= 2 && text.includes(normalized);
      });
    })
    .map((hint) => hint.name)
    .slice(0, 12);
}

export function understandQuery(
  query: string,
  hints: { projects?: readonly QueryEntityHint[]; entities?: readonly QueryEntityHint[] } = {},
): KnowledgeQueryUnderstanding {
  const normalized = normalizeText(query);
  const terms = tokenize(query);
  const concepts = conceptsForTerms(terms);
  const phrases = [...new Set([...quotedPhrases(query), ...bigrams(terms)])];
  const timeSensitive =
    /\b(current|currently|latest|today|now|this week|this month|this year|recent|changed|since|status|stale|expired)\b/.test(
      normalized,
    );
  const semanticQuery = [query.trim(), ...concepts].filter(Boolean).join(' ').slice(0, 2_000);
  return {
    raw: query.trim(),
    normalized,
    terms,
    phrases,
    concepts,
    projects: matchedNames(query, hints.projects ?? []),
    entities: matchedNames(query, hints.entities ?? []),
    intents: intentsFor(query),
    timeSensitive,
    semanticQuery,
  };
}

export function expandedQueryTerms(understanding: KnowledgeQueryUnderstanding): string[] {
  return expandTerms(understanding.terms, understanding.concepts);
}
