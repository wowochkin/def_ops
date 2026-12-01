import { describe, expect, it, vi } from 'vitest';
import { advanceOperation, applyDecisionCommand } from '@def-ops/kshvi/command';
import { AT } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';
import { commander, dUnit, decisionOperation, officer, withAssignment } from '../../../packages/kshvi/tests/helpers/command-decisions-fixture';
import { createExpositionProgram } from '../../../packages/kshvi/src/exposition/exposition-program';
import type {
  CheckpointEntry,
  CommandDebrief,
  PlanFactRow,
  RevealedForSide,
  SideDebrief,
  TurningPoint,
} from '../../../packages/kshvi/src/command/debrief/types';
import { commandDebriefProgram } from '../src/exposition/command-debrief-program';
import { OfficialSessionService, type SessionActor } from '../src/runtime/official-session-service';
import { CommandDebriefService, type CommandOperationSource } from '../src/command/command-debrief-service';
import { InMemoryCommandDebriefRepository } from '../src/command/command-debrief-repository';
import { InMemoryExerciseStore } from '../src/store/exercise-store';
import { linkedExercisePayload, sealApprovedExercise, serverExerciseEvidence } from './helpers/full-seal';
import { TECHNICAL_OPS_AUTHORITIES } from '../src/auth/command-roles';

const actor: SessionActor = {
  userId: 'leader',
  organizationId: 'org-conduct',
  activeRole: 'DIRECTOR',
  sideId: null,
  authorities: ['TRUTH_READ', 'exercise:conduct', 'scenario.seal', 'archive.export'],
};

const techActor: SessionActor = {
  userId: 'tech',
  organizationId: actor.organizationId,
  activeRole: 'TECHNICAL_OPS',
  sideId: null,
  authorities: [...TECHNICAL_OPS_AUTHORITIES],
};

const START = '2030-01-01T12:00:00.000Z';
const MID = '2030-01-01T12:00:30.000Z';
const END = '2030-01-01T12:01:00.000Z';

function timelineEntry(partial: Partial<CheckpointEntry> & Pick<CheckpointEntry, 'kind' | 'at'>): CheckpointEntry {
  return {
    index: partial.kind === 'END' ? null : 1,
    seq: 1,
    newReports: 0,
    contradictions: 0,
    brokenObjectiveIds: [],
    enemyKnown: null,
    enemyTotal: null,
    assembled: 0,
    accepted: 0,
    rejected: 0,
    delivered: 0,
    executed: 0,
    failed: 0,
    carriedOver: [],
    ...partial,
  };
}

function emptyRevealed(overrides: Partial<RevealedForSide> = {}): RevealedForSide {
  return {
    agentIntents: [],
    opposingDecisions: [],
    falseContacts: [],
    falseReports: [],
    truthVsKnowledge: [],
    unseenEvents: [],
    ...overrides,
  };
}

function sideDebrief(
  timeline: readonly CheckpointEntry[],
  options: {
    turningPoints?: readonly TurningPoint[];
    planRows?: readonly PlanFactRow[];
    revealed?: RevealedForSide;
  } = {},
): SideDebrief {
  return {
    sideId: 'red',
    controlledBy: 'TEAM',
    timeline,
    planFact: { rows: options.planRows ?? [], objectives: [] },
    turningPoints: options.turningPoints ?? [],
    revealed: options.revealed ?? emptyRevealed(),
    decisions: [],
    delivery: { items: [], delayedCount: 0, notDeliveredCount: 0, lateCount: 0 },
    morale: { links: [], delayedDecisions: [], refusals: [], unknownUnitIds: [], assumptionIds: [] },
    areas: [],
    people: [],
  };
}

