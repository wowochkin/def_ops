import type { JSX, RefObject } from 'react';
import type { RoomArea } from '../room-types';
import { canFinishPick, pickHint, type PickState } from './pick-session';

export function PickOverlay(props: Readonly<{
  state: PickState | null;
  area: RoomArea | null;
  ghostRef: RefObject<HTMLDivElement | null>;
  onFinish?(): void;
  onUndo?(): void;
  onCancel?(): void;
}>): JSX.Element | null {
  if (!props.state) return null;
  const multi = props.state.kind !== 'POINT';
  return (
  <>
    <div
      className="kshvi-opmap-pick-banner"
      data-testid="operation-map-pick-banner"
    >
      <span role="status">{pickHint(props.state, props.area)}</span>
      <span className="kshvi-opmap-pick-actions">
        {multi && (
          <button type="button" className="kshvi-opmap-pick-done" disabled={!canFinishPick(props.state)} onClick={props.onFinish} title="Enter">
            Готово
          </button>
        )}
        {multi && (
          <button type="button" disabled={props.state.points.length === 0} onClick={props.onUndo} title="Backspace">
            Убрать точку
          </button>
        )}
        <button type="button" onClick={props.onCancel} title="Esc">Отмена</button>
      </span>
    </div>
    <div
      ref={props.ghostRef}
      className="kshvi-opmap-ghost"
      data-testid="operation-map-ghost"
      aria-hidden="true"
    />
  </>
  );
}
