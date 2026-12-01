import { isMajorEvent, type OperationEvent, type SideProjection } from '@def-ops/kshvi/command';
import type { ScreenNumber } from './room-types';

export type CommandWindowStatus = 'RUNNING' | 'COMPLETED';

export function commandWindowStatus(
  projection: SideProjection | null | undefined,
  completed?: boolean,
): CommandWindowStatus {
  if (completed || projection?.status === 'COMPLETED') return 'COMPLETED';
  return 'RUNNING';
}

export function latestMajorEventKind(projection: SideProjection | null | undefined): string {
  if (!projection?.events.length) return '';
  const nowMs = Date.parse(projection.clock.now);
  let latest: OperationEvent | null = null;
  for (const event of projection.events) {
    if (!isMajorEvent(event)) continue;
    if (Date.parse(event.at) > nowMs) continue;
    if (
      !latest
      || event.tick > latest.tick
      || (event.tick === latest.tick && Date.parse(event.at) >= Date.parse(latest.at))
    ) {
      latest = event;
    }
  }
  return latest?.kind ?? '';
}

function mapBoundsAttr(projection: SideProjection | null | undefined, screen: ScreenNumber): string {
  if (screen !== 2) return '';
  const bounds = projection?.environment?.bounds;
  if (!bounds || bounds.length < 4) return '';
  return JSON.stringify(bounds);
}

export function commandWindowHookAttrs(
  screen: ScreenNumber,
  projection: SideProjection | null | undefined,
  options?: Readonly<{ completed?: boolean }>,
): Record<string, string> {
  const status = commandWindowStatus(projection, options?.completed);
  const attrs: Record<string, string> = {
    'data-command-screen': String(screen),
    'data-command-tick': projection ? String(projection.clock.tick) : '',
    'data-command-checkpoint': projection ? String(projection.clock.checkpointIndex) : '',
    'data-command-status': status,
    'data-command-event': projection ? latestMajorEventKind(projection) : '',
  };
  const mapBounds = mapBoundsAttr(projection, screen);
  if (mapBounds) attrs['data-command-map-bounds'] = mapBounds;
  return attrs;
}