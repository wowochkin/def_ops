export { MODERN_WAR, MODERN_WAR_NORM_ROWS } from './coefficients';
export { projectContacts, projectSky, projectTerrain } from './projection';
export {
  closeDeadSections,
  damageUnit,
  destroyedNodeIds,
  destroyNode,
  destroyUnit,
  emitPhenomenon,
  isNodeDestroyed,
  isUnitLost,
  type Phenomenon,
  type PhenomenonKind,
} from './phenomenon';
export { commsEffect, infrastructureEffect, routeClosedEffect, terrainEffect } from './effects';
export { circlePolygon, moveToward, polygonAreaKm2, polygonCentroid, polylineCrossesPolygon } from './geo';
export { ensureModernWar, seedModernWar } from './seed';
export { MODERN_WAR_SYSTEMS } from './systems';
export type {
  ModernWarState,
  ModernWarSeedInput,
  SkyArea,
  SkyState,
  TerrainOverlay,
  TerrainZone,
} from './types';