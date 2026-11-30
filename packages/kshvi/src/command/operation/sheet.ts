import { projectInitialMap, type InitialSituationMap, type MapLayerId, type MapMarker } from '../../scenario/initial-map';
import type { OperationState } from './types';

const COMMAND_HIDDEN_LAYERS = new Set<MapLayerId>(['ACTUAL', 'STAFF_COMMENTS']);

function keepOnCommandSheet(marker: MapMarker, sideId: string): boolean {
  if (COMMAND_HIDDEN_LAYERS.has(marker.layerId)) return false;
  if (marker.sideId === sideId) return true;
  if (marker.layerId === 'OBSERVATIONS') return true;
  return marker.visibility.sideIds?.includes(sideId) === true;
}

export function commandSheet(map: InitialSituationMap, sideId: string): InitialSituationMap {
  const projected = projectInitialMap(map, {
    mode: 'INSTANCE',
    sideId,
    instanceId: `command:${sideId}`,
    role: 'COMMANDER',
  });
  return {
    ...projected,
    markers: projected.markers.filter(marker => keepOnCommandSheet(marker, sideId)),
    history: [],
  };
}

export function sheetForSide(state: OperationState, sideId: string): InitialSituationMap | null {
  const map = state.initialMap;
  if (!map) return null;
  return commandSheet(map, sideId);
}