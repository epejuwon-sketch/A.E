'use client';

import { useMemo } from 'react';

import { useSpeechPlayback, useVoicePreferences } from '@/lib/client/useSpeechPlayback';

export function VoicePreferencesPanel() {
  const { preferences, update } = useVoicePreferences();
  const speech = useSpeechPlayback(preferences);
  const languages = useMemo(
    () => [...new Set(speech.voices.map((voice) => voice.lang))].sort(),
    [speech.voices],
  );
  const availableVoices = preferences.language
    ? speech.voices.filter((voice) => voice.lang.toLowerCase().startsWith(preferences.language))
    : speech.voices;

  return (
    <div className="ae-card" aria-labelledby="settings-voice-title">
      <h3 className="ae-card__title" id="settings-voice-title">
        Voice output
      </h3>
      <p className="ae-fineprint">
        Read assistant replies aloud with the voice supplied by this browser or operating system.
        Preferences stay in this browser and are never sent to the server.
      </p>

      {!speech.supported ? (
        <p className="ae-fineprint" role="status">
          {speech.supportDetail}
        </p>
      ) : (
        <div className="ae-form__grid" style={{ marginTop: 'var(--ae-space-3)' }}>
          <label className="ae-field">
            <span className="ae-field__label">Read new replies automatically</span>
            <input
              type="checkbox"
              checked={preferences.autoPlay}
              onChange={(event) => update({ autoPlay: event.target.checked })}
            />
            <span className="ae-fineprint">
              Off by default. Playback starts only after a completed assistant reply.
            </span>
          </label>

          <label className="ae-field" htmlFor="voice-language">
            <span className="ae-field__label">Preferred language</span>
            <select
              id="voice-language"
              value={preferences.language}
              onChange={(event) => update({ language: event.target.value, voiceURI: null })}
            >
              <option value="">System default</option>
              {languages.map((language) => (
                <option key={language} value={language}>
                  {language}
                </option>
              ))}
            </select>
          </label>

          <label className="ae-field" htmlFor="voice-name">
            <span className="ae-field__label">Voice</span>
            <select
              id="voice-name"
              value={preferences.voiceURI ?? ''}
              onChange={(event) => update({ voiceURI: event.target.value || null })}
              disabled={availableVoices.length === 0}
            >
              <option value="">
                {availableVoices.length === 0 ? 'System default voice' : 'Use default voice'}
              </option>
              {availableVoices.map((voice) => (
                <option key={voice.voiceURI} value={voice.voiceURI}>
                  {voice.name} ({voice.lang})
                </option>
              ))}
            </select>
          </label>

          <label className="ae-field" htmlFor="voice-rate">
            <span className="ae-field__label">Reading speed: {preferences.rate.toFixed(1)}×</span>
            <input
              id="voice-rate"
              type="range"
              min="0.5"
              max="2"
              step="0.1"
              value={preferences.rate}
              onChange={(event) => update({ rate: Number(event.target.value) })}
            />
          </label>

          <label className="ae-field" htmlFor="voice-volume">
            <span className="ae-field__label">Volume: {Math.round(preferences.volume * 100)}%</span>
            <input
              id="voice-volume"
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={preferences.volume}
              onChange={(event) => update({ volume: Number(event.target.value) })}
            />
          </label>

          <div className="ae-inline">
            <button
              type="button"
              className="ae-button ae-button--sm"
              onClick={() =>
                speech.state === 'speaking' || speech.state === 'paused'
                  ? speech.stop()
                  : speech.speak(
                      'A E is ready. This is a preview of the selected voice.',
                      'preview',
                    )
              }
            >
              {speech.state === 'speaking' || speech.state === 'paused'
                ? 'Stop preview'
                : 'Preview voice'}
            </button>
            <span className="ae-fineprint">
              {speech.voices.length > 0
                ? `${speech.voices.length} browser voices available`
                : 'The browser has not exposed its voice list; the system default will be used.'}
            </span>
          </div>

          <p className="ae-fineprint" role="status" aria-live="polite">
            {speech.error
              ? speech.error
              : speech.state === 'speaking'
                ? 'Speaking.'
                : speech.state === 'paused'
                  ? 'Playback paused.'
                  : 'Ready.'}
          </p>
        </div>
      )}
    </div>
  );
}
