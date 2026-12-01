import { attemptsPerOperationalHour, type AutonomyProfile } from '../../../../../../packages/kshvi-events/src/profile/autonomy-profile';
import type { EventCategory } from '../../../../../../packages/kshvi-events/src/model/event-template';
import {
  COMMAND_EVENT_KINDS, COMMAND_FLOW, INCIDENT_KIND_LABELS, STAFF_AREA_LABELS, commandModeProfile,
} from '@def-ops/kshvi/command';

const sliderTitles: Partial<Record<EventCategory, string>> = {
  control: 'управления и связи', reconnaissance: 'разведки', maneuver: 'манёвра', combat: 'боевых эпизодов',
  engineering: 'инженерных событий', logistics: 'МТО', maintenance: 'ремонта', interaction: 'взаимодействия',
};

/** Сколько раз за оперативные сутки событие может произойти у одной стороны при полном наращивании. */
export function expectedPerDay(profile: AutonomyProfile, kindId: string): number {
  const kind = COMMAND_EVENT_KINDS.find(item => item.kindId === kindId);
  if (!kind) return 0;
  const conduct = commandModeProfile(profile, { intensity: 1, sideFactors: {} });
  const attempts = attemptsPerOperationalHour(conduct, { category: kind.category, stageId: 'command', sideId: 'side', areaId: kind.area });
  const sameArea = COMMAND_EVENT_KINDS.filter(item => item.area === kind.area).length;
  const perDay = (attempts / sameArea) * 24;
  if (!kind.incidentKind) return perDay;
  return Math.min(perDay, 24 / COMMAND_FLOW.impacts.cooldownHours[kind.incidentKind]);
}

const format = (value: number) => (value >= 10 ? String(Math.round(value)) : String(Number(value.toFixed(1)))).replace('.', ',');

export function AutonomousEventsList({ profile }: { profile: AutonomyProfile }) {
  const impacts = COMMAND_EVENT_KINDS.filter(item => item.incidentKind !== null);
  const staff = COMMAND_EVENT_KINDS.filter(item => item.incidentKind === null);
  const row = (item: (typeof COMMAND_EVENT_KINDS)[number]) => {
    const perDay = expectedPerDay(profile, item.kindId);
    return <tr key={item.kindId}>
      <td>{item.title}</td>
      <td>{STAFF_AREA_LABELS[item.area]}</td>
      {item.incidentKind
        ? <td>{INCIDENT_KIND_LABELS[item.incidentKind]} · не чаще раза в {COMMAND_FLOW.impacts.cooldownHours[item.incidentKind]} ч</td>
        : <td>Донесение и изменение состояния подразделения</td>}
      <td>Интенсивность {sliderTitles[item.category] ?? item.category}</td>
      <td>{perDay > 0 ? `до ${format(perDay)}` : 'отключено'}</td>
    </tr>;
  };
  const table = (rows: typeof COMMAND_EVENT_KINDS) => <table className="autonomous-events-table">
    <thead><tr><th>Событие</th><th>Направление штаба</th><th>Как проявляется</th><th>Ползунок выше</th><th>В сутки на сторону</th></tr></thead>
    <tbody>{rows.map(row)}</tbody>
  </table>;
  return <section aria-label="Автономные события проведения">
    <h2>Что происходит само во время проведения</h2>
    <p>Эти события посредник вводит сам, без руководителя: частоту задают ползунки выше и кривая наращивания на шаге «Проведение».
      Цель каждый раз выбирается из обстановки на карте. Оценка в последнем столбце — верхняя, для полного наращивания.</p>
    <h3>Воздействия на местности ({impacts.length})</h3>
    <p>Происходят так же, как тактические вводные руководителя: с зоной на карте, закрытым маршрутом, разрушенным узлом или потерями
      у подразделений рядом. Если подходящей цели на карте нет или не истёк перерыв, событие проходит как штабное.</p>
    {table(impacts)}
    <h3>Штабные осложнения ({staff.length})</h3>
    <p>Приходят донесением и меняют состояние одного подразделения: потери, расход запасов, связь, достоверность сведений.</p>
    {table(staff)}
  </section>;
}