function smallCommandDebrief(revealed: RevealedForSide = emptyRevealed()): CommandDebrief {
  const turningPoint: TurningPoint = {
    checkpointIndex: 1,
    at: MID,
    indicatorId: 'ind-1',
    title: 'Личный состав',
    unit: 'чел.',
    before: 100,
    after: 92,
    delta: -8,
    normalizedDelta: -0.08,
    causes: [{ kind: 'EVENT', seq: 2, at: MID, text: 'Потери в бою', refId: null }],
    decisionIds: [],
    settlesObjectiveIds: [],
  };
  const planRow: PlanFactRow = {
    indicatorId: 'ind-1',
    title: 'Личный состав',
    unit: 'чел.',
    at: MID,
    planned: 100,
    actual: 92,
    deviation: -8,
    broken: true,
    causes: [{ kind: 'DECISION_FAILED', seq: 2, at: MID, text: 'Сорвано решение', refId: 'dec-1' }],
  };
  const unknownRow: PlanFactRow = {
    indicatorId: 'ind-2',
    title: 'Боеприпасы',
    unit: 'ед.',
    at: MID,
    planned: 50,
    actual: null,
    deviation: null,
    broken: null,
    causes: [],
  };
  return {
    schemaVersion: 1,
    sessionId: 'session-1',
    mode: 'TEAM_VS_COMPUTER',
    startAt: START,
    endAt: END,
    builtFromSeq: 2,
    checkpoints: [{ index: 1, at: START, seq: 1 }],
    sides: [
      sideDebrief(
        [
          timelineEntry({ kind: 'CHECKPOINT', index: 1, at: START, seq: 1 }),
          timelineEntry({ kind: 'END', index: null, at: END, seq: 2 }),
        ],
        { turningPoints: [turningPoint], planRows: [planRow, unknownRow], revealed },
      ),
    ],
    twoTeams: null,
    assumptionIds: [],
    limitations: [],
  };
}

const operationEndAt = new Date(Date.parse(AT) + 60_000).toISOString();

function operationPair(sessionId: string) {
  const decisionUnits = ['r-n1', 'r-n2', 'r-n3', 'r-n4'].map(id => dUnit({ id, sideId: 'red', directionId: 'dir-n' }));
  const base = decisionOperation(decisionUnits);
  let initial = { ...base, sessionId, clock: { ...base.clock, endAt: operationEndAt } };
  initial = withAssignment(withAssignment(initial, 'o1', ['DIRECTIONS']), 'o2', ['FIRES']);
  const o1 = officer('o1', 'DIRECTIONS');
  let state = applyDecisionCommand(initial, {
    type: 'assemble',
    draft: {
      sectionId: 'sec:red:dir:dir-n',
      actionTypeId: 'defend',
      unitIds: ['r-n1'],
      geometry: { kind: 'AREA', coordinates: [[30, 50.2], [30.1, 50.2], [30.1, 50.3]] },
      startAt: AT,
      resourceAmount: null,
      assembledBy: { userId: 'ignored', role: 'COMMANDER', area: 'DIRECTIONS' },
      escalationReasons: [],
    },
  } as never, o1);
  const decisionId = Object.values(state.decisions).find(item => item.assembledBy.userId === 'o1')!.id;
  state = applyDecisionCommand(state, { type: 'accept', decisionId }, commander);
  const final = advanceOperation(state, operationEndAt);
  return { initial, final };
}

function createOperationSource(sessionId: string): CommandOperationSource {
  const seeded = operationPair(sessionId);
  let initial = seeded.initial;
  let final = seeded.final;
  return {
    async final(organizationId, sid) {
      if (organizationId !== actor.organizationId || sid !== sessionId) return null;
      return final;
    },
    async initial(organizationId, sid) {
      if (organizationId !== actor.organizationId || sid !== sessionId) return null;
      return initial;
    },
  };
}

async function setupArchiveSession(commandMode: 'TEAM_VS_COMPUTER' | null, debriefPayload?: CommandDebrief) {
  const store = new InMemoryExerciseStore({ evidence: serverExerciseEvidence(), now: () => new Date('2030-01-01T12:05:00Z') });
  const created = await store.create(actor, { title: 'Показ из разбора', purpose: 'planned', scale: 'operational', payload: linkedExercisePayload() });
  await sealApprovedExercise(store, actor, created);
  const session = await store.createSession(actor, created.id, { revision: 1 });
  const readSession = store.getSession.bind(store);
  if (commandMode) {
    vi.spyOn(store, 'getSession').mockImplementation(async (organizationId, exerciseId, sessionId) => {
      const current = await readSession(organizationId, exerciseId, sessionId);
      return current ? { ...current, commandMode } : null;
    });
  }
  const baseDebrief = commandMode
    ? new CommandDebriefService({
      source: createOperationSource(session.id),
      repository: new InMemoryCommandDebriefRepository(),
      store,
      now: () => new Date('2030-01-01T12:05:00Z'),
    })
    : undefined;
  const debrief: Pick<CommandDebriefService, 'archiveComponents'> | undefined = commandMode && baseDebrief
    ? debriefPayload
      ? {
        async archiveComponents(organizationId, exerciseId, sessionId) {
          const components = await baseDebrief.archiveComponents(organizationId, exerciseId, sessionId);
          return {
            ...components,
            'command.debrief': {
              data: JSON.stringify({ schemaVersion: 1, payload: { debrief: debriefPayload } }),
            },
          };
        },
      }
      : baseDebrief
    : undefined;
  const service = new OfficialSessionService(store, {
    now: () => new Date('2030-01-01T12:05:00Z'),
    ...(commandMode ? { commandDebrief: debrief } : {}),
  });
  const runner = commandMode ? techActor : actor;
  await service.command(runner, created.id, session.id, { command: 'COMPLETE', expectedRevision: 0, idempotencyKey: 'complete-1' });
  const archive = await service.createArchive(actor, created.id, session.id);
  return { service, archive, created, session };
}

