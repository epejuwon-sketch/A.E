export const VOICE_PREFERENCES_KEY = 'ae.voice.preferences.v1';
export const VOICE_PREFERENCES_EVENT = 'ae.voice.preferences.changed';

export interface VoicePreferences {
  autoPlay: boolean;
  rate: number;
  volume: number;
  voiceURI: string | null;
  language: string;
}

export const DEFAULT_VOICE_PREFERENCES: VoicePreferences = {
  autoPlay: false,
  rate: 1,
  volume: 0.8,
  voiceURI: null,
  language: '',
};

function numberInRange(value: unknown, minimum: number, maximum: number, fallback: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, parsed));
}

function stringOrNull(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim().slice(0, max) : null;
}

export function sanitiseVoicePreferences(value: unknown): VoicePreferences {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ...DEFAULT_VOICE_PREFERENCES };
  }
  const record = value as Record<string, unknown>;
  return {
    autoPlay: record.autoPlay === true,
    rate: numberInRange(record.rate, 0.5, 2, DEFAULT_VOICE_PREFERENCES.rate),
    volume: numberInRange(record.volume, 0, 1, DEFAULT_VOICE_PREFERENCES.volume),
    voiceURI: stringOrNull(record.voiceURI, 240),
    language: stringOrNull(record.language, 24) ?? '',
  };
}

export function loadVoicePreferences(storage?: Pick<Storage, 'getItem'> | null): VoicePreferences {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    const raw = target?.getItem(VOICE_PREFERENCES_KEY);
    return raw ? sanitiseVoicePreferences(JSON.parse(raw)) : { ...DEFAULT_VOICE_PREFERENCES };
  } catch {
    return { ...DEFAULT_VOICE_PREFERENCES };
  }
}

export function saveVoicePreferences(
  preferences: VoicePreferences,
  storage?: Pick<Storage, 'setItem'> | null,
): VoicePreferences {
  const sanitised = sanitiseVoicePreferences(preferences);
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    target?.setItem(VOICE_PREFERENCES_KEY, JSON.stringify(sanitised));
  } catch {
    // Storage can be unavailable in private mode; the in-memory preference still applies.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(VOICE_PREFERENCES_EVENT, { detail: sanitised }));
  }
  return sanitised;
}

export interface SpeechSupport {
  supported: boolean;
  detail: string;
}

export function detectSpeechSynthesis(
  target: Pick<Window, 'speechSynthesis'> | null | undefined = typeof window === 'undefined'
    ? null
    : window,
): SpeechSupport {
  if (!target?.speechSynthesis || typeof globalThis.SpeechSynthesisUtterance !== 'function') {
    return {
      supported: false,
      detail:
        'This browser does not expose a usable SpeechSynthesis implementation, so replies cannot be read aloud here.',
    };
  }
  return {
    supported: true,
    detail:
      'Speech playback uses the browser or operating-system voice. A E does not generate or store an audio file.',
  };
}

export function splitSpeechText(text: string, maxChars = 220): string[] {
  const normalised = text
    .replace(/```[\s\S]*?```/g, ' Code block omitted from speech. ')
    .replace(/[`*_>#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20_000);
  if (!normalised) return [];
  const sentences = normalised.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if (!sentence) continue;
    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length <= maxChars) {
      current = candidate;
      continue;
    }
    if (current) chunks.push(current);
    if (sentence.length <= maxChars) {
      current = sentence;
      continue;
    }
    let rest = sentence;
    while (rest.length > maxChars) {
      const boundary = rest.lastIndexOf(' ', maxChars);
      const cut = boundary > 0 ? boundary : maxChars;
      chunks.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    current = rest;
  }
  if (current) chunks.push(current);
  return chunks.filter((chunk) => chunk.length > 0);
}
