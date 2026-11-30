import type { InitialSituationMap, MapGeometry, MapMarker, MapSymbolUse } from '../../../../../../../packages/kshvi/src/scenario/initial-map';
import { defaultScenarioSides } from '../../../../../../../packages/kshvi/src/scenario/sides';

export type SheetIndex = Readonly<{
  symbolFor(unitId: string): MapSymbolUse | null;
  isBlue(sideId: string): boolean;
  markerGeometry(markerId: string): MapGeometry | null;
}>;

function markerById(markers: readonly MapMarker[]): ReadonlyMap<string, MapMarker> {
  return new Map(markers.map(marker => [marker.id, marker]));
}

function forceSymbolByUnitId(markers: readonly MapMarker[]): ReadonlyMap<string, MapSymbolUse> {
  const out = new Map<string, MapSymbolUse>();
  for (const marker of markers) {
    if (marker.kind !== 'FORCE') continue;
    const forceId = marker.links.forceId;
    if (!forceId) continue;
    out.set(forceId, marker.symbol);
  }
  return out;
}

export function buildSheetIndex(sheet: InitialSituationMap | null): SheetIndex {
  const markers = sheet?.markers ?? [];
  const byId = markerById(markers);
  const symbolByUnit = forceSymbolByUnitId(markers);
  const sides = sheet?.sides ?? defaultScenarioSides();
  const blueSideIds = new Set(sides.filter(side => side.color === 'blue').map(side => side.id));

  return {
    symbolFor(unitId: string): MapSymbolUse | null {
      return symbolByUnit.get(unitId) ?? null;
    },
    isBlue(sideId: string): boolean {
      return blueSideIds.has(sideId);
    },
    markerGeometry(markerId: string): MapGeometry | null {
      return byId.get(markerId)?.geometry ?? null;
    },
  };
}

export function stripLiveForceMarkers(sheet: InitialSituationMap): InitialSituationMap {
  const markers = sheet.markers.filter(
    marker => !(marker.kind === 'FORCE' && marker.links.forceId),
  );
  return { ...sheet, markers };
}