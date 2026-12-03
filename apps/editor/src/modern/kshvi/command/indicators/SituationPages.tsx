import { useMemo, type JSX } from 'react';
import type { SideProjection } from '@def-ops/kshvi/command';
import { Quantity } from '../Quantity';
import type { IndicatorView } from './indicator-model';
import {
  directionRows,
  forceSummary,
  formatLeft,
  formatStamp,
  operationDay,
  POSTURE_LABELS,
  sidePosture,
  type ObjectiveState,
} from './situation-model';

const CONTACT_CLASS: Readonly<Record<string, string>> = {
  COMMAND_POST: 'пункты управления',
  SUPPLY: 'тыловые объекты',
  COMBAT: 'боевые подразделения',
  UNKNOWN: 'не опознано',
};

const OBJECTIVE_STATE: Readonly<Record<ObjectiveState, string>> = {
  ACTIVE: 'выполняется',
  BROKEN: 'план сорван',
  OVERDUE: 'срок истёк',
};

function Banner(props: Readonly<{ projection: SideProjection }>): JSX.Element {
  const posture = sidePosture(props.projection);
  const main = props.projection.directions.find(item => item.sideId === props.projection.sideId && /главн/i.test(item.name));
  return (
    <section className="ind-sit-banner" data-posture={posture}>
      <p className="ind-sit-banner__posture">{POSTURE_LABELS[posture]}</p>
      <p className="ind-sit-banner__meta">
        День операции {operationDay(props.projection)} · {formatStamp(props.projection.clock.now)}
        {main ? ` · главный удар: ${main.name.replace(/\s*\(.*\)$/, '')}` : ''}
      </p>
    </section>
  );
}

