// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { parseCredentialText } from '@/lib/modules/vault';

describe('credential parser', () => {
  it('parses supported assignments, comments, export prefixes and quoted values', () => {
    const result = parseCredentialText(
      [
        '# A E credentials',
        'export GEMINI_API_KEY="AIza-test-value-1234567890"',
        "GOOGLE_OAUTH_CLIENT_ID='1234567890-test.apps.googleusercontent.com'",
        'GOOGLE_OAUTH_CLIENT_SECRET=secret-value-123456',
        'CARAVAN_API_BASE_URL=https://caravan.example.test # owner comment',
        'GEMINI_MODEL=gemini-3.8-flash',
      ].join('\r\n'),
    );

    expect(result.errors).toEqual([]);
    expect(result.entries).toHaveLength(5);
    expect(result.entries[0]).toMatchObject({
      name: 'GEMINI_API_KEY',
      value: 'AIza-test-value-1234567890',
    });
    expect(result.entries[1]?.value).toBe('1234567890-test.apps.googleusercontent.com');
    expect(result.entries[3]?.value).toBe('https://caravan.example.test');
  });

  it('warns about unsupported variables without treating them as secrets to store', () => {
    const result = parseCredentialText('RANDOM_TOKEN=abcdefghijklmnop');
    expect(result.errors).toEqual([]);
    expect(result.warnings[0]).toContain('not a supported credential variable');
    expect(result.entries[0]?.warnings[0]).toContain('not a supported');
  });

  it('rejects duplicate assignments for the same variable', () => {
    const result = parseCredentialText(
      [
        'GEMINI_API_KEY=AIza-first-value-1234567890',
        'GEMINI_API_KEY=AIza-second-value-1234567890',
      ].join('\n'),
    );
    expect(result.entries.every((entry) => entry.duplicateInFile)).toBe(true);
    expect(result.errors.join(' ')).toContain('appears 2 times');
  });

  it('rejects shell and template constructs instead of executing them', () => {
    const result = parseCredentialText('GEMINI_API_KEY=$(cat ~/.secret)');
    expect(result.entries).toHaveLength(0);
    expect(result.errors.join(' ')).toContain('shell or template construct');
  });

  it('rejects malformed lines, invalid values and oversized content', () => {
    expect(parseCredentialText('not an assignment').errors.join(' ')).toContain('not a KEY=value');
    expect(parseCredentialText('GEMINI_API_KEY=short').errors.join(' ')).toContain('shorter');
    expect(
      parseCredentialText('GEMINI_API_KEY=AIza-test-value-1234567890', {
        maxBytes: 10,
      }).errors.join(' '),
    ).toContain('exceeds');
    expect(parseCredentialText('GEMINI_API_KEY="unterminated').errors.join(' ')).toContain(
      'not closed',
    );
  });
});
