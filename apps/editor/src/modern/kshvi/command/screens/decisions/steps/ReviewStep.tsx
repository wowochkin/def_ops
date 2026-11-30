import type {
  ActionType,
  AreaBounds,
  CommandUnit,
  OperationClock,
  RiskLevel,
} from '@def-ops/kshvi/command';
import type { JSX } from 'react';
import { boundsIssues, type BoundsIssue } from '../model/bounds-check';
import { RISK_LEVEL_LABELS } from '../model/labels';
import type { ConstructorAction, ConstructorState } from '../model/constructor-state';

export function ReviewStep(props: {
  state: ConstructorState;
  issues: readonly BoundsIssue[];
  showBounds: boolean;
  dispatch(action: ConstructorAction): void;
}): JSX.Element {
  return (
    <div className="kshvi-command-decisions kshvi-dec-review">
      <label className="kshvi-dec-range-label" htmlFor="kshvi-dec-risk">
        Чем рискуем
        <select
          id="kshvi-dec-risk"
          className="kshvi-dec-risk-select"
          value={props.state.riskLevel}
          onChange={event =>
            props.dispatch({ type: 'setRisk', level: event.currentTarget.value as RiskLevel })
          }
        >
          {(Object.keys(RISK_LEVEL_LABELS) as RiskLevel[]).map(level => (
            <option key={level} value={level}>
              {RISK_LEVEL_LABELS[level]}
            </option>
          ))}
        </select>
      </label>
      {props.showBounds && props.issues.length > 0 && (
        <ul className="kshvi-dec-bounds-list" data-testid="bounds-summary">
          {props.issues.map(issue => (
            <li key={issue.code}>За границей: {issue.text}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function reviewBoundsIssues(input: {
  bounds: AreaBounds | null;
  actionType: ActionType | null;
  state: ConstructorState;
  areaUnits: readonly CommandUnit[];
  resourcePool: number | null;
  clock: OperationClock;
}): readonly BoundsIssue[] {
  return boundsIssues({
    bounds: input.bounds,
    actionType: input.actionType,
    unitIds: input.state.unitIds,
    areaUnits: input.areaUnits,
    resourceAmount: input.state.resourceAmount,
    resourcePool: input.resourcePool,
    startAt: input.state.startAt,
    durationMinutes: input.state.durationMinutes,
    clock: input.clock,
  });
}