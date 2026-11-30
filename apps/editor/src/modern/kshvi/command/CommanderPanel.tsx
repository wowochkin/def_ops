import { STAFF_AREAS, STAFF_AREA_LABELS, type SideProjection, type StaffAreaId } from '@def-ops/kshvi/command';
import { useEffect, useState, type JSX } from 'react';
import type { ParticipantRoster } from '../kshvi-api';
import type { CommandBusMsg } from './command-bus';
import { assignArea } from './room-access';
import { useCommandRoom } from './room-context';
import type { RoomSignals } from './room-signals';
export function CommanderPanel(props: Readonly<{ projection: SideProjection; signals: RoomSignals; send(msg: CommandBusMsg): void }>): JSX.Element {
  void props.projection;
  void props.signals;
  const { actor, assignment, client, ref } = useCommandRoom();
  const { send } = props;
  const [roster, setRoster] = useState<ParticipantRoster | null>(null);

  useEffect(() => {
    let cancelled = false;
    void client.getParticipantRoster(ref.exerciseId).then((value) => {
      if (!cancelled) setRoster(value);
    });
    return () => {
      cancelled = true;
    };
  }, [client, ref.exerciseId]);

  const assignOne = (area: StaffAreaId, userId: string) => {
    const next = assignArea(assignment, area, userId ? [userId] : []);
    send({ type: 'assignment', assignment: next });
  };

  return (
    <section className="command-commander-panel">
      <h2>Панель командующего</h2>
      {actor?.role === 'COMMANDER' ? (
        <ul>
          {STAFF_AREAS.map((area) => (
            <li key={area}>
              <label>
                {STAFF_AREA_LABELS[area]}
                <select
                  value={assignment[area]?.[0] ?? ''}
                  onChange={(e) => assignOne(area, e.target.value)}
                >
                  <option value="">Не назначен</option>
                  {(roster?.candidates ?? []).map((c) => (
                    <option key={c.userId} value={c.userId}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p>Распределяет только командующий</p>
      )}
    </section>
  );
}