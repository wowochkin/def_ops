import { STAFF_AREAS, STAFF_AREA_LABELS, type StaffAreaId } from '@def-ops/kshvi/command';
import type { JSX } from 'react';
import { Quantity } from '../../Quantity';
import './decisions.css';
import { AREA_KEYS, COMMANDER_KEY } from './model/labels';
import type { ScreenActor } from './model/decision-actions';
import { formatCountdown, type AreaSummary } from './model/section-model';

export type AreaStripProps = Readonly<{
  summaries: readonly AreaSummary[];
  commanderWaiting: number;
  active: StaffAreaId | 'COMMANDER';
  ownAreas: readonly StaffAreaId[];
  role: ScreenActor['role'];
  onSelect(target: StaffAreaId | 'COMMANDER'): void;
}>;

function summaryByArea(summaries: readonly AreaSummary[], area: StaffAreaId): AreaSummary {
  return (
    summaries.find(item => item.area === area) ?? {
      area,
      open: 0,
      nextDeadlineMs: null,
      hasDraft: false,
      waitingForCommander: 0,
    }
  );
}

export function AreaStrip(props: AreaStripProps): JSX.Element {
  const byArea = new Map(props.summaries.map(item => [item.area, item]));

  return (
    <div className="kshvi-command-decisions" data-actor-role={props.role}>
      <ul className="kshvi-dec-area-strip" role="list">
        {STAFF_AREAS.map(area => {
          const summary = byArea.get(area) ?? summaryByArea(props.summaries, area);
          const isActive = props.active === area;
          const isOwn = props.ownAreas.includes(area);
          return (
            <li key={area}>
              <button
                type="button"
                className="kshvi-dec-area-card"
                aria-keyshortcuts={AREA_KEYS[area]}
                aria-current={isActive ? 'true' : undefined}
                onClick={() => props.onSelect(area)}
              >
                <div>{STAFF_AREA_LABELS[area]}</div>
                {isOwn && <div className="kshvi-dec-area-own">Ваша область</div>}
                <div className="kshvi-dec-section-meta">
                  <span>
                    Открыто: <Quantity value={summary.open} unit="ед." />
                  </span>
                  <span>Срок: {formatCountdown(summary.nextDeadlineMs)}</span>
                  {summary.hasDraft && <span>черновик</span>}
                  {summary.waitingForCommander > 0 && (
                    <span>
                      Ждут командующего:{' '}
                      <Quantity value={summary.waitingForCommander} unit="ед." />
                    </span>
                  )}
                </div>
              </button>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            className="kshvi-dec-area-card"
            aria-keyshortcuts={COMMANDER_KEY}
            aria-current={props.active === 'COMMANDER' ? 'true' : undefined}
            onClick={() => props.onSelect('COMMANDER')}
          >
            <div>Командующий</div>
            <div className="kshvi-dec-section-meta">
              <span>
                Ждут: <Quantity value={props.commanderWaiting} unit="ед." />
              </span>
            </div>
          </button>
        </li>
      </ul>
    </div>
  );
}