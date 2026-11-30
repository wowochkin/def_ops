import type { AreaBounds, DecisionSection, OperationClock } from '@def-ops/kshvi/command';
import type { JSX } from 'react';
import { RangeField } from '../controls';
import { formatClockTime, isoFromMinutesOffset, minutesFromNow } from '../constructor-labels';
import type { ConstructorAction, ConstructorState } from '../model/constructor-state';

const DEFAULT_MAX_START_MIN = 6 * 60;
const DURATION_MIN = 5;
const DURATION_MAX = 720;

export function TimingStep(props: {
  state: ConstructorState;
  section: DecisionSection;
  clock: OperationClock;
  bounds: AreaBounds | null;
  dispatch(action: ConstructorAction): void;
}): JSX.Element {
  const maxStart = Math.min(props.bounds?.maxHorizonMinutes ?? DEFAULT_MAX_START_MIN, DEFAULT_MAX_START_MIN);
  const startMinutes = Math.max(0, Math.min(maxStart, minutesFromNow(props.state.startAt, props.clock.now)));
  const duration = props.state.durationMinutes ?? DURATION_MIN;

  const marks: Array<{
    at: number;
    label: string;
    tone: 'checkpoint' | 'deadline' | 'irreversible' | 'bound';
  }> = [];

  const checkpointMin = minutesFromNow(props.clock.nextCheckpointAt, props.clock.now);
  if (checkpointMin >= 0 && checkpointMin <= maxStart) {
    marks.push({
      at: checkpointMin,
      label: `Контрольная точка: ${formatClockTime(props.clock.nextCheckpointAt)}`,
      tone: 'checkpoint',
    });
  }
  if (props.section.deadlineAt) {
    const at = minutesFromNow(props.section.deadlineAt, props.clock.now);
    if (at >= 0 && at <= maxStart) {
      marks.push({
        at,
        label: `Срок секции: ${formatClockTime(props.section.deadlineAt)}`,
        tone: 'deadline',
      });
    }
  }
  if (props.section.irreversibleAt) {
    const at = minutesFromNow(props.section.irreversibleAt, props.clock.now);
    if (at >= 0 && at <= maxStart) {
      marks.push({
        at,
        label: `Необратимый момент: ${formatClockTime(props.section.irreversibleAt)}`,
        tone: 'irreversible',
      });
    }
  }

  const startAfterIrreversible =
    props.section.irreversibleAt !== null &&
    Date.parse(props.state.startAt) >= Date.parse(props.section.irreversibleAt);

  return (
    <div className="kshvi-command-decisions kshvi-dec-timing">
      <RangeField
        label="Начало"
        value={startMinutes}
        min={0}
        max={maxStart}
        step={5}
        unit="мин"
        valueText={v => `${formatClockTime(isoFromMinutesOffset(props.clock.now, v))}, через ${v} мин`}
        marks={marks}
        onChange={v => props.dispatch({ type: 'setStart', startAt: isoFromMinutesOffset(props.clock.now, v) })}
      />
      <RangeField
        label="Срок исполнения"
        value={duration}
        min={DURATION_MIN}
        max={DURATION_MAX}
        step={5}
        unit="мин"
        onChange={v => props.dispatch({ type: 'setDuration', minutes: v })}
      />
      {startAfterIrreversible && (
        <p className="kshvi-dec-section-warn">Начало после необратимого момента</p>
      )}
    </div>
  );
}