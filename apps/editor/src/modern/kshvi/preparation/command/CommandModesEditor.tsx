import {
  AGENT_BOLDNESS_LABELS,
  COMMAND_MODE_LABELS,
  COMMAND_MODES,
  STAFF_AREAS,
  STAFF_AREA_LABELS,
  type AgentBoldness,
  type CommandMode,
  type CommandScenario,
  type StaffAreaId,
} from '@def-ops/kshvi/command';
import { defaultScenarioSides, type ScenarioSide } from '../../../../../../../packages/kshvi/src/scenario/sides';

type Props = Readonly<{
  command: CommandScenario;
  scenarioSides: readonly ScenarioSide[];
  onChange(command: CommandScenario): void;
  disabled?: boolean;
}>;

function sideTitle(sides: readonly ScenarioSide[], sideId: string): string {
  return sides.find(item => item.id === sideId)?.name ?? sideId;
}

export function CommandModesEditor({ command, scenarioSides, onChange, disabled = false }: Props) {
  const sides = scenarioSides.length ? scenarioSides : defaultScenarioSides();

  function patch(patch: Partial<CommandScenario>) {
    onChange({ ...command, ...patch });
  }

  function toggleMode(mode: CommandMode, checked: boolean) {
    const next = checked
      ? [...new Set([...command.modes, mode])]
      : command.modes.filter(item => item !== mode);
    if (!next.length) return;
    patch({ modes: next });
  }

  function patchSide(sideId: string, patchSide: Partial<CommandScenario['sides'][number]>) {
    patch({
      sides: command.sides.map(side => side.sideId === sideId ? { ...side, ...patchSide } : side),
    });
  }

  function toggleStaffArea(area: StaffAreaId, checked: boolean) {
  const next = checked
      ? [...new Set([...command.staffAreas, area])]
      : command.staffAreas.filter(item => item !== area);
    patch({ staffAreas: next });
  }

  return <section className="command-section" aria-label="Режимы и стороны">
    <h3>Режимы и стороны</h3>
    <div className="command-mode-grid">
      {COMMAND_MODES.map(mode => <label key={mode}>
        <span>
          <input
            type="checkbox"
            disabled={disabled}
            aria-label={COMMAND_MODE_LABELS[mode]}
            checked={command.modes.includes(mode)}
            onChange={event => toggleMode(mode, event.target.checked)}
          />
          {' '}{COMMAND_MODE_LABELS[mode]}
        </span>
      </label>)}
    </div>
    {command.sides.map(side => <p key={side.sideId} className="command-side-block">
      <strong>{sideTitle(sides, side.sideId)}</strong>
      <div className="command-row-grid">
        <label>Играбельна
          <input
            type="checkbox"
            disabled={disabled}
            aria-label={`Играбельна: ${sideTitle(sides, side.sideId)}`}
            checked={side.playable}
            onChange={event => patchSide(side.sideId, { playable: event.target.checked })}
          />
        </label>
        <label>Готовность к риску
          <select
            disabled={disabled}
            value={side.agentBoldness}
            onChange={event => patchSide(side.sideId, { agentBoldness: event.target.value as AgentBoldness })}
          >
            {Object.entries(AGENT_BOLDNESS_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
      </div>
    </p>)}
    <h3>Области штаба</h3>
    <div className="command-staff-grid">
      {STAFF_AREAS.map(area => <label key={area}>
        <span>
          <input
            type="checkbox"
            disabled={disabled}
            checked={command.staffAreas.includes(area)}
            onChange={event => toggleStaffArea(area, event.target.checked)}
          />
          {' '}{STAFF_AREA_LABELS[area]}
        </span>
      </label>)}
    </div>
  </section>;
}