import {
  MAJOR_EVENT_KIND_LABELS,
  MODERN_ASSET_KIND_LABELS,
  SKY_DENSITY_LABELS,
  type CommandScenario,
  type MajorEventKind,
  type ModernAssetKind,
  type SkyDensity,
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

export function CommandThreatsEditor({ command, scenarioSides, markers, onChange, disabled = false }: Props) {
  const sides = scenarioSides.length ? scenarioSides : defaultScenarioSides();

  function replace(next: CommandScenario) {
    onChange(next);
  }

  return <section className="command-section" aria-label="Угрозы и средства">
    <h3>Угрозы и средства</h3>
    <h4>События большого размера</h4>
    {command.majorEvents.map(event => <div key={event.id} className="command-list-card">
      <div className="command-row-grid">
        <label>Вид
          <select disabled={disabled} value={event.kind} onChange={changed => replace({
            ...command,
            majorEvents: command.majorEvents.map(item => item.id === event.id
              ? { ...item, kind: changed.target.value as MajorEventKind } : item),
          })}>
            {Object.entries(MAJOR_EVENT_KIND_LABELS).map(([id, title]) => <option key={id} value={id}>{title}</option>)}
          </select>
        </label>
        <label>Название
          <input disabled={disabled} value={event.title} maxLength={120} onChange={changed => replace({
            ...command,
            majorEvents: command.majorEvents.map(item => item.id === event.id
              ? { ...item, title: changed.target.value } : item),
          })} />
        </label>
        <label>Знак на карте
          <select disabled={disabled} value={event.markerId ?? ''} onChange={changed => replace({
            ...command,
            majorEvents: command.majorEvents.map(item => item.id === event.id
              ? { ...item, markerId: changed.target.value || null } : item),
          })}>
            <option value="">Без знака</option>
            {markers.map(marker => <option key={marker.id} value={marker.id}>{marker.name ?? marker.id}</option>)}
          </select>
        </label>
        <label>Начало окна
          <input type="datetime-local" disabled={disabled} value={toLocalInput(event.from)} onChange={changed => replace({
            ...command,
            majorEvents: command.majorEvents.map(item => item.id === event.id
              ? { ...item, from: fromLocalInput(changed.target.value, item.from) } : item),
          })} />
        </label>
        <label>Конец окна
          <input type="datetime-local" disabled={disabled} value={toLocalInput(event.to)} onChange={changed => replace({
            ...command,
            majorEvents: command.majorEvents.map(item => item.id === event.id
              ? { ...item, to: fromLocalInput(changed.target.value, item.to) } : item),
          })} />
        </label>
        <label>Вероятность
          <input type="range" min={0} max={1} step={0.05} disabled={disabled} value={event.probability}
            onChange={changed => replace({
              ...command,
              majorEvents: command.majorEvents.map(item => item.id === event.id
                ? { ...item, probability: Number(changed.target.value) } : item),
            })} />
        </label>
      </div>
      <button type="button" disabled={disabled} onClick={() => replace({
        ...command,
        majorEvents: command.majorEvents.filter(item => item.id !== event.id),
      })}>Удалить событие</button>
    </div>)}
    <button type="button" disabled={disabled} onClick={() => replace({
      ...command,
      majorEvents: [...command.majorEvents, {
        id: newId('major'),
        kind: 'OTHER',
        title: 'Новое событие',
        markerId: null,
        from: command.time.startAt,
        to: command.time.endAt,
        probability: 0.5,
      }],
    })}>Добавить событие</button>

    <h4>Районы неба</h4>
    {command.skyAreas.map(area => <div key={area.id} className="command-list-card">
      <div className="command-row-grid">
        <label>Сторона
          <select disabled={disabled} value={area.sideId} onChange={changed => replace({
            ...command,
            skyAreas: command.skyAreas.map(item => item.id === area.id ? { ...item, sideId: changed.target.value } : item),
          })}>
            {sides.map(side => <option key={side.id} value={side.id}>{side.name}</option>)}
          </select>
        </label>
        <label>Область (знак)
          <select disabled={disabled} value={area.markerId ?? ''} onChange={changed => replace({
            ...command,
            skyAreas: command.skyAreas.map(item => item.id === area.id
              ? { ...item, markerId: changed.target.value || null } : item),
          })}>
            <option value="">Без знака</option>
            {markers.map(marker => <option key={marker.id} value={marker.id}>{marker.name ?? marker.id}</option>)}
          </select>
        </label>
        <label>Плотность
          <select disabled={disabled} value={area.density} onChange={changed => replace({
            ...command,
            skyAreas: command.skyAreas.map(item => item.id === area.id
              ? { ...item, density: changed.target.value as SkyDensity } : item),
          })}>
            {Object.entries(SKY_DENSITY_LABELS).map(([id, title]) => <option key={id} value={id}>{title}</option>)}
          </select>
        </label>
      </div>
      <button type="button" disabled={disabled} onClick={() => replace({
        ...command,
        skyAreas: command.skyAreas.filter(item => item.id !== area.id),
      })}>Удалить район</button>
    </div>)}
    <button type="button" disabled={disabled} onClick={() => replace({
      ...command,
      skyAreas: [...command.skyAreas, { id: newId('sky'), sideId: sides[0]!.id, markerId: null, density: 'LOW' }],
    })}>Добавить район неба</button>

    <h4>Современные средства</h4>
    {command.modernAssets.map(asset => <div key={asset.id} className="command-list-card">
      <div className="command-row-grid">
        <label>Сторона
          <select disabled={disabled} value={asset.sideId} onChange={changed => replace({
            ...command,
            modernAssets: command.modernAssets.map(item => item.id === asset.id ? { ...item, sideId: changed.target.value } : item),
          })}>
            {sides.map(side => <option key={side.id} value={side.id}>{side.name}</option>)}
          </select>
        </label>
        <label>Вид
          <select disabled={disabled} value={asset.kind} onChange={changed => replace({
            ...command,
            modernAssets: command.modernAssets.map(item => item.id === asset.id
              ? { ...item, kind: changed.target.value as ModernAssetKind } : item),
          })}>
            {Object.entries(MODERN_ASSET_KIND_LABELS).map(([id, title]) => <option key={id} value={id}>{title}</option>)}
          </select>
        </label>
        <label>Количество
          <input type="number" min={0} step={1} disabled={disabled} value={asset.quantity}
            onChange={changed => replace({
              ...command,
              modernAssets: command.modernAssets.map(item => item.id === asset.id
                ? { ...item, quantity: Math.max(0, Math.trunc(Number(changed.target.value))) } : item),
            })} />
        </label>
      </div>
      <button type="button" disabled={disabled} onClick={() => replace({
        ...command,
        modernAssets: command.modernAssets.filter(item => item.id !== asset.id),
      })}>Удалить средство</button>
    </div>)}
    <button type="button" disabled={disabled} onClick={() => replace({
      ...command,
      modernAssets: [...command.modernAssets, { id: newId('asset'), sideId: sides[0]!.id, kind: 'RECON_DRONE', quantity: 1 }],
    })}>Добавить средство</button>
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