// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  classifyEmailMessage,
  classifyEvidenceCategory,
  confidenceFor,
  EMAIL_SERVICE_CATALOG,
  normalizeSenderDomain,
  promotedConfidence,
} from '@/lib/modules/email-intelligence';

describe('email intelligence classification', () => {
  it('recognises service evidence from exact and subdomain sender domains', () => {
    const playstation = classifyEmailMessage({
      from: 'PlayStation <no-reply@mail.playstation.com>',
      subject: 'Welcome to PlayStation Network',
    });
    expect(playstation?.service.key).toBe('playstation');
    expect(playstation?.confidence).toBe('strong');
    expect(playstation?.evidenceCategory).toBe('welcome_message');
    expect(playstation?.reasonCode).toBe('sender_domain:welcome_message');

    const netflix = classifyEmailMessage({
      from: 'Netflix <info@netflix.com>',
      subject: 'Your Netflix receipt',
    });
    expect(netflix?.service.key).toBe('netflix');
    expect(netflix?.confidence).toBe('likely');
    expect(netflix?.evidenceCategory).toBe('purchase_receipt');
  });

  it('does not match lookalike domains and does not classify marketing as a discovery', () => {
    expect(
      classifyEmailMessage({
        from: 'no-reply@playstation.com.evil.example',
        subject: 'Welcome',
      }),
    ).toBeNull();
    expect(
      classifyEmailMessage({
        from: 'no-reply@playstation.com.evil.example',
        subject: 'Welcome to PlayStation Network',
      })?.confidence,
    ).toBe('possible');
    expect(
      classifyEmailMessage({
        from: 'news@spotify.com',
        subject: 'A special offer for your Spotify account',
      })?.confidence,
    ).toBe('unverified');
  });

  it('uses subject aliases only as possible evidence and requires a sender domain', () => {
    const alias = classifyEmailMessage({
      from: 'hello@example-mailer.com',
      subject: 'Your PlayStation account was updated',
    });
    expect(alias?.service.key).toBe('playstation');
    expect(alias?.matchedBy).toBe('subject_alias');
    expect(alias?.confidence).toBe('possible');
    expect(classifyEmailMessage({ from: null, subject: 'PlayStation' })).toBeNull();
  });

  it('keeps the catalogue deterministic and free of duplicate keys and domains', () => {
    const keys = EMAIL_SERVICE_CATALOG.map((service) => service.key);
    expect(new Set(keys).size).toBe(keys.length);
    const domains = EMAIL_SERVICE_CATALOG.flatMap((service) => service.domains);
    expect(new Set(domains).size).toBe(domains.length);
  });

  it('promotes repeated weak evidence without inventing strong evidence', () => {
    expect(promotedConfidence('possible', 1)).toBe('possible');
    expect(promotedConfidence('possible', 2)).toBe('likely');
    expect(promotedConfidence('strong', 1)).toBe('strong');
    expect(
      confidenceFor({ category: 'registration_confirmation', matchedBy: 'sender_domain' }),
    ).toBe('strong');
  });

  it('normalises sender domains safely', () => {
    expect(normalizeSenderDomain('Name <User@Example.COM>')).toBe('example.com');
    expect(normalizeSenderDomain('not-an-address')).toBeNull();
    expect(classifyEvidenceCategory('Verify your email address')).toBe('email_verification');
  });
});