export function SituationPage(props: Readonly<{ projection: SideProjection; views: readonly IndicatorView[] }>): JSX.Element {
  const { projection } = props;
  const forces = useMemo(() => forceSummary(projection.ownUnits), [projection.ownUnits]);
  const busyUnits = new Set(projection.decisions
    .filter(item => ['ACCEPTED', 'SENT', 'DELIVERED', 'EXECUTING'].includes(item.status))
    .flatMap(item => item.unitIds)).size;
  const contacts = projection.contacts;
  const byClass = new Map<string, number>();
  for (const contact of contacts) byClass.set(contact.observedClass ?? 'UNKNOWN', (byClass.get(contact.observedClass ?? 'UNKNOWN') ?? 0) + 1);
  const now = Date.parse(projection.clock.now);
  const freshest = contacts.length > 0
    ? Math.round(Math.min(...contacts.map(item => now - Date.parse(item.observedAt))) / 60_000)
    : null;
  const conditions = props.views.filter(view => view.group === 'Погода и местность' && view.value !== null).slice(0, 4);
  const reports = projection.reports
    .filter(item => item.severity !== 'ROUTINE')
    .slice(-6)
    .reverse();
  const urgent = projection.sections
    .filter(item => item.status === 'OPEN' && item.deadlineAt)
    .sort((a, b) => Date.parse(a.deadlineAt!) - Date.parse(b.deadlineAt!))
    .slice(0, 5);

  return (
    <div className="ind-sit" data-testid="indicator-situation">
      <Banner projection={projection} />
      <div className="ind-sit__grid">
        <section className="ind-sit-card">
          <h3>Свои силы</h3>
          <p className="ind-sit-card__big"><Quantity value={forces.strengthPct} unit="%" /> <span>укомплектованность</span></p>
          <ul>
            <li>Соединений и частей: <b>{forces.units}</b></li>
            <li>Без связи: <b>{forces.noComms}</b></li>
            <li>Выполняют решения: <b>{busyUnits}</b></li>
          </ul>
        </section>
        <section className="ind-sit-card">
          <h3>Противник по нашим данным</h3>
          <p className="ind-sit-card__big"><Quantity value={contacts.length} unit="ед." /> <span>обнаружено</span></p>
          <ul>
            {[...byClass].map(([cls, n]) => <li key={cls}>{CONTACT_CLASS[cls] ?? cls}: <b>{n}</b></li>)}
            <li>Свежесть сведений: <b>{freshest === null ? 'сведений нет' : `${freshest} мин назад`}</b></li>
          </ul>
        </section>
        <section className="ind-sit-card">
          <h3>Условия</h3>
          {conditions.length === 0 ? <p className="ind-sit-card__muted">Сведений о погоде и местности пока нет</p> : (
            <ul>
              {conditions.map(view => <li key={view.id}>{view.title}: <b><Quantity value={view.value} unit={view.unit} /></b></li>)}
            </ul>
          )}
        </section>
        <section className="ind-sit-card ind-sit-card--wide">
          <h3>Требует решения</h3>
          {urgent.length === 0 ? <p className="ind-sit-card__muted">Открытых вопросов со сроком нет</p> : (
            <ul>
              {urgent.map(item => (
                <li key={item.id}>{item.title} — <b>{formatLeft(Date.parse(item.deadlineAt!) - now)}</b></li>
              ))}
            </ul>
          )}
          <p className="ind-sit-card__muted">Решения принимаются на экране 3.</p>
        </section>
        <section className="ind-sit-card ind-sit-card--wide">
          <h3>Важные донесения</h3>
          {reports.length === 0 ? <p className="ind-sit-card__muted">Важных донесений нет</p> : (
            <ul>
              {reports.map(item => (
                <li key={item.id} data-severity={item.severity}>
                  <span className="ind-sit-card__time">{formatStamp(item.at)}</span>{' '}
                  {item.facts.slice(0, 2).map(fact => `${fact.label}: ${fact.value ?? 'неизвестно'}${fact.unit ? ` ${fact.unit}` : ''}`).join('; ') || item.kind}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

export function TasksPage(props: Readonly<{ projection: SideProjection }>): JSX.Element {
  const rows = useMemo(() => directionRows(props.projection), [props.projection]);
  const unassigned = props.projection.objectives.filter(
    item => item.sideId === props.projection.sideId && !rows.some(row => row.id === item.directionId),
  );
  return (
    <div className="ind-sit" data-testid="indicator-tasks">
      <Banner projection={props.projection} />
      {rows.length === 0 && unassigned.length === 0 && (
        <p className="ind-sit-card__muted">Боевые задачи в сценарии не заданы.</p>
      )}
      <div className="ind-tasks">
        {rows.map(row => (
          <section key={row.id} className="ind-task-card" data-main={row.main ? 'true' : undefined}>
            <header>
              <h3>{row.name}</h3>
              {row.main && <span className="ind-task-card__badge">главный удар</span>}
            </header>
            <ol className="ind-task-card__objectives">
              {row.objectives.map(item => (
                <li key={item.id} data-state={item.state}>
                  <span className="ind-task-card__title">{item.title}</span>
                  <span className="ind-task-card__deadline">
                    к {formatStamp(item.deadlineAt)} · {item.state === 'ACTIVE' ? formatLeft(item.leftMs) : OBJECTIVE_STATE[item.state]}
                  </span>
                </li>
              ))}
              {row.objectives.length === 0 && <li className="ind-sit-card__muted">Задач по направлению нет</li>}
            </ol>
            <p className="ind-task-card__forces">
              Силы: <b>{row.forces.units}</b> ед.{row.forces.strengthPct !== null ? `, укомплектованность ${row.forces.strengthPct} %` : ''}
              {row.forces.noComms > 0 ? `, без связи ${row.forces.noComms}` : ''}
            </p>
            {row.forces.topNames.length > 0 && <p className="ind-sit-card__muted">{row.forces.topNames.join(' · ')}</p>}
            <p className="ind-task-card__activity">
              {row.activity.length === 0
                ? 'Принятых решений по направлению нет'
                : `Выполняется: ${row.activity.map(item => `${item.title.toLowerCase()} ×${item.count}`).join(', ')}`}
            </p>
          </section>
        ))}
      </div>
    </div>
  );
}
