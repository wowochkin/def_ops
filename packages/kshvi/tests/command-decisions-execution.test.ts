import { describe, expect, it } from 'vitest';
import { applyDecisionCommand, isIrreversible } from '../src/command';
import type { AssembledDecision, CommandUnit, OperationState } from '../src/command';
import { ensureModernWar } from '../src/command/modern-war/seed';
import { AT, commander, decisionOperation, dUnit, officer, stepMinutes, withAssignment } from './helpers/command-decisions-fixture';
import { testDecision } from './helpers/command-morale-fixture';

const area = { kind: 'AREA', coordinates: [[30, 50.2], [30.1, 50.2], [30.1, 50.3]] } as const;
const north = 'sec:red:dir:dir-n';
const accepted = (state: ReturnType<typeof decisionOperation>, over: Record<string, unknown> = {}) => {
  const o1 = officer('o1', 'DIRECTIONS');
  let next = withAssignment(state, 'o1', ['DIRECTIONS']);
  const groundOnDir = Object.values(next.units).filter(
    unit => unit.sideId === 'red' && unit.directionId === 'dir-n' && unit.service === 'GROUND',
  );
  if (groundOnDir.length < 4) {
    const units = { ...next.units } as Record<string, CommandUnit>;
    for (let i = groundOnDir.length; i < 4; i += 1) {
      const id = `r-n-fill-${i}`;
      units[id] = dUnit({ id, sideId: 'red', directionId: 'dir-n' });
    }
    next = { ...next, units };
  }
  next = applyDecisionCommand(next, { type: 'assemble', draft: { sectionId: north, actionTypeId: 'defend', unitIds: ['r-n1'], geometry: area, startAt: AT, resourceAmount: null, assembledBy: { userId: 'o1', role: 'STAFF_OFFICER', area: 'DIRECTIONS' }, escalationReasons: [], id: 'dec:red:a', ...over } } as never, o1);
  return applyDecisionCommand(next, { type: 'accept', decisionId: 'dec:red:a' }, o1);
};

