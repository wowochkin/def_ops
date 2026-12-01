import type { JSX } from 'react';
import { actionTypeById } from '../../../../../../../packages/kshvi/src/command/decisions/action-types';
import {
  REVEALED_STATUS_LABELS,
  type CommandDebrief,
  type SideDebrief,
} from '../../../../../../../packages/kshvi/src/command/debrief/types';

export function FacilitatorTruth(props: Readonly<{
  debrief: CommandDebrief;
  side: SideDebrief;
}>): JSX.Element {
  const { debrief, side } = props;
  return (
    <>
      <section>
        <h3>Раскрытое скрытое</h3>
        <ul>
          {side.revealed.opposingDecisions.map(item => (
            <li key={item.decisionId}>
              {item.sideId}: {actionTypeById(item.actionTypeId)?.title ?? item.actionTypeId}
            </li>
          ))}
          {side.revealed.agentIntents.map((item, index) => (
            <li key={`intent-${item.seq}-${index}`}>{item.summary}</li>
          ))}
          {side.revealed.falseContacts.map(item => (
            <li key={item.contactId}>Ложный контакт {item.unitId}</li>
          ))}
          {side.revealed.falseReports.map(item => (
            <li key={item.reportId}>Ложное донесение {item.reportId}</li>
          ))}
          {side.revealed.unseenEvents.map(item => (
            <li key={item.eventId}>
              {item.title ? `${item.title}: ` : null}
              {REVEALED_STATUS_LABELS[item.status]}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3>Цепочка влияния на МПС</h3>
        <ul>
          {side.morale.links.map(link => (
            <li key={`${link.seq}-${link.unitId}`}>
              {link.unitName}: {link.from} → {link.to}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3>Цена доведения</h3>
        <p>
          Задержано {side.delivery.delayedCount}, не доведено {side.delivery.notDeliveredCount}, позже срока {side.delivery.lateCount}
        </p>
      </section>
      {side.decisions.filter(decision => decision.failure).map(decision => (
        <p key={decision.decisionId}>{decision.failure}</p>
      ))}
      {debrief.assumptionIds.map(id => (
        <p key={id}>{id}</p>
      ))}
    </>
  );
}
