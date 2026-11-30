import type {
  ActionType,
  AreaBounds,
  CommandUnit,
  DecisionSection,
  SideProjection,
} from '@def-ops/kshvi/command';
import type { JSX } from 'react';
import './decisions.css';
import { CONSTRUCTOR_STEP_LABELS } from './constructor-labels';
import type { ScreenActor } from './model/decision-actions';
import { stepsFor, type ConstructorAction, type ConstructorState } from './model/constructor-state';
import { sectionCountdown } from './model/section-model';
import type { SaveState } from './ports/draft-saver';
import type { createMapPicker } from './ports/map-picker';
import { ActionStep } from './steps/ActionStep';
import { ForcesStep } from './steps/ForcesStep';
import { ResourceStep } from './steps/ResourceStep';
import { ReviewStep, reviewBoundsIssues } from './steps/ReviewStep';
import { TargetStep } from './steps/TargetStep';
import { TimingStep } from './steps/TimingStep';

export type ConstructorProps = Readonly<{
  state: ConstructorState;
  dispatch(action: ConstructorAction): void;
  section: DecisionSection;
  actionTypes: readonly ActionType[];
  areaUnits: readonly CommandUnit[];
  resourcePool(resource: NonNullable<ActionType['resource']>): number | null;
  projection: Pick<SideProjection, 'contacts' | 'ownUnits' | 'clock'>;
  bounds: AreaBounds | null;
  actor: ScreenActor;
  picker: ReturnType<typeof createMapPicker>;
  saveState: SaveState;
  saveError: string | null;
  onRetrySave(): void;
  onClose(): void;
}>;

function resolveActionType(actionTypes: readonly ActionType[], id: string | null): ActionType | null {
  if (id === null) return null;
  return actionTypes.find(item => item.id === id) ?? null;
}

export function Constructor(props: ConstructorProps): JSX.Element {
  const actionType = resolveActionType(props.actionTypes, props.state.actionTypeId);
  const flow = stepsFor(actionType);
  const countdown = sectionCountdown(props.section, props.projection.clock);
  const sectionGone =
    props.section.status === 'DEAD' || countdown.level === 'EXPIRED';

  const resourceAmountPool =
    actionType?.resource !== null && actionType?.resource !== undefined
      ? props.resourcePool(actionType.resource)
      : null;
  const issues = reviewBoundsIssues({
    bounds: props.bounds,
    actionType,
    state: props.state,
    areaUnits: props.areaUnits,
    resourcePool: resourceAmountPool,
    clock: props.projection.clock,
  });
  const isOfficer = props.actor.role === 'STAFF_OFFICER';

  const stepIndex = flow.indexOf(props.state.step);
  const canBack = stepIndex > 0;
  const canNext = stepIndex >= 0 && stepIndex < flow.length - 1;

  const saveLine = (() => {
    if (props.saveState === 'PENDING') return <span className="kshvi-dec-section-meta">Сохраняется…</span>;
    if (props.saveState === 'SAVED') return <span className="kshvi-dec-section-meta">Сохранено</span>;
    if (props.saveState === 'FAILED') {
      return (
        <button type="button" className="kshvi-dec-chip" onClick={() => props.onRetrySave()}>
          Не сохранено — повторить
        </button>
      );
    }
    return null;
  })();

  const stepBody = (() => {
    switch (props.state.step) {
      case 'ACTION':
        return <ActionStep state={props.state} actionTypes={props.actionTypes} dispatch={props.dispatch} />;
      case 'FORCES':
        return <ForcesStep state={props.state} areaUnits={props.areaUnits} dispatch={props.dispatch} />;
      case 'TARGET':
        return actionType?.target ? (
          <TargetStep
            state={props.state}
            actionType={actionType}
            projection={props.projection}
            picker={props.picker}
            dispatch={props.dispatch}
          />
        ) : null;
      case 'TIMING':
        return (
          <TimingStep
            state={props.state}
            section={props.section}
            clock={props.projection.clock}
            bounds={props.bounds}
            dispatch={props.dispatch}
          />
        );
      case 'RESOURCE':
        return actionType?.resource ? (
          <ResourceStep
            state={props.state}
            actionType={actionType}
            bounds={props.bounds}
            actor={props.actor}
            pool={props.resourcePool(actionType.resource)}
            dispatch={props.dispatch}
          />
        ) : null;
      case 'REVIEW':
        return <ReviewStep state={props.state} issues={issues} showBounds={isOfficer} dispatch={props.dispatch} />;
      default:
        return null;
    }
  })();

  return (
    <div className="kshvi-command-decisions kshvi-dec-constructor" data-testid="decision-constructor">
      {sectionGone && (
        <p className="kshvi-dec-section-warn" role="status">
          Секция погасла: черновик сохранён, принять и передать нельзя
        </p>
      )}
      <nav className="kshvi-dec-constructor-steps" aria-label="Шаги конструктора">
        {flow.map(step => (
          <button
            key={step}
            type="button"
            className="kshvi-dec-chip"
            aria-current={props.state.step === step ? 'step' : undefined}
            onClick={() => props.dispatch({ type: 'goto', step })}
          >
            {CONSTRUCTOR_STEP_LABELS[step]}
          </button>
        ))}
      </nav>
      <div className="kshvi-dec-constructor-body">{stepBody}</div>
      <div className="kshvi-dec-constructor-footer">
        {saveLine}
        <div className="kshvi-dec-constructor-nav">
          <button type="button" className="kshvi-dec-chip" disabled={!canBack} onClick={() => props.dispatch({ type: 'back' })}>
            Назад
          </button>
          <button type="button" className="kshvi-dec-chip" disabled={!canNext} onClick={() => props.dispatch({ type: 'next' })}>
            Далее
          </button>
          <button type="button" className="kshvi-dec-chip" onClick={() => props.onClose()}>
            Закрыть конструктор
          </button>
        </div>
      </div>
    </div>
  );
}
