import type { StaffAreaId } from '@def-ops/kshvi/command';
import type { JSX, RefObject } from 'react';
import { pickHint, type PickState } from './pick-session';

export function PickOverlay(props: Readonly<{
  state: PickState | null;
  area: StaffAreaId | null;
  ghostRef: RefObject<HTMLDivElement | null>;
}>): JSX.Element | null {
  if (!props.state) return null;
  return (
  <>
    <div
      className="kshvi-opmap-pick-banner"
      data-testid="operation-map-pick-banner"
      role="status"
    >
      {pickHint(props.state, props.area)}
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