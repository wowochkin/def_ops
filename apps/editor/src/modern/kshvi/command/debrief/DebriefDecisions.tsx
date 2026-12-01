import {
  COMMANDER_CHOICE_LABELS,
  DECISION_STATUS_LABELS,
  STAFF_AREA_LABELS,
  type CommandDebrief,
  type DecisionReview,
  type SideDebrief,
  type StaffAreaId,
} from '@def-ops/kshvi/command';
import type { JSX } from 'react';
import { formatDebriefMeasure } from './format-measure';

function sideDebriefOf(debrief: CommandDebrief, sideId: string): SideDebrief {
  const side = debrief.sides.find(item => item.sideId === sideId);
  if (!side) throw new Error(`Сторона «${sideId}» отсутствует в разборе`);
  return side;
}

function decisionsByArea(decisions: readonly DecisionReview[]): Map<StaffAreaId, DecisionReview[]> {
  const map = new Map<StaffAreaId, DecisionReview[]>();
  for (const decision of decisions) {
    if (!decision.area) continue;
    const bucket = map.get(decision.area) ?? [];
    bucket.push(decision);
    map.set(decision.area, bucket);
  }
  return map;
}

function DecisionCard(props: Readonly<{ decision: DecisionReview }>): JSX.Element {
  const delivery = props.decision.delivery;
  const forecast = props.decision.forecast;
  return (
    <article className="debrief-decision-card">
      <p>Статус: {DECISION_STATUS_LABELS[props.decision.status]}</p>
      <p>Собрал: {props.decision.assembledBy?.userId ?? 'неизвестно'}</p>
      <p>Принял: {props.decision.decidedBy ?? 'неизвестно'}</p>
      <p>Выбор командующего: {COMMANDER_CHOICE_LABELS[props.decision.commanderChoice]}</p>
      {forecast ? (
        <p>
          Прогноз: потери {formatDebriefMeasure(forecast.lossesPersonnel)}, ресурс {formatDebriefMeasure(forecast.resourceSpent)}
        </p>
      ) : (
        <p>Прогноз: неизвестно</p>
      )}
      {props.decision.actual ? (
        <p>
          Исход: потери {formatDebriefMeasure(props.decision.actual.lossesPersonnel)}, ресурс{' '}
          {formatDebriefMeasure(props.decision.actual.resourceSpent)}
        </p>
      ) : (
        <p>Исход: неизвестно</p>
      )}
      <p>
        Доведение: задержка {formatDebriefMeasure(delivery.delayMinutes, 'мин')}
        {delivery.notDelivered ? ', не доведено' : ''}
      </p>
    </article>
  );
}

export function DebriefDecisions(props: Readonly<{ debrief: CommandDebrief; sideId: string }>): JSX.Element {
  const side = sideDebriefOf(props.debrief, props.sideId);
  const byArea = decisionsByArea(side.decisions);

  return (
    <div className="debrief-decisions">
      <h2>Решения по областям</h2>
      {[...byArea.entries()].map(([area, decisions]) => (
        <section key={area}>
          <h3>{STAFF_AREA_LABELS[area]}</h3>
          {decisions.map(decision => (
            <DecisionCard key={decision.decisionId} decision={decision} />
          ))}
        </section>
      ))}

      <h2>Люди</h2>
      {side.people.map(person => (
        <article key={person.userId} className="debrief-person" data-testid="debrief-person">
          <strong>{person.userId}</strong>
          <p>
            {person.role === 'COMMANDER' ? 'Командующий' : person.role === 'STAFF_OFFICER' ? 'Штабной' : 'Агент'} ·
            области {person.areas.map(area => STAFF_AREA_LABELS[area]).join(', ')}
          </p>
          <p>
            Собрал {person.assembled}, принял {person.accepted}, отклонил {person.rejected}
          </p>
        </article>
      ))}

      <h2>Нагрузка областей</h2>
      <table>
        <thead>
          <tr>
            <th>Область</th>
            <th>Занятость, мин</th>
            <th>Простой, мин</th>
            <th>Доля простоя</th>
          </tr>
        </thead>
        <tbody>
          {side.areas.map(area => (
            <tr key={area.area}>
              <td>{STAFF_AREA_LABELS[area.area]}</td>
              <td>{area.busyMinutes}</td>
              <td>{area.idleMinutes}</td>
              <td>{formatDebriefMeasure(area.idleShare)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}