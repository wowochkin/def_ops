import { describe, expect, it } from 'vitest';
import { buildSideBeliefState } from '../src/command';
import type { ModernWarState } from '../src/command';
import { mwOperation, mwUnit } from './helpers/modern-war-fixture';

describe('состояние по сведениям стороны', () => {
  it('оставляет свои пулы и уже видимое, без чужих пулов, вылетов, диверсий, будущих эпизодов и isFalse', () => {
    const base = mwOperation([
      mwUnit({ id: 'b1', sideId: 'blue' }),
      mwUnit({ id: 'r1', sideId: 'red' }),
    ]);
    const war = base.modernWar!;
    const now = base.clock.now;
    const past = new Date(Date.parse(now) - 3_600_000).toISOString();
    const future = new Date(Date.parse(now) + 3_600_000).toISOString();
    const modernWar: ModernWarState = {
      ...war,
      sides: {
        blue: {
          ...war.sides.blue!,
          pools: {
            ...war.sides.blue!.pools,
            RECON_DRONE: { ...war.sides.blue!.pools.RECON_DRONE, ready: 7 },
          },
        },
        red: {
          ...war.sides.red!,
          pools: {
            ...war.sides.red!.pools,
            RECON_DRONE: { ...war.sides.red!.pools.RECON_DRONE, ready: 99 },
          },
        },
      },
      sorties: [
        { id: 'own-sortie', sideId: 'blue', point: [30, 50], radiusKm: 5, endAt: future, committed: 2 },
        { id: 'enemy-sortie', sideId: 'red', point: [31, 50], radiusKm: 8, endAt: future, committed: 4 },
      ],
      sabotage: [
        {
          id: 'own-sab',
          sideId: 'blue',
          status: 'INFILTRATING',
          position: [30, 50],
          target: { nodeId: null, unitId: null, point: [30, 50] },
          sourceUnitId: null,
          startedAt: past,
        },
        {
          id: 'enemy-sab',
          sideId: 'red',
          status: 'INFILTRATING',
          position: [31, 50],
          target: { nodeId: null, unitId: null, point: [31, 50] },
          sourceUnitId: null,
          startedAt: past,
        },
      ],
      scripted: [
        {
          id: 'past-ep',
          incidentKind: 'MINING',
          at: past,
          point: [30, 50],
          hitSideIds: ['blue'],
          severity: 1,
          blocksRoute: false,
          firedAt: past,
        },
        {
          id: 'future-ep',
          incidentKind: 'DRONE_SWARM',
          at: future,
          point: [30, 50],
          hitSideIds: ['blue'],
          severity: 2,
          blocksRoute: false,
          firedAt: null,
        },
      ],
      majorEvents: [
        { id: 'past-major', decided: true, fireAt: past, firedAt: past },
        { id: 'future-major', decided: true, fireAt: future, firedAt: null },
      ],
    };
    const state = {
      ...base,
      modernWar,
      knowledge: {
        blue: [
          {
            id: 'c-false',
            observerSideId: 'blue',
            unitId: 'ghost',
            position: [30, 50] as const,
            observedAt: now,
            confidence: 0.4,
            source: 'REPORT' as const,
            isFalse: true,
          },
          {
            id: 'c-true',
            observerSideId: 'blue',
            unitId: 'r1',
            position: [30, 50] as const,
            observedAt: now,
            confidence: 0.8,
            source: 'RECON' as const,
            isFalse: false,
          },
        ],
      },
      reports: {
        blue: [
          {
            id: 'rep',
            sideId: 'blue',
            area: 'INTELLIGENCE' as const,
            at: now,
            receivedAt: now,
            severity: 'ROUTINE' as const,
            kind: 'note',
            facts: [],
            unitIds: [],
            contradictsReportId: null,
            isFalse: true,
          },
        ],
      },
    };
    const belief = buildSideBeliefState(state, 'blue', 0);
    expect(belief.modernWar?.sides.blue?.pools.RECON_DRONE.ready).toBe(7);
    expect(belief.modernWar?.sides.red).toBeUndefined();
    expect(belief.modernWar?.sorties.map(item => item.id)).toEqual(['own-sortie']);
    expect(belief.modernWar?.sabotage.map(item => item.id)).toEqual(['own-sab']);
    expect(belief.modernWar?.scripted.map(item => item.id)).toEqual(['past-ep']);
    expect(belief.modernWar?.majorEvents.map(item => item.id)).toEqual(['past-major']);
    expect(belief.knowledge.blue?.some(contact => contact.id === 'c-false' || contact.isFalse)).toBe(false);
    expect(belief.knowledge.blue?.some(contact => contact.id === 'c-true')).toBe(true);
    expect(belief.reports.blue?.every(report => !Object.hasOwn(report, 'isFalse'))).toBe(true);
    // Заместители противника — по всем контактам стороны: ложный сторона от настоящего не отличает.
    expect(belief.units.ghost).toMatchObject({ sideId: 'red', echelon: 'BRIGADE', service: 'GROUND' });
    expect(belief.units.r1).toMatchObject({ sideId: 'red', echelon: 'BRIGADE' });
  });

  it('ложный контакт РЭБ-двоения своей части не подменяет её заместителем противника', () => {
    const base = mwOperation([
      mwUnit({ id: 'b1', sideId: 'blue' }),
      mwUnit({ id: 'r1', sideId: 'red' }),
    ]);
    const state = {
      ...base,
      knowledge: {
        blue: [
          {
            id: 'c-ghost-own',
            observerSideId: 'blue',
            unitId: 'b1',
            position: [30, 50] as const,
            observedAt: base.clock.now,
            confidence: 0.5,
            source: 'REPORT' as const,
            isFalse: true,
          },
        ],
      },
    };
    const belief = buildSideBeliefState(state, 'blue', 0);
    expect(belief.units.b1).toMatchObject({ sideId: 'blue' });
    expect(belief.units.b1?.echelon).toBe(state.units.b1!.echelon);
  });
});