async function expositionOf(commandMode: 'TEAM_VS_COMPUTER' | null, debriefPayload?: CommandDebrief) {
  const { service, archive } = await setupArchiveSession(commandMode, debriefPayload);
  return service.exposition(actor, archive.archiveId);
}

describe('показ из разбора проведения', () => {
  it('программа из разбора: глава на запись хода, кадры монотонны, строки плана с единицами', () => {
    const debrief = smallCommandDebrief();
    const input = commandDebriefProgram(debrief, 'archive-s', 'Показ: бой');
    const program = createExpositionProgram(input);
    expect(program.chapters).toHaveLength(debrief.sides[0]!.timeline.length);
    expect(program.frames.map(frame => frame.atMs)).toEqual([...program.frames.map(frame => frame.atMs)].sort((a, b) => a - b));
    expect(program.chapters.every(chapter => chapter.endMs > chapter.startMs)).toBe(true);
    expect(program.planFact.every(item => item.plan.startsWith('план ') && (item.fact === 'факт неизвестен' || /^факт \d/.test(item.fact)))).toBe(true);
  });

  it('две стороны проходят программу показа: общий старт не откатывает главы', () => {
    const timeline = [
      timelineEntry({ kind: 'CHECKPOINT', index: 1, at: START, seq: 1 }),
      timelineEntry({ kind: 'END', index: null, at: END, seq: 2 }),
    ];
    const debrief: CommandDebrief = {
      ...smallCommandDebrief(),
      mode: 'TEAM_VS_TEAM',
      sides: [sideDebrief(timeline), { ...sideDebrief(timeline), sideId: 'blue' }],
    };
    const input = commandDebriefProgram(debrief, 'archive-two', 'Показ: две стороны');
    const program = createExpositionProgram(input);
    expect(program.chapters).toHaveLength(4);
    for (let index = 1; index < program.chapters.length; index += 1) {
      expect(program.chapters[index]!.startMs).toBeGreaterThan(program.chapters[index - 1]!.startMs);
    }
    const redFirst = program.chapters.find(chapter => chapter.id === 'chapter-red-0')!;
    const blueFirst = program.chapters.find(chapter => chapter.id === 'chapter-blue-0')!;
    expect(blueFirst.startMs).toBe(redFirst.startMs + 1);
    expect(blueFirst.title).toContain('blue');
  });

  it('замысел агентов и причины не попадают в публичную проекцию аудитории', async () => {
    const hiddenCause = 'Скрытая причина срыва';
    const debrief = smallCommandDebrief(emptyRevealed({
      agentIntents: [{
        seq: 1, at: MID, sideId: 'red', summary: 'Замысел наступления', reasons: ['Скрытая причина'], targetUnitIds: ['u-1'],
      }],
      truthVsKnowledge: [{
        checkpointIndex: 1, at: MID, seq: 1, rows: [{
          unitId: 'u-1', name: 'Батальон', truePosition: [30, 50], knownPosition: [30.1, 50.1],
          ageMinutes: 5, errorKm: 1.2, confidence: 0.8, status: 'KNOWN',
        }],
      }],
    }));
    const turningPoint = debrief.sides[0]!.turningPoints[0]!;
    const debriefForShow: CommandDebrief = {
      ...debrief,
      sides: [{
        ...debrief.sides[0]!,
        turningPoints: [{
          ...turningPoint,
          causes: [{ kind: 'EVENT', seq: 2, at: MID, text: hiddenCause, refId: null }],
        }],
      }],
    };
    const record = await expositionOf('TEAM_VS_COMPUTER', debriefForShow);
    expect(JSON.stringify(record.projection)).not.toMatch(/agentIntents|Замысел|truthVsKnowledge/);
    expect(JSON.stringify(record.projection)).not.toContain(hiddenCause);
    expect(JSON.stringify(record.session.program)).toContain(hiddenCause);
  });

  it('архив без команды: показ прежний', async () => {
    const record = await expositionOf(null);
    expect(record.session.program.chapters[0]!.title).toBe('Официальный журнал');
  });
});