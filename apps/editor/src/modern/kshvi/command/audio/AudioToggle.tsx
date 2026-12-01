import { useCallback, useEffect, useState, type JSX } from 'react';
import { useCommandAudio } from './CommandAudioProvider';

export function AudioToggle(): JSX.Element {
  const audio = useCommandAudio();
  const [audioState, setAudioState] = useState(audio.state());

  useEffect(() => audio.onState(() => setAudioState(audio.state())), [audio]);

  const toggle = useCallback(() => {
    void audio.unlock();
    audio.setMuted(!audio.isMuted());
  }, [audio]);

  const muted = audio.isMuted();
  const label = muted ? 'Включить звук' : 'Выключить звук';

  return (
    <div className="command-audio-toggle">
      {audioState === 'LOCKED' && (
        <span className="command-audio-toggle__hint">Звук ждёт нажатия</span>
      )}
      <button
        type="button"
        className="command-audio-toggle__button"
        aria-pressed={muted}
        onClick={toggle}
      >
        {label}
      </button>
    </div>
  );
}