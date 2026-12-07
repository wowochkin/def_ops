import type { JSX } from 'react';
import { PROJECTION_LINK_LABELS, type ProjectionLink, type ScreenNumber } from './room-types';
import type { WindowSyncStatus } from './command-windows';

const STATUS_LABELS: Record<WindowSyncStatus, string> = {
  OK: 'На связи',
  LAG: 'Отстаёт',
  LOST: 'Потеряно',
  ABSENT: 'Не подключено',
};

const STATUS_CLASS: Record<WindowSyncStatus, string> = {
  OK: 'room-status--ok',
  LAG: 'room-status--lag',
  LOST: 'room-status--lost',
  ABSENT: 'room-status--absent',
};

function screenLabel(screen: ScreenNumber): string {
  return `Экран ${screen}`;
}

export function RoomStatusBar(
  props: Readonly<{
    statuses: Record<ScreenNumber, WindowSyncStatus>;
    link: ProjectionLink;
    pendingSaves: number;
    inSync: boolean;
    /** Экраны, которые должны быть отдельными окнами; остальные показываются в главном окне и не ждут ответа. */
    expected?: readonly (2 | 3)[];
    onOpenAgain(screen: 2 | 3): void;
  }>,
): JSX.Element {
  const screens: ScreenNumber[] = [1, 2, 3];
  const expected = props.expected ?? [2, 3];
  const running = expected.some((screen) => props.statuses[screen] === 'OK' || props.statuses[screen] === 'LAG');
  return (
    <footer className="command-room-status" aria-label="Состояние окон">
      <p className="command-room-status__link">
        Связь с операцией: {PROJECTION_LINK_LABELS[props.link]}
      </p>
      <ul className="command-room-status__screens">
        {screens.map((screen) => {
          const status = props.statuses[screen];
          if (screen !== 1 && running && !expected.includes(screen)) {
            return (
              <li key={screen} className={`command-room-status__row ${STATUS_CLASS.OK}`}>
                <span>{screenLabel(screen)}: в этом окне</span>
              </li>
            );
          }
          return (
            <li key={screen} className={`command-room-status__row ${STATUS_CLASS[status]}`}>
              <span>
                {screenLabel(screen)}: {STATUS_LABELS[status]}
              </span>
              {screen !== 1 && (status === 'LOST' || status === 'ABSENT') && (
                <button type="button" onClick={() => props.onOpenAgain(screen)}>
                  Открыть экран {screen} снова
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {props.inSync && (
        <p className="command-room-status__in-sync">Все три экрана показывают одну операцию</p>
      )}
      {props.pendingSaves > 0 && (
        <p className="command-room-status__pending">
          Сохраняется изменений: {props.pendingSaves}
        </p>
      )}
    </footer>
  );
}