describe('доведение и исполнение', () => {
  it('принято → отправлено → доведено с задержкой связи → исполняется → выполнено; факты в журнале', () => {
    let state = accepted(decisionOperation());
    state = stepMinutes(state, 5);
    expect(state.decisions['dec:red:a']).toMatchObject({ status: 'SENT', dispatch: { deliverAt: '2030-01-01T06:05:00.000Z' } });
    state = stepMinutes(state, 5);
    state = stepMinutes(state, 30);
    expect(state.decisions['dec:red:a']!.status).toBe('EXECUTING');
    expect(state.units['r-n1']).toMatchObject({ activeDecisionId: 'dec:red:a' });
    expect(state.units['r-n1']!.route).not.toBeNull();
    expect(state.sections.red!.find(item => item.id === north)!.activeDecisionId).toBe('dec:red:a');
    state = stepMinutes(state, 600);
    expect(state.decisions['dec:red:a']!.status).toBe('DONE');
    expect(state.units['r-n1']!.activeDecisionId).toBeNull();
    expect(state.journal.map(fact => fact.type)).toEqual(expect.arrayContaining(['decision.accepted', 'decision.delivered', 'decision.executed']));
    const delivered = state.journal.find(
      fact => fact.type === 'decision.delivered' && fact.payload.decisionId === 'dec:red:a',
    );
    expect(delivered!.payload.baselineCasualties).toEqual(expect.any(Number));
    const executed = state.journal.filter(
      fact => fact.type === 'decision.executed' && fact.payload.decisionId === 'dec:red:a',
    );
    const lastExecuted = executed[executed.length - 1]!;
    const actual = lastExecuted.payload.actual as Record<string, unknown>;
    expect(actual.successful).toBe(true);
    expect(actual.lossesPersonnel).toEqual(expect.any(Number));
    expect(actual.resourceSpent).toEqual(expect.any(Number));
    expect(actual.durationMinutes).toEqual(expect.any(Number));
  });
  it('DEGRADED связь: задержка 30 минут вместо пяти', () => {
    const state = accepted(decisionOperation([dUnit({ id: 'r-n1', sideId: 'red', comms: 'DEGRADED' })]));
    expect(stepMinutes(state, 5).decisions['dec:red:a']!.dispatch!.deliverAt).toBe('2030-01-01T06:30:00.000Z');
  });
  it('приказ без частей (satellite-tasking): доведён и исполняется без маршрута и без списания', () => {
    const intel = 'sec:red:area:INTELLIGENCE';
    const areaIntel = { kind: 'AREA', coordinates: [[30, 50.2], [30.1, 50.2], [30.1, 50.3]] } as const;
    let state = withAssignment(decisionOperation(), 'o-int', ['INTELLIGENCE']);
    state = applyDecisionCommand(state, {
      type: 'assemble',
      draft: {
        sectionId: intel,
        actionTypeId: 'satellite-tasking',
        unitIds: [],
        geometry: areaIntel,
        startAt: AT,
        resourceAmount: null,
        assembledBy: { userId: 'o-int', role: 'STAFF_OFFICER', area: 'INTELLIGENCE' },
        escalationReasons: [],
        id: 'dec:red:sat',
      },
    } as never, officer('o-int', 'INTELLIGENCE'));
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:sat' }, commander);
    state = stepMinutes(state, 10);
    expect(state.decisions['dec:red:sat']).toMatchObject({ status: 'EXECUTING', dispatch: { deliveredUnitIds: [] } });
    expect(Object.values(state.units).every(unit => unit.route === null)).toBe(true);
  });
  it('две ракетные части: LOST не доведена — запас только у доставленной списывается', () => {
    const base = decisionOperation([
      dUnit({ id: 'm-ok', sideId: 'red', service: 'MISSILE', directionId: null, comms: 'CONNECTED' }),
      dUnit({ id: 'm-lost', sideId: 'red', service: 'MISSILE', directionId: null, comms: 'LOST' }),
    ]);
    const strike = {
      sectionId: 'sec:red:area:FIRES',
      actionTypeId: 'missile-strike-node',
      unitIds: ['m-ok', 'm-lost'],
      resourceAmount: 2,
      geometry: { kind: 'POINT', coordinates: [[30.3, 50.2]] },
      assembledBy: { userId: 'o2', role: 'STAFF_OFFICER', area: 'FIRES' },
    };
    let state = withAssignment(base, 'o2', ['FIRES']);
    state = applyDecisionCommand(state, { type: 'assemble', draft: { ...strike, startAt: AT, escalationReasons: [], id: 'dec:red:split' } } as never, officer('o2', 'FIRES'));
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:split' }, commander);
    state = stepMinutes(state, 10);
    expect(state.units['m-ok']!.stocks.ammoSalvos).toBe(8);
    expect(state.units['m-lost']!.stocks.ammoSalvos).toBe(10);
  });
  it('LOST связь на момент доведения: NOT_DELIVERED, ресурс не списан, секция продолжает действующее решение', () => {
    const lost = dUnit({ id: 'r-n1', sideId: 'red', comms: 'LOST' });
    const base = decisionOperation([lost, dUnit({ id: 'm', sideId: 'red', service: 'MISSILE', directionId: null })]);
    const strike = { sectionId: 'sec:red:area:FIRES', actionTypeId: 'missile-strike-node', unitIds: ['r-n1'], resourceAmount: 2, geometry: { kind: 'POINT', coordinates: [[30.3, 50.2]] }, assembledBy: { userId: 'o2', role: 'STAFF_OFFICER', area: 'FIRES' } };
    let state = withAssignment(base, 'o2', ['FIRES']);
    state = applyDecisionCommand(state, { type: 'assemble', draft: { ...strike, startAt: AT, escalationReasons: [], id: 'dec:red:s' } } as never, officer('o2', 'FIRES'));
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:s' }, commander);
    state = stepMinutes(state, 10);
    expect(state.decisions['dec:red:s']!.status).toBe('NOT_DELIVERED');
    expect(state.units.m!.stocks.ammoSalvos).toBe(10);
    expect(state.journal).toContainEqual(expect.objectContaining({
      type: 'decision.failed',
      payload: expect.objectContaining({
        decisionId: 'dec:red:s',
        cause: 'NOT_DELIVERED',
        actual: { successful: false, lossesPersonnel: 0, resourceSpent: 0, durationMinutes: 0 },
      }),
    }));
    expect(state.sections.red!.find(item => item.id === north)!.activeDecisionId).toBe('dec:red:standing:dir-n');
  });
  it('искажение при ухудшенной связи записано в факт доведения и меняет конечную точку маршрута', () => {
    const base = decisionOperation([dUnit({ id: 'r-n1', sideId: 'red', comms: 'DEGRADED' }), dUnit({ id: 'r-n2', sideId: 'red', comms: 'DEGRADED', position: [31, 50] })]);
    const hits = ['x1', 'x2', 'x3', 'x4', 'x5', 'x6'].map(seed => {
      const state = stepMinutes(accepted({ ...base, rng: { seed, counter: 0 } }), 40);
      return state.journal.find(fact => fact.type === 'decision.delivered')!.payload.distortedUnitIds as string[];
    });
    expect(hits.some(list => list.length > 0)).toBe(true);
    expect(hits.some(list => list.length === 0)).toBe(true);
  });
  it('ракетный запас списывается при начале исполнения и не возвращается отменой; необратимое не отменяется', () => {
    const base = decisionOperation();
    const strike = { sectionId: 'sec:red:area:FIRES', actionTypeId: 'missile-strike-node', unitIds: ['r-m1'], resourceAmount: 3, geometry: { kind: 'POINT', coordinates: [[30.3, 50.2]] }, assembledBy: { userId: 'o2', role: 'STAFF_OFFICER', area: 'FIRES' } };
    let state = withAssignment(base, 'o2', ['FIRES']);
    state = applyDecisionCommand(state, { type: 'assemble', draft: { ...strike, startAt: AT, escalationReasons: [], id: 'dec:red:s' } } as never, officer('o2', 'FIRES'));
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:s' }, commander);
    state = stepMinutes(state, 10);
    expect(state.units['r-m1']!.stocks.ammoSalvos).toBe(7);
    expect(isIrreversible(state, state.decisions['dec:red:s']!)).toBe(true);
    expect(() => applyDecisionCommand(state, { type: 'reject', decisionId: 'dec:red:s' }, commander)).toThrow('Решение необратимо');
  });
  it('обратимое решение командующий отменяет — части свободны, действующее решение секции возвращается', () => {
    let state = stepMinutes(accepted(decisionOperation()), 10);
    state = applyDecisionCommand(state, { type: 'reject', decisionId: 'dec:red:a' }, commander);
    state = stepMinutes(state, 5);
    expect(state.units['r-n1']).toMatchObject({ activeDecisionId: null, route: null });
    expect(state.sections.red!.find(item => item.id === north)!.activeDecisionId).toBe('dec:red:standing:dir-n');
  });
  it('начало не раньше startAt: доведённое решение ждёт срока', () => {
    const state = stepMinutes(accepted(decisionOperation(), { startAt: '2030-01-01T09:00:00Z' }), 30);
    expect(state.decisions['dec:red:a']!.status).toBe('DELIVERED');
  });
  describe('удар и новое решение той же секции', () => {
    const FIRES = 'sec:red:area:FIRES';
    const EARLY = '2030-01-01T05:00:00.000Z';
    const square = (lon: number, lat: number) => ({ kind: 'AREA' as const, coordinates: [[lon - 0.01, lat + 0.01], [lon + 0.01, lat + 0.01], [lon + 0.01, lat - 0.01], [lon - 0.01, lat - 0.01]] as [number, number][] });
    const delivered = (id: string, over: Partial<AssembledDecision> & Pick<AssembledDecision, 'unitIds'>): AssembledDecision => testDecision({
      id, sideId: 'red', sectionId: FIRES, actionTypeId: 'artillery-fire-area', resourceAmount: 1, status: 'DELIVERED', startAt: EARLY,
      assembledBy: { userId: 'o2', role: 'STAFF_OFFICER', area: 'FIRES' }, ...over,
    });
    // Артиллерия в (30; 50), цель — синяя часть в ~7 км; запас пула артиллерии стороны есть.
    const fireOperation = (decisions: readonly AssembledDecision[]): OperationState => {
      const base = decisionOperation([
        dUnit({ id: 'r-g1', sideId: 'red', service: 'ARTILLERY', directionId: null }),
        dUnit({ id: 'r-g2', sideId: 'red', service: 'ARTILLERY', directionId: null }),
        dUnit({ id: 'r-n1', sideId: 'red', directionId: 'dir-n' }),
        dUnit({ id: 'r-n2', sideId: 'red', directionId: 'dir-n' }),
        dUnit({ id: 'b-1', sideId: 'blue', directionId: 'dir-b', position: [30.1, 50] }),
      ]);
      const seeded = ensureModernWar(base);
      const red = seeded.modernWar.sides.red!;
      const pools = { ...red.pools, ARTILLERY: { ...red.pools.ARTILLERY, total: 10, ready: 10 } };
      return {
        ...seeded,
        modernWar: { ...seeded.modernWar, sides: { ...seeded.modernWar.sides, red: { ...red, pools } } },
        decisions: { ...seeded.decisions, ...Object.fromEntries(decisions.map(row => [row.id, row])) },
      };
    };

    it('два удара, начатые в одном шаге, оба наносятся', () => {
      let state = fireOperation([
        delivered('dec:red:f1', { unitIds: ['r-g1'], geometry: square(30.1, 50) }),
        delivered('dec:red:f2', { unitIds: ['r-g2'], geometry: square(30.1, 50) }),
      ]);
      state = stepMinutes(state, 5);
      expect(state.decisions['dec:red:f1']!.status).toBe('EXECUTING');
      expect(state.decisions['dec:red:f2']!.status).toBe('EXECUTING');
      state = stepMinutes(state, 5);
      expect(state.modernWar!.firedDecisionIds).toEqual(expect.arrayContaining(['dec:red:f1', 'dec:red:f2']));
    });

    it('удар, не открывший огня (стрелок вне досягаемости), завершается следующим решением секции, как прежде', () => {
      let state = fireOperation([delivered('dec:red:far', { unitIds: ['r-g1'], geometry: square(30, 50.5) })]);
      state = stepMinutes(state, 5);
      state = stepMinutes(state, 5);
      expect(state.decisions['dec:red:far']!.status).toBe('EXECUTING');
      expect(state.modernWar!.firedDecisionIds).not.toContain('dec:red:far');
      state = { ...state, decisions: { ...state.decisions, 'dec:red:next': delivered('dec:red:next', { unitIds: ['r-g2'], geometry: square(30.1, 50) }) } };
      state = stepMinutes(state, 5);
      expect(state.decisions['dec:red:next']!.status).toBe('EXECUTING');
      expect(state.decisions['dec:red:far']!.status).toBe('DONE');
    });

    it('удар по пустому району завершается следующим решением секции, как прежде', () => {
      let state = fireOperation([delivered('dec:red:empty', { unitIds: ['r-g1'], geometry: square(29.9, 50) })]);
      state = stepMinutes(state, 5);
      state = stepMinutes(state, 5);
      expect(state.modernWar!.firedDecisionIds).toContain('dec:red:empty');
      state = { ...state, decisions: { ...state.decisions, 'dec:red:next': delivered('dec:red:next', { unitIds: ['r-g2'], geometry: square(30.1, 50) }) } };
      state = stepMinutes(state, 5);
      expect(state.decisions['dec:red:empty']!.status).toBe('DONE');
    });

    // Таймер прогноза — 10 ч: выполнено должно наступить по прибытию.
    const reposition = (id: string, unitId: string, over: Partial<AssembledDecision> = {}): AssembledDecision => {
      const row = delivered(id, { unitIds: [unitId], actionTypeId: 'artillery-reposition', resourceAmount: null, geometry: square(29.7, 50), ...over });
      return { ...row, forecast: { ...row.forecast!, durationMinutes: 600, baseDurationMinutes: 600 } };
    };

    it('смена огневых позиций идёт к району и завершается по прибытию; огонь другим орудием её не обрывает', () => {
      let state = fireOperation([reposition('dec:red:mv', 'r-g1')]);
      state = stepMinutes(state, 5);
      expect(state.decisions['dec:red:mv']!.status).toBe('EXECUTING');
      expect(state.units['r-g1']!.route).not.toBeNull();
      expect(state.sections.red!.find(item => item.id === FIRES)!.activeDecisionId).toBe('dec:red:mv');

      state = { ...state, decisions: { ...state.decisions, 'dec:red:f': delivered('dec:red:f', { unitIds: ['r-g2'], geometry: square(30.1, 50) }) } };
      state = stepMinutes(state, 5);
      expect(state.decisions['dec:red:f']!.status).toBe('EXECUTING');
      expect(state.decisions['dec:red:mv']!.status).toBe('EXECUTING');
      expect(state.units['r-g1']!.route).not.toBeNull();
      state = stepMinutes(state, 5);
      expect(state.modernWar!.firedDecisionIds).toContain('dec:red:f');

      // ~21 км со скоростью 20 км/ч — около часа; по прибытию, а не по таймеру прогноза.
      for (let i = 0; i < 20 && state.decisions['dec:red:mv']!.status === 'EXECUTING'; i += 1) state = stepMinutes(state, 10);
      expect(state.decisions['dec:red:mv']!.status).toBe('DONE');
      expect(state.units['r-g1']!.position[0]).toBeLessThan(29.75);
      expect(state.units['r-g1']!.activeDecisionId).toBeNull();
    });

    it('смена огневых позиций не снимает удар другого орудия; смена позиций тем же орудием — снимает', () => {
      let state = fireOperation([delivered('dec:red:far', { unitIds: ['r-g1'], geometry: square(30, 50.5) })]);
      state = stepMinutes(state, 5);
      state = { ...state, decisions: { ...state.decisions, 'dec:red:mv': reposition('dec:red:mv', 'r-g2') } };
      state = stepMinutes(state, 5);
      expect(state.decisions['dec:red:mv']!.status).toBe('EXECUTING');
      expect(state.decisions['dec:red:far']!.status).toBe('EXECUTING');

      state = { ...state, decisions: { ...state.decisions, 'dec:red:mv2': reposition('dec:red:mv2', 'r-g2', { geometry: square(29.8, 50.1) }) } };
      state = stepMinutes(state, 5);
      expect(state.decisions['dec:red:mv2']!.status).toBe('EXECUTING');
      expect(state.decisions['dec:red:mv']!.status).toBe('DONE');
    });

    it('не удар (оборона), начатый в том же шаге, по-прежнему завершается новым решением секции', () => {
      const defend = (id: string, unitId: string) => testDecision({
        id, sideId: 'red', sectionId: north, actionTypeId: 'defend', unitIds: [unitId], status: 'DELIVERED', startAt: EARLY, geometry: area,
      });
      let state = fireOperation([defend('dec:red:d1', 'r-n1'), defend('dec:red:d2', 'r-n2')]);
      state = stepMinutes(state, 5);
      expect(state.decisions['dec:red:d2']!.status).toBe('EXECUTING');
      expect(state.decisions['dec:red:d1']!.status).toBe('DONE');
    });
  });

  it('если до deadlineAt ничего не принято, действующее решение секции продолжает исполняться', () => {
    const event = { id: 'ev1', kind: 'DAM_BREACH', at: AT, sideIds: ['red'], payload: { affectedUnitIds: ['r-n1'] } };
    const state = stepMinutes({ ...decisionOperation(), events: [event as never] }, 200);
    expect(state.decisions['dec:red:standing:dir-n']!.status).toBe('EXECUTING');
  });

  describe('атака плана удара завершается по прибытию, а не по таймеру прогноза', () => {
    const PLAN_ATTACK = 'agent-strike-red-1-0';
    // Прогноз — 30 минут; район атаки — в ~180 км (скорость 20 км/ч) или в ~4 км.
    const attack = (id: string, lon: number): AssembledDecision => {
      const row = testDecision({
        id, sideId: 'red', sectionId: north, actionTypeId: 'attack', unitIds: ['r-n1'], status: 'DELIVERED', startAt: '2030-01-01T05:00:00.000Z',
        geometry: { kind: 'AREA', coordinates: [[lon - 0.01, 50.01], [lon + 0.01, 50.01], [lon + 0.01, 49.99], [lon - 0.01, 49.99]] },
      });
      return { ...row, forecast: { ...row.forecast!, durationMinutes: 30, baseDurationMinutes: 30 } };
    };
    const withDecision = (row: AssembledDecision, plan: boolean, units?: readonly CommandUnit[]): OperationState => {
      const base = decisionOperation(units);
      const strikePlan = plan
        ? { sideId: 'red', acceptedAt: AT, phase: 'ASSAULT', issuedDecisionIds: [row.id] }
        : undefined;
      return { ...base, decisions: { ...base.decisions, [row.id]: row }, ...(strikePlan ? { strikePlan: strikePlan as never } : {}) };
    };

    it('медленное продвижение: таймер прогноза плана не обрывает атаку до прибытия — до конца суток плана', () => {
      let state = stepMinutes(withDecision(attack(PLAN_ATTACK, 32.5), true), 5);
      expect(state.decisions[PLAN_ATTACK]!.status).toBe('EXECUTING');
      state = stepMinutes(state, 180);
      expect(state.decisions[PLAN_ATTACK]!.status).toBe('EXECUTING');
      expect(state.units['r-n1']!.activeDecisionId).toBe(PLAN_ATTACK);
    });

    it('такое же решение вне плана завершается по таймеру прогноза, как прежде', () => {
      let state = stepMinutes(withDecision(attack('dec:red:long', 32.5), false), 5);
      expect(state.decisions['dec:red:long']!.status).toBe('EXECUTING');
      state = stepMinutes(state, 180);
      expect(state.decisions['dec:red:long']!.status).toBe('DONE');
    });

    it('без противника атака плана завершается по прибытию частей, как прежде', () => {
      // Противник далеко — темп не снижен: ~4 км идут около часа, таймер плана (сутки) ни при чём.
      const units = [dUnit({ id: 'r-n1', sideId: 'red', directionId: 'dir-n' }), dUnit({ id: 'b-far', sideId: 'blue', directionId: 'dir-b', position: [35, 55] })];
      let state = stepMinutes(withDecision(attack(PLAN_ATTACK, 30.05), true, units), 5);
      expect(state.decisions[PLAN_ATTACK]!.status).toBe('EXECUTING');
      for (let i = 0; i < 24 && state.decisions[PLAN_ATTACK]!.status === 'EXECUTING'; i += 1) state = stepMinutes(state, 10);
      expect(state.decisions[PLAN_ATTACK]!.status).toBe('DONE');
      expect(state.units['r-n1']!.activeDecisionId).toBeNull();
    });
  });

  it('группа, сошедшаяся в одну точку, встаёт в районе фронтом через интервал, а не друг на друге', () => {
    const ids = ['r-n1', 'r-n2', 'r-n3', 'r-n4'];
    const units = [
      ...ids.map(id => dUnit({ id, sideId: 'red', directionId: 'dir-n', position: [30, 50] })),
      dUnit({ id: 'b-far', sideId: 'blue', directionId: 'dir-b', position: [35, 55] }),
    ];
    const base = decisionOperation(units);
    const row = testDecision({
      id: 'dec:red:group', sideId: 'red', sectionId: north, actionTypeId: 'attack', unitIds: ids, status: 'DELIVERED',
      startAt: '2030-01-01T05:00:00.000Z',
      geometry: { kind: 'AREA', coordinates: [[29.99, 50.21], [30.01, 50.21], [30.01, 50.19], [29.99, 50.19]] },
    });
    const state = stepMinutes({ ...base, decisions: { ...base.decisions, [row.id]: row } }, 5);
    const ends = ids.map(id => state.units[id]!.route!.at(-1)!);
    const km = (a: readonly number[], b: readonly number[]) =>
      Math.hypot((a[0]! - b[0]!) * 111.195 * Math.cos((50.2 * Math.PI) / 180), (a[1]! - b[1]!) * 111.195);
    for (let i = 0; i < ends.length; i += 1) for (let j = i + 1; j < ends.length; j += 1) expect(km(ends[i]!, ends[j]!)).toBeGreaterThan(2.9);
    // Фронт поперёк движения на север: все на одной широте, центр строя — центр района.
    expect(new Set(ends.map(point => point[1]!.toFixed(4))).size).toBe(1);
    expect(ends.reduce((sum, point) => sum + point[0]!, 0) / ends.length).toBeCloseTo(30, 4);
  });
}, 150_000);
