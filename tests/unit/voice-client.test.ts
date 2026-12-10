import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_VOICE_PREFERENCES,
  detectSpeechSynthesis,
  loadVoicePreferences,
  sanitiseVoicePreferences,
  saveVoicePreferences,
  splitSpeechText,
  VOICE_PREFERENCES_KEY,
} from '@/lib/client/voice';

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('voice preferences', () => {
  it('clamps unsafe or malformed values instead of trusting local storage', () => {
    expect(
      sanitiseVoicePreferences({
        autoPlay: 'yes',
        rate: 99,
        volume: -4,
        voiceURI: 42,
        language: 'x'.repeat(100),
      }),
    ).toEqual({
      autoPlay: false,
      rate: 2,
      volume: 0,
      voiceURI: null,
      language: 'xxxxxxxxxxxxxxxxxxxxxxxx',
    });
    expect(sanitiseVoicePreferences(null)).toEqual(DEFAULT_VOICE_PREFERENCES);
  });

  it('persists only the sanitised browser preference object', () => {
    saveVoicePreferences({ ...DEFAULT_VOICE_PREFERENCES, rate: 1.4, autoPlay: true });
    const raw = window.localStorage.getItem(VOICE_PREFERENCES_KEY);
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw!)).toMatchObject({ rate: 1.4, autoPlay: true });
    expect(loadVoicePreferences()).toMatchObject({ rate: 1.4, autoPlay: true });
  });

  it('survives malformed local storage', () => {
    window.localStorage.setItem(VOICE_PREFERENCES_KEY, '{not-json');
    expect(loadVoicePreferences()).toEqual(DEFAULT_VOICE_PREFERENCES);
  });
});

describe('speech support', () => {
  it('reports unsupported honestly when SpeechSynthesis is missing', () => {
    expect(detectSpeechSynthesis(null)).toMatchObject({ supported: false });
  });

  it('reports support when the browser exposes a complete SpeechSynthesis implementation', () => {
    vi.stubGlobal('SpeechSynthesisUtterance', class {});
    expect(detectSpeechSynthesis({ speechSynthesis: {} } as never)).toMatchObject({
      supported: true,
    });
  });

  it('does not claim support when the utterance constructor is missing', () => {
    expect(detectSpeechSynthesis({ speechSynthesis: {} } as never)).toMatchObject({
      supported: false,
    });
  });
});

describe('speech chunking', () => {
  it('splits long replies at sentence and word boundaries without exceeding the limit', () => {
    const chunks = splitSpeechText(
      'First sentence. Second sentence is longer and should still be split into readable pieces.\n\nThird sentence.',
      40,
    );
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(40);
    expect(chunks.join(' ')).toContain('First sentence.');
  });

  it('omits code fences from speech and returns nothing for blank content', () => {
    expect(splitSpeechText('```js\nconst secret = 1;\n```\nRead this.')).toEqual([
      'Code block omitted from speech. Read this.',
    ]);
    expect(splitSpeechText('   ')).toEqual([]);
  });
});
