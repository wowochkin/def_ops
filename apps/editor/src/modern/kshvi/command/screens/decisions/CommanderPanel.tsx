import {
  STAFF_AREAS,
  STAFF_AREA_LABELS,
  type ActionType,
  type AreaBounds,
  type AssembledDecision,
  type DecisionCommand,
  type DecisionSection,
  type OperationClock,
} from '@def-ops/kshvi/command';
import { useState, type JSX } from 'react';
import './decisions.css';
import { BoundsEditor } from './BoundsEditor';
import { ConflictList } from './ConflictList';
import { ProposalQueue } from './ProposalQueue';
import {
  acceptVariantCommands,
  copyForEditCommand,
  rejectCommand,
  returnCommand,
  type ScreenActor,
} from './model/decision-actions';
import type { ConflictPair } from './model/conflicts';

export type CommanderPanelProps = Readonly<{
  actor: ScreenActor;
  proposals: readonly AssembledDecision[];
  decisions: readonly AssembledDecision[];
  sections: readonly DecisionSection[];
  clock: OperationClock;
  actionTypes: readonly ActionType[];
  areaBounds: readonly AreaBounds[];
  pairs: readonly ConflictPair[];
  sectionTitles: Readonly<Record<string, string>>;
  newDraftId(): string;
  onCommands(commands: readonly DecisionCommand[]): void;
  onOpenDraft(command: Extract<DecisionCommand, { type: 'assemble' }>): void;
  onPropose(decisionId: string): void;
}>;

type BoundsEdit = Readonly<{ area: (typeof STAFF_AREAS)[number]; bounds: AreaBounds }> | null;

function sharePercent(share: number): string {
  return `${Math.round(share * 100)} %`;
}

export function CommanderPanel(props: CommanderPanelProps): JSX.Element {
  const [boundsEdit, setBoundsEdit] = useState<BoundsEdit>(null);

  const operationSections = props.sections.filter(
    item => item.decider === 'COMMANDER' && item.status === 'OPEN',
  );

  const sideId = props.decisions[0]?.sideId ?? props.proposals[0]?.sideId ?? 'blue';

  const boundsForArea = (area: (typeof STAFF_AREAS)[number]): AreaBounds => {
    const found = props.areaBounds.find(item => item.sideId === sideId && item.area === area);
    if (found) return found;
    return {
      sideId,
      area,
      maxUnitShare: 0.5,
      maxResourceShare: 0.5,
      allowedActionTypeIds: props.actionTypes.filter(item => item.area === area).map(item => item.id),
      maxHorizonMinutes: 360,
    };
  };

  return (
    <div className="kshvi-command-decisions kshvi-dec-commander" data-testid="commander-panel">
      <ProposalQueue
        proposals={props.proposals}
        sections={props.sections}
        clock={props.clock}
        actor={props.actor}
        actionTypes={props.actionTypes}
        areaBounds={props.areaBounds}
        onAccept={id => {
          const chosen = props.proposals.find(item => item.id === id);
          if (!chosen) return;
          props.onCommands(acceptVariantCommands(chosen, props.decisions));
        }}
        onEdit={id => {
          const original = props.proposals.find(item => item.id === id);
          if (!original) return;
          const cmd = copyForEditCommand(original, props.newDraftId(), props.actor, props.clock.now);
          props.onOpenDraft(cmd);
        }}
        onReject={(reason, id) => props.onCommands([rejectCommand(id, reason)])}
        onReturn={(bounds, id) => props.onCommands([returnCommand(id, bounds)])}
      />

      <section className="kshvi-dec-commander-block">
        <h3>Решения уровня операции</h3>
        {operationSections.length === 0 ? (
          <p className="kshvi-dec-muted">Открытых секций уровня операции нет</p>
        ) : (
          <ul className="kshvi-dec-section-meta">
            {operationSections.map(section => (
              <li key={section.id}>{props.sectionTitles[section.id] ?? section.title}</li>
            ))}
          </ul>
        )}
      </section>

      <ConflictList
        pairs={props.pairs}
        actor={props.actor}
        sections={props.sections}
        titles={props.sectionTitles}
        onCommands={props.onCommands}
        onPropose={props.onPropose}
      />

      <section className="kshvi-dec-commander-block" data-testid="commander-bounds-table">
        <h3>Границы областей</h3>
        <table className="kshvi-dec-bounds-table">
          <thead>
            <tr>
              <th>Область</th>
              <th>Доля сил</th>
              <th>Доля ресурса</th>
              <th>Горизонт</th>
              <th>Действий</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {STAFF_AREAS.map(area => {
              const bounds = boundsForArea(area);
              return (
                <tr key={area}>
                  <td>{STAFF_AREA_LABELS[area]}</td>
                  <td>{sharePercent(bounds.maxUnitShare)}</td>
                  <td>{sharePercent(bounds.maxResourceShare)}</td>
                  <td>{bounds.maxHorizonMinutes} мин</td>
                  <td>{bounds.allowedActionTypeIds.length}</td>
                  <td>
                    <button
                      type="button"
                      className="kshvi-dec-chip"
                      onClick={() => setBoundsEdit({ area, bounds })}
                    >
                      Изменить границы
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {boundsEdit !== null && (
          <BoundsEditor
            initial={boundsEdit.bounds}
            actionTypes={props.actionTypes}
            submitLabel="Сохранить границы"
            onCancel={() => setBoundsEdit(null)}
            onSubmit={bounds => {
              props.onCommands([{ type: 'setBounds', bounds }]);
              setBoundsEdit(null);
            }}
          />
        )}
      </section>
    </div>
  );
}