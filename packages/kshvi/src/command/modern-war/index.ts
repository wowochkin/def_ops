export {
  INCIDENT_KIND_LABELS,
  MODERN_OVERLAY_SYMBOLS,
  NODE_KIND_LABELS,
  NODE_STATUS_LABELS,
  TERRAIN_ZONE_LABELS,
  ZONE_CERTAINTY_LABELS,
  type OverlayElement,
} from './overlay-symbols';
export { MODERN_WAR, MODERN_WAR_NORM_ROWS } from './coefficients';
export { droneWeatherGrounded, isNightAt, solarElevationDeg, type DroneWeatherSample } from './environment';
export { detectionProbability, exposuresOf, type DetectionExposure } from './detection';
export { concentrationsOf, satelliteSchedule, SATELLITE_SYSTEM } from './satellite';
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
export { closedRouteIdsFromZones, closedRoutesFor, MINES_SYSTEM, rebuildClosedRouteIds, zoneClosesRoutes } from './mines';
export { SABOTAGE_SYSTEM } from './sabotage';
export { circlePolygon, moveToward, polygonAreaKm2, polygonCentroid, polylineCrossesPolygon } from './geo';
export { applyMajorEvent, MAJOR_EVENTS_SYSTEM } from './major-events';
export { applyScriptedIncident, SCRIPTED_INCIDENT_KINDS, stepScriptedIncidents } from './scripted';
export { ensureModernWar, seedModernWar } from './seed';
export {
  densityPer100Km2,
  modernSpeedFactor,
  skyDensityAt,
  SKY_SYSTEM,
  skyTempoFactor,
} from './sky';
export { committedDrones, loseDrones } from './drones';
export { EW_SYSTEM, ewCommsFloor, ghostPosition, unitInEnemyEwGnss } from './ew';
export {
  adCoverageAt,
  engageThreat,
  interceptProbability,
  executeAirSortieOrder,
  expireLaunchSignatures,
  regenerateStrikePools,
  type AirThreatKind,
} from './air';
export { MODERN_ACTION_MAP, markOrderFired, pendingModernOrders, type ModernActionKind, type ModernOrder } from './orders';
export { MODERN_WAR_SYSTEMS } from './systems';
export { counterFireDue, executeArtilleryFireOrder, processCounterBatteryFires } from './fires';
export { isStandoff, knownNodeIds, maxRetaliationKm, executeMissileStrikeOrder, processAmbientMissileStrikes } from './strikes';
export type {
  ModernWarState,
  ModernWarSeedInput,
  SkyArea,
  SkyState,
  TerrainOverlay,
  TerrainZone,
} from './types';