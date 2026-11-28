import type { CommandScenario } from '@def-ops/kshvi/command';

type Props = Readonly<{
  command: CommandScenario;
  onChange(command: CommandScenario): void;
  disabled?: boolean;
}>;

export function CommandTimeEditor({ command, onChange, disabled = false }: Props) {
  function patchTime(patch: Partial<CommandScenario['time']>) {
    onChange({ ...command, time: { ...command.time, ...patch } });
  }

  function patchCompletion(patch: Partial<CommandScenario['completion']>) {
    onChange({ ...command, completion: { ...command.completion, ...patch } });
  }

  function patchEscalation(next: CommandScenario['escalation']) {
    onChange({ ...command, escalation: next });
  }

  return <section className="command-section" aria-label="Время и завершение">
    <h3>Время и завершение</h3>
    <div className="command-row-grid">
      <label>Начало операции
        <input type="datetime-local" disabled={disabled} value={toLocalInput(command.time.startAt)}
          onChange={event => patchTime({ startAt: fromLocalInput(event.target.value, command.time.startAt) })} />
      </label>
      <label>Окончание
        <input type="datetime-local" disabled={disabled} value={toLocalInput(command.time.endAt)}
          onChange={event => patchTime({ endAt: fromLocalInput(event.target.value, command.time.endAt) })} />
      </label>
      <label>Темп (опер. мин / мин реаль.)
        <input type="number" min={1} step={1} disabled={disabled} value={command.time.tempo}
          onChange={event => patchTime({ tempo: Number(event.target.value) })} />
      </label>
      <label>Контрольные точки, опер. мин
        <input type="number" min={1} step={1} disabled={disabled} value={command.time.checkpointEveryOperationalMinutes}
          onChange={event => patchTime({ checkpointEveryOperationalMinutes: Number(event.target.value) })} />
      </label>
    </div>
    <label>
      <input type="checkbox" disabled={disabled} checked={command.time.checkpointsOnMajorEvents}
        onChange={event => patchTime({ checkpointsOnMajorEvents: event.target.checked })} />
      {' '}Контрольные точки на событиях большого размера
    </label>

    <h4>Условия завершения</h4>
    <div className="command-row-grid">
      <label>
        <input type="checkbox" disabled={disabled} checked={command.completion.onObjectiveOutcome}
          onChange={event => patchCompletion({ onObjectiveOutcome: event.target.checked })} />
        {' '}Завершать по исходу задач
      </label>
      <label>Боеспособность ниже, %
        <input type="number" min={1} max={100} step={1} disabled={disabled}
          value={command.completion.combatIneffectivePercent ?? ''}
          onChange={event => patchCompletion({
            combatIneffectivePercent: event.target.value === '' ? null : Number(event.target.value),
          })} />
      </label>
    </div>

    <h4>Наращивание</h4>
    {command.escalation.map((point, index) => <div key={`${point.at}-${index}`} className="command-list-card">
      <div className="command-row-grid">
        <label>Момент
          <input type="datetime-local" disabled={disabled} value={toLocalInput(point.at)}
            onChange={event => patchEscalation(command.escalation.map((item, itemIndex) => itemIndex === index
              ? { ...item, at: fromLocalInput(event.target.value, item.at) } : item))} />
        </label>
        <label>Интенсивность
          <input type="range" min={0} max={1} step={0.05} disabled={disabled} value={point.intensity}
            onChange={event => patchEscalation(command.escalation.map((item, itemIndex) => itemIndex === index
              ? { ...item, intensity: Number(event.target.value) } : item))} />
        </label>
      </div>
      <button type="button" disabled={disabled || command.escalation.length <= 1}
        onClick={() => patchEscalation(command.escalation.filter((_, itemIndex) => itemIndex !== index))}>
        Удалить точку
      </button>
    </div>)}
    <button type="button" disabled={disabled} onClick={() => patchEscalation([
      ...command.escalation,
      { at: command.time.endAt, intensity: 0.5 },
    ])}>Добавить точку наращивания</button>
  </section>;
}

function toLocalInput(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const date = new Date(ts);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

function fromLocalInput(value: string, fallback: string): string {
  if (!value) return fallback;
  return new Date(`${value}:00Z`).toISOString();
}