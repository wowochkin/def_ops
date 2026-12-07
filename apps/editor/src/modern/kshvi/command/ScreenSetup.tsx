import { useCallback, useEffect, useState, type JSX } from 'react';
import { settingsStore } from '../../../expo/settings';
import { desktopWindows } from '../../../expo/windows';
import { parseDevices, type AudioDevice } from '../../../voice/audio-devices';
import {
  COMMAND_AUDIO_OUT_KEY,
  commandAudioOutputSupported,
  setCommandAudioOutput,
} from './audio/command-audio';
import { useCommandAudio } from './audio/CommandAudioProvider';
import {
  SCREEN_TITLES,
  assignmentFromLayout,
  commandLayout,
  defaultDetached,
  readDetached,
  writeDetached,
  assignmentProblem,
  browserDisplays,
  displayFromMonitor,
  readPlacement,
  writePlacement,
  type DisplayInfo,
  type ScreenAssignment,
} from './screen-setup';

const inApp = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

type DisplaysState =
  | Readonly<{ status: 'idle' | 'loading' | 'unsupported' }>
  | Readonly<{ status: 'ready'; displays: readonly DisplayInfo[] }>;

/** Настройка пульта: монитор каждого экрана и устройство вывода звука. */
export function ScreenSetup(props: Readonly<{
  onClose(): void;
  /** Закрыть окна экранов и раскрыть заново по новой раскладке. */
  onApply(): void;
}>): JSX.Element {
  const audio = useCommandAudio();
  const desktop = inApp();
  const [state, setState] = useState<DisplaysState>({ status: 'idle' });
  const [assignment, setAssignment] = useState<ScreenAssignment>({});
  const [outputs, setOutputs] = useState<readonly AudioDevice[]>([]);
  const [output, setOutput] = useState(() => localStorage.getItem(COMMAND_AUDIO_OUT_KEY) ?? '');
  const [named, setNamed] = useState(true);
  const [note, setNote] = useState<string | null>(null);

  const loadDisplays = useCallback(async () => {
    setState({ status: 'loading' });
    if (desktop) {
      const monitors = await desktopWindows().monitors().catch(() => []);
      const displays = [...monitors].sort((a, b) => a.x - b.x || a.y - b.y).map(displayFromMonitor);
      const saved = await settingsStore().load();
      setAssignment(assignmentFromLayout(saved.screens.order, saved.screens.detached ?? readDetached() ?? defaultDetached(displays.length), displays));
      setState({ status: 'ready', displays });
      return;
    }
    const displays = await browserDisplays();
    if (!displays) {
      setState({ status: 'unsupported' });
      return;
    }
    const placement = readPlacement();
    setAssignment({
      ...(placement[2] && displays.some(d => d.id === placement[2]!.id) ? { 2: placement[2].id } : {}),
      ...(placement[3] && displays.some(d => d.id === placement[3]!.id) ? { 3: placement[3].id } : {}),
    });
    setState({ status: 'ready', displays });
  }, [desktop]);

  const loadOutputs = useCallback(async () => {
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setOutputs(parseDevices(list).outputs);
      setNamed(list.some(device => device.kind === 'audiooutput' && device.label));
    } catch {
      setOutputs([]);
    }
  }, []);

  useEffect(() => {
    void loadOutputs();
    // В настольном приложении список мониторов даёт само приложение; в браузере нужен щелчок оператора.
    if (desktop) void loadDisplays();
  }, [desktop, loadDisplays, loadOutputs]);

  /** Браузер не называет устройства, пока не дан доступ к звуку: спросить и сразу отпустить микрофон. */
  const nameOutputs = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const track of stream.getTracks()) track.stop();
    } catch {
      setNote('Доступ к звуковым устройствам не дан — в списке останутся условные названия.');
    }
    await loadOutputs();
  };

  const chooseOutput = (id: string) => {
    setOutput(id);
    setCommandAudioOutput(id);
  };

  const testSound = () => {
    void audio.unlock().then(() => audio.cue('NEW_EVENT'));
  };

  const problem = assignmentProblem(assignment);
  const displays = state.status === 'ready' ? state.displays : [];

  const apply = async () => {
    if (problem) return;
    if (desktop) {
      const store = settingsStore();
      const saved = await store.load();
      const layout = commandLayout(assignment, displays);
      writeDetached(layout.detached);
      await store.save({ ...saved, screens: { ...saved.screens, order: layout.order, detached: layout.detached } });
    } else {
      const find = (screen: 2 | 3) => displays.find(display => display.id === assignment[screen]);
      const second = find(2);
      const third = find(3);
      writePlacement({ ...(second ? { 2: second } : {}), ...(third ? { 3: third } : {}) });
    }
    props.onApply();
    setNote('Раскладка сохранена, окна экранов раскрыты заново.');
  };

  return (
    <div className="command-setup" role="dialog" aria-modal="true" aria-label="Настройка экранов и звука">
      <div className="command-setup__panel">
        <header className="command-setup__head">
          <h2>Настройка экранов и звука</h2>
          <button type="button" onClick={props.onClose} aria-label="Закрыть настройку">×</button>
        </header>

        <section className="command-setup__section">
          <h3>Экраны</h3>
          {state.status === 'idle' && (
            <button type="button" onClick={() => void loadDisplays()}>Найти подключённые мониторы</button>
          )}
          {state.status === 'loading' && <p>Опрос мониторов…</p>}
          {state.status === 'unsupported' && (
            <p className="command-setup__hint">
              Браузер не дал список мониторов. Раскройте экраны 2 и 3 и перетащите окна на нужные телевизоры вручную
              (или откройте пульт в настольном приложении либо в браузере на основе Chromium и разрешите управление окнами).
            </p>
          )}
          {state.status === 'ready' && (
            <>
              {([1, 2, 3] as const).map(screen => {
                const fixed = !desktop && screen === 1;
                return (
                  <label key={screen} className="command-setup__row">
                    <span>{SCREEN_TITLES[screen]}</span>
                    {fixed ? (
                      <span className="command-setup__hint">окно пульта — перетащите его на нужный монитор</span>
                    ) : (
                      <select
                        aria-label={SCREEN_TITLES[screen]}
                        value={assignment[screen] ?? ''}
                        onChange={event => {
                          const value = event.currentTarget.value;
                          setAssignment(current => {
                            const next: Partial<Record<1 | 2 | 3, string>> = { ...current };
                            if (value) next[screen] = value;
                            else delete next[screen];
                            return next;
                          });
                        }}
                      >
                        <option value="">{desktop ? 'по порядку системы' : 'где откроет браузер'}</option>
                        {displays.map(display => (
                          <option key={display.id} value={display.id}>
                            {`${display.label} · ${display.width} × ${display.height}${display.primary ? ' · основной' : ''}`}
                          </option>
                        ))}
                      </select>
                    )}
                  </label>
                );
              })}
              <p className="command-setup__hint">{`Найдено мониторов: ${displays.length}.`}</p>
              {problem && <p className="command-setup__problem" role="alert">{problem}</p>}
              <button type="button" className="command-setup__apply" disabled={problem !== null} onClick={() => void apply()}>
                Применить и раскрыть экраны
              </button>
            </>
          )}
        </section>

        <section className="command-setup__section">
          <h3>Звук</h3>
          <label className="command-setup__row">
            <span>Куда выводить сигналы</span>
            <select
              aria-label="Устройство вывода звука"
              value={outputs.some(device => device.id === output) ? output : ''}
              disabled={!commandAudioOutputSupported()}
              onChange={event => chooseOutput(event.currentTarget.value)}
            >
              <option value="">Как в системе</option>
              {outputs.map(device => (
                <option key={device.id} value={device.id}>{device.label}</option>
              ))}
            </select>
          </label>
          {!commandAudioOutputSupported() && (
            <p className="command-setup__hint">Этот браузер выводит звук только на системное устройство.</p>
          )}
          {!named && outputs.length > 0 && (
            <button type="button" onClick={() => void nameOutputs()}>Показать названия устройств</button>
          )}
          <div className="command-setup__row">
            <button type="button" onClick={testSound}>Проверить звук</button>
            <label>
              <input
                type="checkbox"
                checked={audio.isMuted()}
                onChange={event => { audio.setMuted(event.currentTarget.checked); setNote(null); }}
              />
              {' '}Без звука (Alt+M)
            </label>
          </div>
        </section>

        {note && <p className="command-setup__hint" role="status">{note}</p>}
      </div>
    </div>
  );
}
