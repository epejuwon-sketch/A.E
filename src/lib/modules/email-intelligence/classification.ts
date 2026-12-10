import { createHash } from 'node:crypto';

import { domainMatches, EMAIL_SERVICE_CATALOG, normalizeSenderDomain } from './catalog';
import type {
  EmailClassification,
  EmailDiscoveryConfidence,
  EmailEvidenceCategory,
  EmailServiceDefinition,
} from './types';

const STRONG_CATEGORIES = new Set<EmailEvidenceCategory>([
  'registration_confirmation',
  'email_verification',
  'welcome_message',
]);

const LIKELY_CATEGORIES = new Set<EmailEvidenceCategory>([
  'security_notification',
  'purchase_receipt',
  'subscription_confirmation',
  'password_reset',
]);

const CATEGORY_PATTERNS: readonly {
  category: EmailEvidenceCategory;
  pattern: RegExp;
}[] = [
  {
    category: 'password_reset',
    pattern:
      /\b(password reset|reset (your|my) password|forgot (your|my) password|reset password|choose a new password)\b/i,
  },
  {
    category: 'email_verification',
    pattern:
      /\b(verification code|confirm your email address|verify your email address|email verification|one-time code|security code)\b/i,
  },
  {
    category: 'welcome_message',
    pattern: /\b(welcome aboard|welcome to|thanks for joining|getting started)\b/i,
  },
  {
    category: 'registration_confirmation',
    pattern:
      /\b(welcome to|verify (your|the) email|confirm (your|the) email|account (created|confirmed|activated)|registration|sign(ed)? up|thanks for (signing up|joining)|activate (your|the) account|confirm (your|the) account)\b/i,
  },
  {
    category: 'security_notification',
    pattern:
      /\b(security alert|new sign-in|new sign in|new login|two-factor|2fa|login attempt|unusual activity|password changed|security notification)\b/i,
  },
  {
    category: 'purchase_receipt',
    pattern:
      /\b(receipt|order confirmation|your order|order #|invoice|payment received|purchase confirmation|purchase)\b/i,
  },
  {
    category: 'subscription_confirmation',
    pattern:
      /\b(subscription|renewal|billing|membership|your plan|plan renewal|auto-renew|recurring payment)\b/i,
  },
  {
    category: 'marketing',
    pattern:
      /\b(newsletter|unsubscribe|promotion|promotional|special offer|deal|sale|discount|new arrivals|digest|what'?s new|webinar|blog|product update|weekly update|monthly update)\b/i,
  },
  {
    category: 'account_notification',
    pattern:
      /\b(your account|account update|account settings|profile update|account information|account summary|account activity)\b/i,
  },
];

function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

function subjectHash(subject: string): string {
  return createHash('sha256').update(normalizeText(subject)).digest('hex').slice(0, 32);
}

function aliasPattern(alias: string): RegExp {
  const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').trim();
  if (escaped.length <= 2) return new RegExp(`(^|\\s)${escaped}(\\s|$)`, 'i');
  return new RegExp(`\\b${escaped}\\b`, 'i');
}

function serviceFromSenderDomain(domain: string): EmailServiceDefinition | null {
  return (
    EMAIL_SERVICE_CATALOG.find((service) =>
      service.domains.some((candidate) => domainMatches(domain, candidate)),
    ) ?? null
  );
}

function serviceFromSubject(subject: string): EmailServiceDefinition | null {
  const text = normalizeText(subject);
  return (
    EMAIL_SERVICE_CATALOG.find((service) =>
      service.aliases.some((alias) => aliasPattern(alias).test(text)),
    ) ?? null
  );
}

export function classifyEvidenceCategory(
  subject: string | null,
  senderLocalPart: string | null = null,
): EmailEvidenceCategory {
  const text = normalizeText(`${subject ?? ''} ${senderLocalPart ?? ''}`);
  if (!text.trim()) return 'other';
  for (const entry of CATEGORY_PATTERNS) {
    if (entry.pattern.test(text)) return entry.category;
  }
  return 'other';
}

export function confidenceFor(input: {
  category: EmailEvidenceCategory;
  matchedBy: 'sender_domain' | 'subject_alias';
}): EmailDiscoveryConfidence {
  if (input.category === 'marketing') return 'unverified';
  if (input.matchedBy === 'subject_alias') return 'possible';
  if (STRONG_CATEGORIES.has(input.category)) return 'strong';
  if (LIKELY_CATEGORIES.has(input.category)) return 'likely';
  return 'possible';
}

export function classifyEmailMessage(input: {
  from: string | null;
  subject: string | null;
}): EmailClassification | null {
  const senderDomain = normalizeSenderDomain(input.from);
  const senderLocalPart = input.from?.split('@')[0]?.toLowerCase() ?? null;
  const fromDomain = senderDomain ? serviceFromSenderDomain(senderDomain) : null;
  const fromSubject = serviceFromSubject(input.subject ?? '');
  const service = fromDomain ?? fromSubject;
  if (!service || !senderDomain) return null;

  const matchedBy = fromDomain ? 'sender_domain' : 'subject_alias';
  const evidenceCategory = classifyEvidenceCategory(input.subject, senderLocalPart);
  const confidence = confidenceFor({ category: evidenceCategory, matchedBy });
  return {
    service,
    senderDomain,
    evidenceCategory,
    confidence,
    reasonCode: `${matchedBy}:${evidenceCategory}`,
    subjectHash: subjectHash(input.subject ?? ''),
    matchedBy,
  };
}

export function confidenceRank(confidence: EmailDiscoveryConfidence): number {
  switch (confidence) {
    case 'strong':
      return 4;
    case 'likely':
      return 3;
    case 'possible':
      return 2;
    case 'unverified':
      return 1;
  }
}

export function strongerConfidence(
  left: EmailDiscoveryConfidence,
  right: EmailDiscoveryConfidence,
): EmailDiscoveryConfidence {
  return confidenceRank(left) >= confidenceRank(right) ? left : right;
}

export function promotedConfidence(
  current: EmailDiscoveryConfidence,
  evidenceCount: number,
): EmailDiscoveryConfidence {
  if (current === 'strong' || current === 'likely') return current;
  if (evidenceCount >= 2) return 'likely';
  return current;
}
