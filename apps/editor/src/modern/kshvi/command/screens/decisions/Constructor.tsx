import type {
  ActionType,
  AreaBounds,
  CommandUnit,
  DecisionSection,
  SideProjection,
} from '@def-ops/kshvi/command';
import type { JSX, ReactNode } from 'react';
import './decisions.css';
import { CONSTRUCTOR_STEP_LABELS } from './constructor-labels';
import type { ScreenActor } from './model/decision-actions';
import { stepComplete, stepsFor, type ConstructorAction, type ConstructorState, type ConstructorStep } from './model/constructor-state';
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
  actions?: ReactNode;
  onClose(): void;
}>;

function resolveActionType(actionTypes: readonly ActionType[], id: string | null): ActionType | null {
  if (id === null) return null;
  return actionTypes.find(item => item.id === id) ?? null;
}

function durationText(minutes: number): string {
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} ч` : `${hours} ч ${rest} мин`;
}

function stepSummary(step: ConstructorStep, state: ConstructorState, actionType: ActionType | null): string | null {
  switch (step) {
    case 'ACTION':
      return actionType?.title ?? null;
    case 'FORCES':
      return state.unitIds.length > 0 ? `выбрано: ${state.unitIds.length}` : null;
    case 'TARGET':
      return state.geometry ? 'указано' : null;
    case 'TIMING':
      return state.durationMinutes !== null ? durationText(state.durationMinutes) : null;
    case 'RESOURCE':
      return state.resourceAmount !== null ? String(state.resourceAmount) : null;
    default:
      return null;
  }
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
        {flow.map((step, index) => {
          const summary = stepSummary(step, props.state, actionType);
          const done = step !== 'REVIEW' && stepComplete(step, props.state, actionType);
          return (
            <button
              key={step}
              type="button"
              className="kshvi-dec-chip kshvi-dec-step"
              aria-label={CONSTRUCTOR_STEP_LABELS[step]}
              aria-current={props.state.step === step ? 'step' : undefined}
              data-done={done ? 'true' : undefined}
              onClick={() => props.dispatch({ type: 'goto', step })}
            >
              <span className="kshvi-dec-step-n">{done ? '✓' : index + 1}</span>
              <span>{CONSTRUCTOR_STEP_LABELS[step]}</span>
              {summary && <span className="kshvi-dec-step-value">{summary}</span>}
            </button>
          );
        })}
      </nav>
      <div className="kshvi-dec-constructor-body">{stepBody}</div>
      <div className="kshvi-dec-constructor-footer">
        {saveLine}
        <div className="kshvi-dec-constructor-nav">
          <button type="button" className="kshvi-dec-chip" disabled={!canBack} onClick={() => props.dispatch({ type: 'back' })}>
            ← Назад
          </button>
          <button type="button" className="kshvi-dec-chip" disabled={!canNext} onClick={() => props.dispatch({ type: 'next' })}>
            {canNext ? `Далее: ${CONSTRUCTOR_STEP_LABELS[flow[stepIndex + 1]!].toLowerCase()} →` : 'Далее'}
          </button>
          <button type="button" className="kshvi-dec-chip" onClick={() => props.onClose()}>
            Свернуть
          </button>
        </div>
        {props.actions}
      </div>
    </div>
  );
}
