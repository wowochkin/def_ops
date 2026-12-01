import path from 'node:path';
import { STAFF_AREA_LABELS, type StaffAreaId } from '@def-ops/kshvi/command';

export const ACCEPTANCE_SPEC_PATH = path.join(
  process.cwd(),
  'docs/superpowers/specs/2026-11-28-kshvi-conduct-command-design.md',
);

/** Идентификатор приёмочного теста раздела 20: `П20.6а: …`. */
export function acceptanceTestTitle(id: string, title: string): string {
  return `П20.${id}: ${title}`;
}

export const SELECTORS = {
  windowRoot: '[data-command-screen]',
  windowScreen(screen: 1 | 2 | 3): string {
    return `[data-command-screen="${screen}"]`;
  },
  screen1: '[data-testid="command-screen-1"]',
  screen2: '[data-testid="command-screen-2"]',
  screen3: '[data-testid="command-screen-3"]',
  indicator(id: string): string {
    return `[data-indicator-id="${id}"]`;
  },
  indicators: '[data-indicator-id]',
  chart(id: string): string {
    return `[data-chart-id="${id}"]`;
  },
  charts: '[data-chart-id]',
  forecastBand: '[data-forecast-band]',
  quantities: '[data-quantity]',
  chartKind(kind: string): string {
    return `[data-chart-kind="${kind}"]`;
  },
  section(id: string): string {
    return `[data-testid="section-${id}"]`;
  },
  sections: '[data-testid^="section-"]',
  areaStrip: '.kshvi-dec-area-strip',
  areaPanel(area: StaffAreaId): string {
    return `${SELECTORS.areaStrip} button:has-text("${STAFF_AREA_LABELS[area]}")`;
  },
  commanderPanel: '[data-testid="commander-panel"]',
  commanderBounds: '[data-testid="commander-bounds-table"]',
  constructor: '[data-testid="decision-constructor"]',
  forecastPanel: '[data-testid="forecast-panel"]',
  feasibility: '.kshvi-dec-feasibility',
  conflictList: '[data-testid="conflict-list"]',
  compareTray: '[data-testid="compare-tray"]',
  proposalQueue: '[data-testid="proposal-queue"]',
  proposeMenu: '[data-testid="propose-menu"]',
  mainWindow: '[data-command-screen="1"]',
  openDraftAttr: 'data-open-draft',
  mapHost: '.kshvi-opmap__map-host',
  mapBoundsAttr: 'data-command-map-bounds',
  proposals: '[data-testid^="proposal-"]',
  proposalIdPrefix: 'proposal-',
  mapReady: '[data-testid="operation-map-ready"]',
  mapLegend: '[data-testid="operation-map-legend"]',
  mapPickBanner: '[data-testid="operation-map-pick-banner"]',
  mapPickGhost: '[data-testid="operation-map-ghost"]',
  mapLayers: '[aria-label="Слои карты"]',
  skyLayerToggle: '[aria-label="Слои карты"] button:has-text("Плотность неба")',
  focusedArea: '[data-focused-area]',
  openScreens: 'button.command-room__open-screens',
  inSync: 'text=Все три экрана показывают одну операцию',
  modeSelectTitle: 'h2#command-mode-select-title',
  enterRoom: 'button.command-mode-select__enter',
  debriefSideColumn: '[data-testid="debrief-side-column"]',
  debriefCheckpoint: '[data-testid="debrief-checkpoint"]',
  debriefPerson: '[data-testid="debrief-person"]',
  debriefMap: '[data-testid="debrief-map"]',
  debriefTruthRow: '[data-testid="debrief-truth-row"]',
  debriefPlanRow: '[data-testid="debrief-plan-row"]',
  mapAttribution: '.maplibregl-ctrl-attrib',
  event(kind: string): string {
    return `[data-command-event="${kind}"]`;
  },
} as const;