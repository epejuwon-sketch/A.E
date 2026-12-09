import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSpeechPlayback } from '@/lib/client/useSpeechPlayback';
import { DEFAULT_VOICE_PREFERENCES } from '@/lib/client/voice';

class FakeUtterance {
  text: string;
  rate = 1;
  volume = 1;
  lang = '';
  voice: SpeechSynthesisVoice | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

let utterances: FakeUtterance[] = [];
const synth = {
  speak: vi.fn((utterance: FakeUtterance) => utterances.push(utterance)),
  cancel: vi.fn(),
  pause: vi.fn(),
  resume: vi.fn(),
  getVoices: vi.fn(() => []),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
};

function setSpeechSynthesis(value: unknown): void {
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value });
}

beforeEach(() => {
  utterances = [];
  vi.clearAllMocks();
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  setSpeechSynthesis(synth);
});

afterEach(() => {
  setSpeechSynthesis(undefined);
  vi.unstubAllGlobals();
});

describe('useSpeechPlayback', () => {
  it('reports unsupported instead of pretending playback is available', async () => {
    setSpeechSynthesis(undefined);
    const { result } = renderHook(() => useSpeechPlayback(DEFAULT_VOICE_PREFERENCES));
    await waitFor(() => expect(result.current.supported).toBe(false));

    act(() => result.current.speak('A reply.', 'message-1'));

    expect(result.current.state).toBe('error');
    expect(result.current.error).toContain('does not expose a usable SpeechSynthesis');
  });

  it('reports provider and browser playback failures honestly', async () => {
    const { result } = renderHook(() => useSpeechPlayback(DEFAULT_VOICE_PREFERENCES));
    await waitFor(() => expect(result.current.supported).toBe(true));

    act(() => result.current.speak('A reply.', 'message-1'));
    expect(result.current.state).toBe('speaking');
    expect(result.current.activeId).toBe('message-1');
    expect(synth.speak).toHaveBeenCalledTimes(1);

    act(() => utterances[0]?.onerror?.({ error: 'not-allowed' }));
    expect(result.current.state).toBe('error');
    expect(result.current.activeId).toBeNull();
    expect(result.current.error).toContain('blocked by the browser');
  });

  it('pauses and resumes an active utterance queue', async () => {
    const { result } = renderHook(() => useSpeechPlayback(DEFAULT_VOICE_PREFERENCES));
    await waitFor(() => expect(result.current.supported).toBe(true));

    act(() => result.current.speak('A reply.', 'message-1'));
    act(() => result.current.pause());
    expect(result.current.state).toBe('paused');
    expect(synth.pause).toHaveBeenCalledTimes(1);

    act(() => result.current.resume());
    expect(result.current.state).toBe('speaking');
    expect(synth.resume).toHaveBeenCalledTimes(1);
  });

  it('reports a browser rejection when speak throws', async () => {
    synth.speak.mockImplementationOnce(() => {
      throw new Error('no audio device');
    });
    const { result } = renderHook(() => useSpeechPlayback(DEFAULT_VOICE_PREFERENCES));
    await waitFor(() => expect(result.current.supported).toBe(true));

    act(() => result.current.speak('A reply.', 'message-1'));

    expect(result.current.state).toBe('error');
    expect(result.current.activeId).toBeNull();
    expect(result.current.error).toContain('rejected speech playback');
  });
});
