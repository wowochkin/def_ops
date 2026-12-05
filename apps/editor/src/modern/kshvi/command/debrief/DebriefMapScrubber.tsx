import { debriefFrameProjection, REVEALED_STATUS_LABELS, type CommandDebrief, type SideDebrief } from '@def-ops/kshvi/command';
import { useCallback, useEffect, useMemo, useState, type JSX } from 'react';
import type { CommandBus } from '../command-bus';
import { OperationMapScreen } from '../screens/OperationMapScreen';
import type { KshviClient } from '../../kshvi-api';
import type { DebriefOperationPayload } from './debrief-client';
import { formatDebriefMeasure } from './format-measure';
import { useOperationReplay } from './useOperationReplay';

function truthFrameAt(
  frames: SideDebrief['revealed']['truthVsKnowledge'],
  seq: number,
): SideDebrief['revealed']['truthVsKnowledge'][number] | null {
  let chosen: SideDebrief['revealed']['truthVsKnowledge'][number] | null = null;
  for (const frame of frames) {
    if (frame.seq > seq) continue;
    if (!chosen || frame.seq >= chosen.seq) chosen = frame;
  }
  return chosen;
}

function sideDebriefOf(debrief: CommandDebrief, sideId: string): SideDebrief {
  const side = debrief.sides.find(item => item.sideId === sideId);
  if (!side) throw new Error(`Сторона «${sideId}» отсутствует в разборе`);
  return side;
}

export function DebriefMapScrubber(props: Readonly<{
  debrief: CommandDebrief;
  operation: DebriefOperationPayload | null;
  sideId: string;
  exerciseId?: string;
  client?: KshviClient;
  bus?: CommandBus;
}>): JSX.Element {
  const side = sideDebriefOf(props.debrief, props.sideId);
  const lastSeq = props.operation?.facts.at(-1)?.seq ?? props.operation?.initial.journal.at(-1)?.seq ?? 0;
  const initialSeq = props.debrief.checkpoints[0]?.seq ?? lastSeq;

  const [mode, setMode] = useState<'KNOWLEDGE' | 'TRUTH'>('KNOWLEDGE');
  const [seq, setSeq] = useState(initialSeq);
  const replay = useOperationReplay(props.operation, seq);

  useEffect(() => {
    if (!props.bus) return;
    return props.bus.on((msg) => {
      if (msg.type === 'debriefCursor') setSeq(msg.seq);
    });
  }, [props.bus]);

  const publishSeq = useCallback(
    (next: number) => {
      setSeq(next);
      props.bus?.send({ type: 'debriefCursor', seq: next });
    },
    [props.bus],
  );

  const operationState = replay.state;
  const projection = useMemo(
    () => (operationState ? debriefFrameProjection(operationState, props.sideId, mode) : null),
    [mode, operationState, props.sideId],
  );

  const truthFrame = useMemo(
    () => truthFrameAt(side.revealed.truthVsKnowledge, seq),
    [seq, side.revealed.truthVsKnowledge],
  );

  const canMountMap = Boolean(projection && props.client && props.exerciseId && props.bus);

  return (
    <div className="debrief-map-scrubber">
      <div className="debrief-map-toolbar">
        <button
          type="button"
          aria-pressed={mode === 'KNOWLEDGE'}
          onClick={() => setMode('KNOWLEDGE')}
        >
          Что знала сторона
        </button>
        <button type="button" aria-pressed={mode === 'TRUTH'} onClick={() => setMode('TRUTH')}>
          Истина
        </button>
        <label>
          Позиция по журналу операции
          <input
            type="range"
            min={0}
            max={Math.max(replay.maxSeq, initialSeq)}
            value={seq}
            aria-label="Позиция по журналу операции"
            onChange={(event) => publishSeq(Number(event.target.value))}
          />
        </label>
      </div>

      <div className="debrief-map-stage" data-testid="debrief-map" data-mode={mode} data-seq={String(seq)}>
        {canMountMap ? (
          <OperationMapScreen
            projection={projection}
            exerciseId={props.exerciseId!}
            client={props.client!}
            bus={props.bus!}
          />
        ) : (
          <p className="debrief-map-stage__placeholder">Карта разбора</p>
        )}
      </div>

      {truthFrame && truthFrame.rows.length > 0 ? (
        <>
          <h3>Истина против знаний</h3>
          <table className="debrief-truth-table">
            <thead>
              <tr>
                <th>Единица</th>
                <th>Статус</th>
                <th>Ошибка, км</th>
                <th>Давность, мин</th>
              </tr>
            </thead>
            <tbody>
              {truthFrame.rows.map(row => (
                <tr key={row.unitId} data-testid="debrief-truth-row">
                  <td>{row.name}</td>
                  <td>{REVEALED_STATUS_LABELS[row.status]}</td>
                  <td>{formatDebriefMeasure(row.errorKm)}</td>
                  <td>{formatDebriefMeasure(row.ageMinutes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
    </div>
  );
}