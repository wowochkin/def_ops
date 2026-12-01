import {
  CAUSE_KIND_LABELS,
  STAFF_AREA_LABELS,
  type CommandDebrief,
  type SideDebrief,
} from './debrief-package';
import type { JSX } from 'react';
import { formatDebriefMeasure, formatEnemyKnown } from './format-measure';

function formatPlanAt(at: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(at);
  if (!match) return at;
  return `${match[3]}.${match[2]}.${match[1]} ${match[4]}`;
}

function planCauseLine(kind: keyof typeof CAUSE_KIND_LABELS, text: string): string {
  if (kind === 'UNEXPLAINED') return text;
  return `${CAUSE_KIND_LABELS[kind]}: ${text}`;
}

function sideDebriefOf(debrief: CommandDebrief, sideId: string): SideDebrief {
  const side = debrief.sides.find(item => item.sideId === sideId);
  if (!side) throw new Error(`Сторона «${sideId}» отсутствует в разборе`);
  return side;
}

export function DebriefTimeline(props: Readonly<{ debrief: CommandDebrief; sideId: string }>): JSX.Element {
  const side = sideDebriefOf(props.debrief, props.sideId);

  return (
    <div className="debrief-timeline">
      <h2>Ход операции по контрольным точкам</h2>
      {side.timeline.map((entry, index) => (
        <article key={`${entry.seq}-${index}`} className="debrief-checkpoint" data-testid="debrief-checkpoint">
          <h3>{entry.kind === 'END' ? 'Конец операции' : `Контрольная точка ${entry.index ?? '—'}`}</h3>
          <p>{formatEnemyKnown(entry.enemyKnown, entry.enemyTotal)}</p>
          <p>
            Решения: собрано {entry.assembled}, принято {entry.accepted}, доведено {entry.delivered}, сорвано {entry.failed}
          </p>
          {entry.carriedOver.length > 0 ? (
            <section>
              <h4>Осталось прежнему приказу</h4>
              <ul>
                {entry.carriedOver.map(item => (
                  <li key={`${item.sectionId}-${item.decisionId ?? 'none'}`}>
                    {STAFF_AREA_LABELS[item.area]} · раздел {item.sectionId}
                    {item.decisionId ? ` · решение ${item.decisionId}` : ''}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </article>
      ))}

      <h2>План и факт</h2>
      {side.planFact.rows.map(row => (
        <div
          key={`${row.indicatorId}@${row.at}`}
          className={`debrief-plan-row${row.broken ? ' debrief-plan-row--broken' : ''}`}
          data-testid="debrief-plan-row"
        >
          <strong>{row.title}</strong>
          <span> · {row.unit}</span>
          <p>Время {formatPlanAt(row.at)}</p>
          <p>
            План {formatDebriefMeasure(row.planned)} · факт{' '}
            <span className={row.actual === null ? 'debrief-measure--unknown' : undefined}>
              {formatDebriefMeasure(row.actual)}
            </span>
            {' · '}отклонение {formatDebriefMeasure(row.deviation)}
          </p>
          {row.broken ? <p>срыв</p> : null}
          {row.causes.length > 0 ? (
            <ul>
              {row.causes.map((cause, causeIndex) => (
                <li key={`${cause.kind}-${cause.at}-${causeIndex}`}>
                  {planCauseLine(cause.kind, cause.text)}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ))}

      {side.turningPoints.length > 0 ? (
        <>
          <h2>Точки перелома</h2>
          {side.turningPoints.map((point, index) => (
            <article key={`${point.indicatorId}-${index}`}>
              <strong>{point.title}</strong>
              <p>
                {formatDebriefMeasure(point.before)} → {formatDebriefMeasure(point.after)} ({formatDebriefMeasure(point.delta)})
              </p>
            </article>
          ))}
        </>
      ) : null}
    </div>
  );
}