import { useEffect, useState } from 'react';
import type { PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import { commandScenarioReadiness, defaultCommandScenario, type CommandScenario } from '@def-ops/kshvi/command';
import { defaultScenarioSides } from '../../../../../../../packages/kshvi/src/scenario/sides';
import { CommandModesEditor } from './CommandModesEditor';
import { CommandPlanEditor } from './CommandPlanEditor';
import { CommandTimeEditor } from './CommandTimeEditor';
import { CommandThreatsEditor } from './CommandThreatsEditor';
import './command-step.css';

type Props = Readonly<{
  draft: PreparationDraft;
  onChange(draft: PreparationDraft): void;
  disabled?: boolean;
}>;

export function CommandScenarioStep({ draft, onChange, disabled = false }: Props) {
  const [command, setCommand] = useState(draft.command);
  useEffect(() => setCommand(draft.command), [draft.command]);
  const draftWithCommand = command == null ? draft : { ...draft, command };
  const readiness = commandScenarioReadiness(draftWithCommand);
  const scenarioSides = draft.sides ?? defaultScenarioSides();
  const markers = (draft.initialMap?.markers ?? []).map(marker => ({ id: marker.id, name: marker.name }));

  function replaceCommand(next: CommandScenario) {
    setCommand(next);
    onChange({ ...draft, command: next });
  }

  if (command == null) {
    return <section className="command-scenario-step" aria-label="Проведение">
      <div className="command-readiness-box">
        <p>Создайте раздел проведения, чтобы задать режимы, задачи, время, наращивание и события.</p>
        <ul>{readiness.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
      </div>
      <button type="button" disabled={disabled}
        onClick={() => {
          const created = defaultCommandScenario(draft);
          setCommand(created);
          onChange({ ...draft, command: created });
        }}>
        Создать раздел проведения
      </button>
    </section>;
  }

  return <section className="command-scenario-step" aria-label="Проведение">
    <div className="command-readiness-box">
      {readiness.ready
        ? <p className="command-readiness-ok">Сценарий готов к проведению</p>
        : <ul>{readiness.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}
    </div>
    <CommandModesEditor command={command} scenarioSides={scenarioSides} disabled={disabled} onChange={replaceCommand} />
    <CommandPlanEditor command={command} scenarioSides={scenarioSides} markers={markers} disabled={disabled} onChange={replaceCommand} />
    <CommandTimeEditor command={command} disabled={disabled} onChange={replaceCommand} />
    <CommandThreatsEditor command={command} scenarioSides={scenarioSides} markers={markers} disabled={disabled} onChange={replaceCommand} />
  </section>;
}