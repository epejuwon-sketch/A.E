'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  DEFAULT_VOICE_PREFERENCES,
  detectSpeechSynthesis,
  loadVoicePreferences,
  sanitiseVoicePreferences,
  saveVoicePreferences,
  splitSpeechText,
  VOICE_PREFERENCES_EVENT,
  VOICE_PREFERENCES_KEY,
  type VoicePreferences,
} from './voice';

export type SpeechState = 'idle' | 'speaking' | 'paused' | 'error';

function speechError(error: SpeechSynthesisErrorEvent['error']): string {
  if (error === 'not-allowed') return 'Speech playback was blocked by the browser.';
  if (error === 'audio-busy') return 'The audio device is busy. Stop other playback and try again.';
  if (error === 'network') return 'The browser could not load the selected voice.';
  if (error === 'synthesis-unavailable') return 'No speech voice is available on this device.';
  if (error === 'language-unavailable') return 'The selected language is unavailable for speech.';
  return 'Speech playback stopped unexpectedly.';
}

export function useVoicePreferences() {
  const [preferences, setPreferences] = useState<VoicePreferences>({
    ...DEFAULT_VOICE_PREFERENCES,
  });

  useEffect(() => {
    queueMicrotask(() => setPreferences(loadVoicePreferences()));
    const onEvent = (event: Event) => {
      if (event instanceof CustomEvent) {
        setPreferences(sanitiseVoicePreferences(event.detail));
      } else {
        setPreferences(loadVoicePreferences());
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === VOICE_PREFERENCES_KEY) setPreferences(loadVoicePreferences());
    };
    window.addEventListener(VOICE_PREFERENCES_EVENT, onEvent);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(VOICE_PREFERENCES_EVENT, onEvent);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const update = useCallback((patch: Partial<VoicePreferences>) => {
    setPreferences((current) => saveVoicePreferences({ ...current, ...patch }));
  }, []);

  return { preferences, update };
}

export function useSpeechPlayback(preferences: VoicePreferences) {
  const [supported, setSupported] = useState(false);
  const [supportDetail, setSupportDetail] = useState('');
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [state, setState] = useState<SpeechState>('idle');
  const [error, setError] = useState<string | null>(null);
  const preferencesRef = useRef(preferences);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const chunksRef = useRef<string[]>([]);
  const indexRef = useRef(0);
  const cancelledRef = useRef(false);
  const mountedRef = useRef(true);
  const speakChunkRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    preferencesRef.current = preferences;
  }, [preferences]);

  useEffect(() => {
    voicesRef.current = voices;
  }, [voices]);

  useEffect(() => {
    mountedRef.current = true;
    const support = detectSpeechSynthesis();
    queueMicrotask(() => {
      setSupported(support.supported);
      setSupportDetail(support.detail);
    });
    if (!support.supported || typeof window === 'undefined') return;
    const synth = window.speechSynthesis;
    const loadVoices = () => {
      try {
        setVoices(synth.getVoices());
      } catch {
        setVoices([]);
      }
    };
    loadVoices();
    synth.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      mountedRef.current = false;
      synth.removeEventListener?.('voiceschanged', loadVoices);
      cancelledRef.current = true;
      synth.cancel();
    };
  }, []);

  const finish = useCallback(() => {
    if (!mountedRef.current) return;
    setActiveId(null);
    setState('idle');
  }, []);

  const speakChunk = useCallback(() => {
    if (!mountedRef.current || cancelledRef.current) return;
    const text = chunksRef.current[indexRef.current];
    if (!text) {
      finish();
      return;
    }
    const synth = window.speechSynthesis;
    let utterance: SpeechSynthesisUtterance;
    try {
      utterance = new SpeechSynthesisUtterance(text);
    } catch {
      setError('The browser could not create a speech utterance.');
      setActiveId(null);
      setState('error');
      return;
    }
    const current = preferencesRef.current;
    utterance.rate = current.rate;
    utterance.volume = current.volume;
    const selected = current.voiceURI
      ? voicesRef.current.find((voice) => voice.voiceURI === current.voiceURI)
      : null;
    const languageVoice = current.language
      ? voicesRef.current.find((voice) => voice.lang.toLowerCase().startsWith(current.language))
      : null;
    const voice = selected ?? languageVoice;
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else if (current.language) {
      utterance.lang = current.language;
    }
    utterance.onend = () => {
      if (!mountedRef.current || cancelledRef.current) return;
      indexRef.current += 1;
      speakChunkRef.current();
    };
    utterance.onerror = (event) => {
      if (!mountedRef.current || cancelledRef.current) return;
      if (event.error === 'interrupted' || event.error === 'canceled') return;
      setError(speechError(event.error));
      setActiveId(null);
      setState('error');
    };
    try {
      synth.speak(utterance);
    } catch {
      setError('The browser rejected speech playback.');
      setActiveId(null);
      setState('error');
    }
  }, [finish]);

  useEffect(() => {
    speakChunkRef.current = speakChunk;
  }, [speakChunk]);

  const stop = useCallback(() => {
    cancelledRef.current = true;
    chunksRef.current = [];
    indexRef.current = 0;
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Cancellation is best-effort across browsers.
      }
    }
    setActiveId(null);
    setState('idle');
  }, []);

  const speak = useCallback(
    (text: string, messageId: string) => {
      if (!supported) {
        setError(
          supportDetail ||
            'This browser does not expose a usable SpeechSynthesis implementation, so replies cannot be read aloud here.',
        );
        setState('error');
        return;
      }
      const chunks = splitSpeechText(text);
      if (chunks.length === 0) {
        setError('There is no readable text in this reply.');
        setState('error');
        return;
      }
      cancelledRef.current = true;
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Continue with a fresh utterance queue.
      }
      chunksRef.current = chunks;
      indexRef.current = 0;
      cancelledRef.current = false;
      setError(null);
      setActiveId(messageId);
      setState('speaking');
      speakChunk();
    },
    [speakChunk, supported, supportDetail],
  );

  const pause = useCallback(() => {
    if (!supported || state !== 'speaking') return;
    try {
      window.speechSynthesis.pause();
      setState('paused');
    } catch {
      setError('Speech playback could not be paused.');
      setState('error');
    }
  }, [state, supported]);

  const resume = useCallback(() => {
    if (!supported || state !== 'paused') return;
    try {
      window.speechSynthesis.resume();
      setState('speaking');
    } catch {
      setError('Speech playback could not be resumed.');
      setState('error');
    }
  }, [state, supported]);

  return {
    supported,
    supportDetail,
    voices,
    activeId,
    state,
    error,
    speak,
    pause,
    resume,
    stop,
  };
}
