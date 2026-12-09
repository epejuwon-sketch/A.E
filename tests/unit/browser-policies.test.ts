import { describe, expect, it } from 'vitest';

import {
  assertLocator,
  classifyPageInteraction,
  classifyStep,
  containsConsequentialIntent,
  isPrivateAddress,
  isSensitiveField,
  safeEvidenceRelativePath,
  targetMatchesPolicy,
} from '@/lib/modules/browser/policies';

const policy = {
  scope: 'preview' as const,
  allowedOrigin: 'http://127.0.0.1:4321',
  allowedPathPrefix: '/api/preview/token/',
  allowExternal: false,
};

describe('browser target policy', () => {
  it('allows a preview path and rejects a different origin or prefix', () => {
    expect(
      targetMatchesPolicy('http://127.0.0.1:4321/api/preview/token/index.html', policy).pathname,
    ).toBe('/api/preview/token/index.html');
    expect(() => targetMatchesPolicy('http://127.0.0.1:4321/private', policy)).toThrow(
      'inside the preview path',
    );
    expect(() => targetMatchesPolicy('https://example.com/api/preview/token/', policy)).toThrow(
      'preview origin',
    );
  });

  it('rejects credentials, fragments and non-http schemes', () => {
    expect(() =>
      targetMatchesPolicy('http://user:pass@127.0.0.1:4321/api/preview/token/', policy),
    ).toThrow('credentials');
    expect(() =>
      targetMatchesPolicy('http://127.0.0.1:4321/api/preview/token/#secret', policy),
    ).toThrow('fragment');
    expect(() => targetMatchesPolicy('javascript:alert(1)', policy)).toThrow('HTTP or HTTPS');
  });

  it('blocks private and metadata addresses', () => {
    for (const address of [
      '127.0.0.1',
      '10.0.0.4',
      '192.168.1.1',
      '169.254.169.254',
      '::1',
      'fd00::1',
    ]) {
      expect(isPrivateAddress(address), address).toBe(true);
    }
    expect(isPrivateAddress('93.184.216.34')).toBe(false);
  });
});

describe('browser action risk', () => {
  it('requires approval for submits and consequential language', () => {
    expect(classifyStep({ action: 'submit', description: 'Submit form' }, 'preview')).toMatchObject(
      {
        risk: 'high',
        approvalRequired: true,
      },
    );
    expect(
      classifyStep({ action: 'click', description: 'Click the delete account button' }, 'preview'),
    ).toMatchObject({ risk: 'critical', approvalRequired: true });
    expect(classifyStep({ action: 'click', description: 'Open details' }, 'preview')).toMatchObject(
      {
        risk: 'medium',
        approvalRequired: false,
      },
    );
  });

  it('requires approval for state-changing external interactions', () => {
    expect(classifyPageInteraction('type', 'external', 'Email address')).toMatchObject({
      risk: 'high',
      approvalRequired: true,
    });
    expect(classifyPageInteraction('inspect', 'preview', null).approvalRequired).toBe(false);
  });

  it('detects consequential intent and sensitive fields', () => {
    expect(containsConsequentialIntent('Complete the purchase')).toBe(true);
    expect(containsConsequentialIntent('Read the documentation')).toBe(false);
    expect(isSensitiveField({ type: 'password', name: 'login' })).toBe(true);
    expect(isSensitiveField({ name: 'card_number' })).toBe(true);
    expect(isSensitiveField({ name: 'search', type: 'text' })).toBe(false);
  });
});

describe('browser input boundaries', () => {
  it('rejects unsafe evidence paths', () => {
    expect(safeEvidenceRelativePath('session-1/report.json')).toBe('session-1/report.json');
    expect(() => safeEvidenceRelativePath('../secret')).toThrow('not safe');
    expect(() => safeEvidenceRelativePath('/absolute')).toThrow('not safe');
  });

  it('rejects javascript selectors and incomplete locators', () => {
    expect(() => assertLocator({ strategy: 'css', value: 'javascript:alert(1)' })).toThrow();
    expect(() => assertLocator({ strategy: 'role', role: 'button' })).toThrow();
    expect(() => assertLocator({ strategy: 'label' })).toThrow();
    expect(() =>
      assertLocator({ strategy: 'role', role: 'button', name: 'Continue' }),
    ).not.toThrow();
  });
});
