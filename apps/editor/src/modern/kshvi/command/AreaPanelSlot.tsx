import type { JSX } from 'react';
import { STAFF_AREA_LABELS, type SideProjection, type StaffAreaId } from '@def-ops/kshvi/command';
import { draftOfArea, readRoomSelection } from './room-selection';
import { useCommandRoom } from './room-context';

export function AreaPanelSlot(props: Readonly<{ area: StaffAreaId; projection: SideProjection; focused: boolean }>): JSX.Element {
  const { access, ref } = useCommandRoom();
  const selection = readRoomSelection(ref.sessionId, ref.sideId);
  const draft = draftOfArea(props.projection, props.area, selection.draftByArea[props.area]);
  const panelAccess = access(props.area);

  return (
    <section className="command-area-slot" data-focused={props.focused ? 'true' : 'false'}>
      <h3>{STAFF_AREA_LABELS[props.area]}</h3>
      {draft && <p>Недособранное решение: {draft.actionTypeId}</p>}
      {panelAccess === 'VIEW' && <p>Только просмотр</p>}
    </section>
  );
}