import { STAFF_AREA_LABELS, type CommandDebrief, type StaffAreaId } from '@def-ops/kshvi/command';
import type { JSX } from 'react';
import type { CommandBus } from '../command-bus';
import type { KshviClient } from '../../kshvi-api';
import type { CommandDebriefResponse, DebriefOperationPayload } from './debrief-client';
import { DebriefDecisions } from './DebriefDecisions';
import { DebriefMapScrubber } from './DebriefMapScrubber';
import { DebriefTimeline } from './DebriefTimeline';
import './debrief.css';

export type DebriefScreen = 1 | 2 | 3 | 'facilitator';

export function DebriefView(props: Readonly<{
  response: CommandDebriefResponse;
  operation: DebriefOperationPayload | null;
  screen: DebriefScreen;
  sideId: string;
  onSideChange?(sideId: string): void;
  exerciseId?: string;
  client?: KshviClient;
  bus?: CommandBus;
}>): JSX.Element {
  const { debrief } = props.response;

  if (props.screen === 1) {
    return (
      <div className="debrief">
        <DebriefTimeline debrief={debrief} sideId={props.sideId} />
      </div>
    );
  }

  if (props.screen === 2) {
    return (
      <div className="debrief">
        <DebriefMapScrubber
          debrief={debrief}
          operation={props.operation}
          sideId={props.sideId}
          exerciseId={props.exerciseId}
          client={props.client}
          bus={props.bus}
        />
      </div>
    );
  }

  if (props.screen === 3) {
    return (
      <div className="debrief">
        <DebriefDecisions debrief={debrief} sideId={props.sideId} />
      </div>
    );
  }

  return (
    <div className="debrief debrief--facilitator">
      {debrief.twoTeams ? (
        <section>
          <h2>Разрыв знаний сторон</h2>
          <table aria-label="Разрыв знаний сторон">
            <thead>
              <tr>
                <th>Сторона</th>
                <th>Известно</th>
                <th>Всего</th>
                <th>Доля ложных</th>
                <th>Средняя ошибка, км</th>
              </tr>
            </thead>
            <tbody>
              {debrief.twoTeams.knowledgeGap.map((row, index) => (
                <tr key={`${row.sideId}-${index}`}>
                  <td>{row.sideId}</td>
                  <td>{row.enemyKnown}</td>
                  <td>{row.enemyTotal}</td>
                  <td>{row.falseShare ?? 'неизвестно'}</td>
                  <td>{row.meanErrorKm ?? 'неизвестно'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      <div className="debrief-facilitator-columns">
        {debrief.sides.map(side => (
          <div key={side.sideId} className="debrief-side-column" data-testid="debrief-side-column">
            <h2>Сторона {side.sideId}</h2>
            <DebriefTimeline debrief={debrief} sideId={side.sideId} />
            <DebriefDecisions debrief={debrief} sideId={side.sideId} />
            {props.response.audience === 'TRUTH' ? (
              <section>
                <h3>Раскрытое скрытое</h3>
                <ul>
                  {side.revealed.opposingDecisions.map(item => (
                    <li key={item.decisionId}>
                      {item.sideId}: {item.actionTypeId} ({STAFF_AREA_LABELS[item.sideId as StaffAreaId] ?? item.sideId})
                    </li>
                  ))}
                  {side.revealed.agentIntents.map((item, index) => (
                    <li key={`intent-${index}`}>{item.summary}</li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}