import { describe, expect, it } from 'vitest';
import {
  buildShowcaseDraft,
  commandScenarioReadiness,
  createOperation,
  distanceKm,
  projectSide,
  SHOWCASE_FORCE_TABLE,
  showcaseCommandScenario,
  type CommandUnit,
} from '../src/command';
import { preparationDraftCompleteness, validatePreparationDraft, type ScenarioForce } from '../src/scenario/preparation-draft';
import { forcePosition } from '../src/command/showcase/showcase-draft';
import {
  showcaseEnvironment,
  showcaseTerrainFixture,
  SHOWCASE_AT,
} from './helpers/showcase-terrain-fixture';

function forceCentroid(forces: readonly ScenarioForce[], sideId: string) {
  const points = forces.flatMap(f => {
    if (f.identity.sideId !== sideId) return [];
    const geometry = f.position.geometry;
    if (geometry.status !== 'KNOWN') return [];
    const value = geometry.value as unknown as { coordinates: [number, number] };
    return [value.coordinates];
  });
  const lon = points.reduce((sum, p) => sum + p[0], 0) / points.length;
  const lat = points.reduce((sum, p) => sum + p[1], 0) / points.length;
  return [lon, lat] as const;
}

function sideServices(
  forces: ReadonlyArray<{ identity: { sideId: string; service: string } }>,
  sideId: string,
): Set<CommandUnit['service']> {
  return new Set(
    forces
      .filter(f => f.identity.sideId === sideId)
      .map(f => f.identity.service as CommandUnit['service']),
  );
}

describe('эталонный черновик показа', () => {
  const terrain = showcaseTerrainFixture;
  const at = SHOWCASE_AT;

  it('черновик валиден и готов к проведению', () => {
    const draft = buildShowcaseDraft({ startAt: at, terrain, variant: 'SHOW', environment: showcaseEnvironment });
    expect(() => validatePreparationDraft(draft)).not.toThrow();
    expect(commandScenarioReadiness(draft)).toEqual({ ready: true, issues: [] });
    expect(preparationDraftCompleteness(draft)).toEqual({ ready: true, passed: 7, total: 7 });
    expect(draft.command!.modes).toEqual(['TEAM_VS_COMPUTER', 'TEAM_VS_TEAM']);
  });

  it('силы: не меньше 20 на сторону, не меньше 10 видов войск, все внутри рамки', () => {
    const draft = buildShowcaseDraft({ startAt: at, terrain, variant: 'SHOW', environment: showcaseEnvironment });
    const bounds = terrain.choice.vector.bounds;
    for (const sideId of ['red', 'blue'] as const) {
      const sideForces = draft.forces.filter(f => f.identity.sideId === sideId);
      expect(sideForces.length).toBeGreaterThanOrEqual(20);
      expect(sideServices(draft.forces, sideId).size).toBeGreaterThanOrEqual(10);
    }
    expect(draft.forces.length).toBe(SHOWCASE_FORCE_TABLE.length);
    for (const row of SHOWCASE_FORCE_TABLE) {
      const pos = forcePosition(terrain.layout, row);
      expect(pos[0]).toBeGreaterThanOrEqual(bounds[0]);
      expect(pos[1]).toBeGreaterThanOrEqual(bounds[1]);
      expect(pos[0]).toBeLessThanOrEqual(bounds[2]);
      expect(pos[1]).toBeLessThanOrEqual(bounds[3]);
    }
  });

  it('операция создаётся и стороны не видят силы друг друга', () => {
    const draft = buildShowcaseDraft({ startAt: at, terrain, variant: 'SHOW', environment: showcaseEnvironment });
    const state = createOperation({ sessionId: 's', mode: 'TEAM_VS_TEAM', draft, seed: 'show' });
    const own = new Set(projectSide(state, 'blue').ownUnits.map(unit => unit.id));
    expect(projectSide(state, 'red').ownUnits.some(unit => own.has(unit.id))).toBe(false);
  });

  it('варианты: SHOW tempo 24; E2E tempo 240 и прорыв плотины с вероятностью 1; SOAK tempo 240 при скорости 10, девять суток, без условий окончания', () => {
    const show = showcaseCommandScenario(at, terrain.layout, 'SHOW');
    expect(show.time.tempo).toBe(24);
    const e2e = showcaseCommandScenario(at, terrain.layout, 'E2E');
    expect(e2e.time.tempo).toBe(240);
    const dam = e2e.majorEvents.find(event => event.kind === 'DAM_BREACH');
    expect(dam?.probability).toBe(1);
    const thirdEnd = new Date(Date.parse(at) + 24 * 3600000).toISOString();
    expect(Date.parse(dam!.from)).toBeGreaterThanOrEqual(Date.parse(e2e.time.startAt));
    expect(Date.parse(dam!.to)).toBeLessThanOrEqual(Date.parse(thirdEnd));
    const soak = showcaseCommandScenario(at, terrain.layout, 'SOAK', 10);
    expect(soak.time.tempo).toBe(240);
    expect(soak.time.endAt).toBe('2030-01-10T06:00:00.000Z');
    expect(soak.completion).toEqual({ onObjectiveOutcome: false, combatIneffectivePercent: null });
  });

  it('синие и красные силы по разные берега реки', () => {
    const draft = buildShowcaseDraft({ startAt: at, terrain, variant: 'SHOW', environment: showcaseEnvironment });
    const red = forceCentroid(draft.forces, 'red');
    const blue = forceCentroid(draft.forces, 'blue');
    expect(distanceKm(red, blue)).toBeGreaterThanOrEqual(20);
  });
});