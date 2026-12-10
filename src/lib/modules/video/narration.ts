export const GEMINI_TTS_VOICES = [
  'Kore',
  'Puck',
  'Charon',
  'Aoede',
  'Zephyr',
  'Fenrir',
  'Leda',
  'Enceladus',
  'Orus',
  'Autonoe',
  'Callirrhoe',
  'Despina',
  'Erinome',
  'Laomedeia',
  'Achernar',
  'Achird',
  'Algenib',
  'Algieba',
  'Alnilam',
  'Gacrux',
  'Iapetus',
  'Pulcherrima',
  'Rasalgethi',
  'Sadachbia',
  'Sadaltager',
  'Schedar',
  'Sulafat',
  'Umbriel',
  'Vindemiatrix',
  'Zubenelgenubi',
] as const;

export type GeminiTtsVoice = (typeof GEMINI_TTS_VOICES)[number];

export const TTS_LANGUAGES = [
  { code: '', label: 'Automatic language detection' },
  { code: 'en-US', label: 'English (United States)' },
  { code: 'en-GB', label: 'English (United Kingdom)' },
  { code: 'es-ES', label: 'Spanish (Spain)' },
  { code: 'fr-FR', label: 'French (France)' },
  { code: 'de-DE', label: 'German (Germany)' },
  { code: 'it-IT', label: 'Italian (Italy)' },
  { code: 'pt-BR', label: 'Portuguese (Brazil)' },
  { code: 'ja-JP', label: 'Japanese (Japan)' },
  { code: 'ko-KR', label: 'Korean (South Korea)' },
  { code: 'hi-IN', label: 'Hindi (India)' },
  { code: 'ar-XA', label: 'Arabic' },
  { code: 'zh-CN', label: 'Chinese (Mandarin, simplified)' },
] as const;

export const NARRATION_WORDS_PER_MINUTE = 150;

/**
 * A reading estimate, not a generated duration. Generated audio always reports
 * the duration parsed from the returned container.
 */
export function estimateNarrationSeconds(text: string): number {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 0;
  const words = cleaned.split(' ').filter((word) => word.length > 0).length;
  const sentences = cleaned.split(/[.!?]+/).filter((sentence) => sentence.trim().length > 0).length;
  const reading = (words / NARRATION_WORDS_PER_MINUTE) * 60;
  const pauses = Math.min(12, sentences * 0.22);
  return Math.max(0.5, Math.round((reading + pauses) * 10) / 10);
}

export function narrationWordCount(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0).length;
}

export function formatNarrationDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return 'unknown';
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')} estimated`;
}
