import {
  COMMAND_INDICATORS,
  type CommandScenario,
} from '@def-ops/kshvi/command';
import { defaultScenarioSides, type ScenarioSide } from '../../../../../../../packages/kshvi/src/scenario/sides';

type Props = Readonly<{
  command: CommandScenario;
  scenarioSides: readonly ScenarioSide[];
  markers: readonly Readonly<{ id: string; name?: string | null }>[];
  onChange(command: CommandScenario): void;
  disabled?: boolean;
}>;

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function sideTitle(sides: readonly ScenarioSide[], sideId: string): string {
  return sides.find(item => item.id === sideId)?.name ?? sideId;
}

export function CommandPlanEditor({ command, scenarioSides, markers, onChange, disabled = false }: Props) {
  const sides = scenarioSides.length ? scenarioSides : defaultScenarioSides();

  function replace(next: CommandScenario) {
    onChange(next);
  }

  return <section className="command-section" aria-label="Замысел и план">
    <h3>Замысел и план</h3>
    <h4>Направления</h4>
    {command.directions.map(direction => <div key={direction.id} className="command-list-card">
      <div className="command-row-grid">
        <label>Название
          <input disabled={disabled} value={direction.name} maxLength={80}
            onChange={event => replace({
              ...command,
              directions: command.directions.map(item => item.id === direction.id ? { ...item, name: event.target.value } : item),
            })} />
        </label>
        <label>Сторона
          <select disabled={disabled} value={direction.sideId} onChange={event => replace({
            ...command,
            directions: command.directions.map(item => item.id === direction.id ? { ...item, sideId: event.target.value } : item),
          })}>
            {sides.map(side => <option key={side.id} value={side.id}>{sideTitle(sides, side.id)}</option>)}
          </select>
        </label>
      </div>
      <button type="button" disabled={disabled} onClick={() => replace({
        ...command,
        directions: command.directions.filter(item => item.id !== direction.id),
      })}>Удалить направление</button>
    </div>)}
    <button type="button" disabled={disabled} onClick={() => replace({
      ...command,
      directions: [...command.directions, { id: newId('dir'), name: 'Новое направление', sideId: sides[0]!.id }],
    })}>Добавить направление</button>

    <h4>Задачи</h4>
    {command.objectives.map(objective => <div key={objective.id} className="command-list-card">
      <div className="command-row-grid">
        <label>Название
          <input disabled={disabled} value={objective.title} maxLength={120}
            onChange={event => replace({
              ...command,
              objectives: command.objectives.map(item => item.id === objective.id ? { ...item, title: event.target.value } : item),
            })} />
        </label>
        <label>Сторона
          <select disabled={disabled} value={objective.sideId} onChange={event => replace({
            ...command,
            objectives: command.objectives.map(item => item.id === objective.id ? { ...item, sideId: event.target.value } : item),
          })}>
            {sides.map(side => <option key={side.id} value={side.id}>{side.name}</option>)}
          </select>
        </label>
        <label>Направление
          <select disabled={disabled} value={objective.directionId} onChange={event => replace({
            ...command,
            objectives: command.objectives.map(item => item.id === objective.id ? { ...item, directionId: event.target.value } : item),
          })}>
            <option value="">—</option>
            {command.directions.map(direction => <option key={direction.id} value={direction.id}>{direction.name}</option>)}
          </select>
        </label>
        <label>Рубеж
          <select disabled={disabled} value={objective.lineMarkerId ?? ''} onChange={event => replace({
            ...command,
            objectives: command.objectives.map(item => item.id === objective.id
              ? { ...item, lineMarkerId: event.target.value || null } : item),
          })}>
            <option value="">Без знака</option>
            {markers.map(marker => <option key={marker.id} value={marker.id}>{marker.name ?? marker.id}</option>)}
          </select>
        </label>
        <label>Срок
          <input type="datetime-local" disabled={disabled} value={toLocalInput(objective.deadlineAt)}
            onChange={event => replace({
              ...command,
              objectives: command.objectives.map(item => item.id === objective.id
                ? { ...item, deadlineAt: fromLocalInput(event.target.value, objective.deadlineAt) } : item),
            })} />
        </label>
      </div>
      <button type="button" disabled={disabled} onClick={() => replace({
        ...command,
        objectives: command.objectives.filter(item => item.id !== objective.id),
      })}>Удалить задачу</button>
    </div>)}
    <button type="button" disabled={disabled} onClick={() => replace({
      ...command,
      objectives: [...command.objectives, {
        id: newId('obj'),
        sideId: sides[0]!.id,
        directionId: command.directions[0]?.id ?? '',
        title: 'Новая задача',
        lineMarkerId: null,
        deadlineAt: command.time.endAt,
      }],
    })}>Добавить задачу</button>

    <h4>Плановые показатели</h4>
    {command.plannedIndicators.map(planned => <div key={planned.id} className="command-list-card">
      <div className="command-row-grid">
        <label>Сторона
          <select disabled={disabled} value={planned.sideId} onChange={event => replace({
            ...command,
            plannedIndicators: command.plannedIndicators.map(item => item.id === planned.id
              ? { ...item, sideId: event.target.value } : item),
          })}>
            {sides.map(side => <option key={side.id} value={side.id}>{side.name}</option>)}
          </select>
        </label>
        <label>Показатель
          <select aria-label="Показатель" disabled={disabled} value={planned.indicatorId} onChange={event => replace({
            ...command,
            plannedIndicators: command.plannedIndicators.map(item => item.id === planned.id
              ? { ...item, indicatorId: event.target.value } : item),
          })}>
            {COMMAND_INDICATORS.map(indicator => <option key={indicator.id} value={indicator.id}>
              {indicator.title} ({indicator.unit})
            </option>)}
          </select>
        </label>
        <label>Момент
          <input type="datetime-local" disabled={disabled} value={toLocalInput(planned.at)}
            onChange={event => replace({
              ...command,
              plannedIndicators: command.plannedIndicators.map(item => item.id === planned.id
                ? { ...item, at: fromLocalInput(event.target.value, planned.at) } : item),
            })} />
        </label>
        <label>Значение
          <input type="number" disabled={disabled} value={planned.value}
            onChange={event => replace({
              ...command,
              plannedIndicators: command.plannedIndicators.map(item => item.id === planned.id
                ? { ...item, value: Number(event.target.value) } : item),
            })} />
        </label>
      </div>
      <button type="button" disabled={disabled} onClick={() => replace({
        ...command,
        plannedIndicators: command.plannedIndicators.filter(item => item.id !== planned.id),
      })}>Удалить показатель</button>
    </div>)}
    <button type="button" disabled={disabled} onClick={() => replace({
      ...command,
      plannedIndicators: [...command.plannedIndicators, {
        id: newId('plan'),
        sideId: sides[0]!.id,
        indicatorId: COMMAND_INDICATORS[0]!.id,
        at: command.time.startAt,
        value: 0,
      }],
    })}>Добавить плановый показатель</button>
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