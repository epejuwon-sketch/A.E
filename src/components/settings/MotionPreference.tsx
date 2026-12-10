'use client';

import { useEffect, useState } from 'react';

type MotionPreferenceValue = 'system' | 'reduced';

const STORAGE_KEY = 'ae.motion';

function apply(preference: MotionPreferenceValue) {
  if (preference === 'reduced') {
    document.documentElement.dataset.motion = 'reduced';
  } else {
    delete document.documentElement.dataset.motion;
  }
}

export function MotionPreference() {
  const [preference, setPreference] = useState<MotionPreferenceValue>('system');

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored === 'reduced' || stored === 'system') {
        // Hydrating from device storage is the external-system sync this effect exists for.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setPreference(stored);
        apply(stored);
      }
    } catch {
      // Preference stays at the system default when storage is unavailable.
    }
  }, []);

  const update = (value: MotionPreferenceValue) => {
    setPreference(value);
    apply(value);
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
    } catch {
      // Applying the preference still works for this session.
    }
  };

  return (
    <div className="ae-stack">
      <div className="ae-inline" role="group" aria-label="Motion preference">
        <button
          type="button"
          className="ae-button ae-button--sm"
          aria-pressed={preference === 'system'}
          onClick={() => update('system')}
        >
          Follow system
        </button>
        <button
          type="button"
          className="ae-button ae-button--sm"
          aria-pressed={preference === 'reduced'}
          onClick={() => update('reduced')}
        >
          Reduce motion
        </button>
      </div>
      <p className="ae-fineprint">
        Reduced motion disables transitions and smooth scrolling. The system setting is respected
        even when A E has no stored preference.
      </p>
    </div>
  );
}
