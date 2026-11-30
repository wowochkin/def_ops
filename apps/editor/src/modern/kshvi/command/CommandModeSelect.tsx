import { useState, type JSX } from 'react';
import { COMMAND_MODE_LABELS, type CommandMode } from '@def-ops/kshvi/command';
import './command-room.css';

const MODE_HINT: Record<CommandMode, string> = {
  TEAM_VS_COMPUTER: 'Вторую сторону ведут агенты системы',
  TEAM_VS_TEAM: 'Вторая команда подключается к этому же сеансу своей стороной, чужая комната не видна',
};

export function CommandModeSelect(props: Readonly<{
  modes: readonly CommandMode[];
  sides: readonly Readonly<{ sideId: string; title: string }>[];
  fixedMode?: CommandMode;
  onChoose(choice: Readonly<{ mode: CommandMode; sideId: string }>): void;
}>): JSX.Element {
  const [mode, setMode] = useState<CommandMode | null>(props.fixedMode ?? null);
  const [sideId, setSideId] = useState<string | null>(null);
  const selectedMode = props.fixedMode ?? mode;
  const ready = selectedMode !== null && sideId !== null;

  return <section className="command-mode-select" aria-labelledby="command-mode-select-title">
    <h2 id="command-mode-select-title">Выбор режима проведения</h2>
  {!props.fixedMode && <div className="command-mode-select__modes">
      {props.modes.map(item => <button
        key={item}
        type="button"
        className="command-mode-select__mode"
        aria-pressed={selectedMode === item}
        onClick={() => setMode(item)}
      >{COMMAND_MODE_LABELS[item]}</button>)}
    </div>}
    <div className="command-mode-select__sides">
      {props.sides.map(side => <button
        key={side.sideId}
        type="button"
        className="command-mode-select__side"
        aria-pressed={sideId === side.sideId}
        onClick={() => setSideId(side.sideId)}
      >{side.title}</button>)}
    </div>
    {selectedMode !== null && <p className="command-mode-select__hint">{MODE_HINT[selectedMode]}</p>}
    <button type="button" className="command-mode-select__enter" disabled={!ready} onClick={() => {
      if (selectedMode !== null && sideId !== null) props.onChoose({ mode: selectedMode, sideId });
    }}>Войти в комнату</button>
  </section>;
}