import type { AssembledDecision, DecisionCommand, SideProjection } from '@def-ops/kshvi/command';
import { useCallback, useEffect, useMemo, useState, type JSX } from 'react';
import { createRoot } from 'react-dom/client';
import { CommandAudioContext, silentAudio } from '../../audio-port';
import { memoryCommandBus } from '../../command-bus';
import type { ChatMessage } from '@def-ops/staff-service/llm';
import { DecisionsScreenView } from '../DecisionsScreen';
import type { DecisionsScreenDeps } from './decisions-adapter';
import {
  fixtureClock,
  fixtureDecision,
  fixtureProjection,
  fixtureSection,
  fixtureUnit,
} from './fixtures';
import type { ScreenActor } from './model/decision-actions';
import '../../../kshvi.css';
import './decisions.css';

declare global {
  interface Window {
    __decisionPortLog?: DecisionCommand[];
    __previewBus?: ReturnType<typeof memoryCommandBus>[0];
  }
}

const officerFires: ScreenActor = { userId: 'off-fires', role: 'STAFF_OFFICER', ownAreas: ['FIRES'] };

const FORECAST = {
  successProbability: 0.72,
  lossesPersonnel: 45,
  resourceSpent: 2,
  durationMinutes: 40,
  affectedIndicatorIds: ['personnel.total'] as const,
  affectedSectionIds: [] as const,
};

const FORECAST_ALT = {
  successProbability: 0.61,
  lossesPersonnel: 28,
  resourceSpent: 1,
  durationMinutes: 55,
  affectedIndicatorIds: ['fire.ammoSalvos'] as const,
  affectedSectionIds: [] as const,
};

function keyboardFlowProjection(): SideProjection {
  const section = fixtureSection({
    id: 'sec:blue:fires',
    area: 'FIRES',
    title: 'Огонь',
    urgency: 0.95,
    decider: 'COMMANDER',
    deadlineAt: '2030-01-01T06:12:00Z',
    irreversibleAt: '2030-01-01T06:10:00Z',
  });
  const projection = fixtureProjection({
    sections: [section],
    decisions: [],
    contacts: [{
      id: 'c-red-1',
      observerSideId: 'blue',
      unitId: 'red-1',
      position: [30.15, 50.12],
      observedAt: '2030-01-01T05:48:00Z',
      confidence: 0.8,
      source: 'DRONE',
      observedClass: 'COMBAT',
    }],
    ownUnits: [
      fixtureUnit({ id: 'b-m1', service: 'MISSILE', name: 'Ракета 1', personnel: { strength: 800, authorized: 1000, killed: 0, wounded: 0 } }),
      fixtureUnit({ id: 'b-m2', service: 'MISSILE', name: 'Ракета 2', personnel: { strength: 800, authorized: 1000, killed: 0, wounded: 0 } }),
      fixtureUnit({ id: 'b-a1', service: 'ARTILLERY', name: 'Арт 1', personnel: { strength: 400, authorized: 500, killed: 0, wounded: 0 } }),
    ],
  });
  return {
    ...projection,
    areaBounds: projection.areaBounds.map(item =>
      item.area === 'FIRES' ? { ...item, maxUnitShare: 0.25, maxResourceShare: 0.4 } : item,
    ),
  };
}

function shotProjection(): SideProjection {
  const clock = fixtureClock('2030-01-01T06:00:00Z');
  const fires = fixtureSection({
    id: 'sec:blue:fires',
    area: 'FIRES',
    title: 'Огонь',
    urgency: 0.92,
    deadlineAt: '2030-01-01T06:22:00Z',
    irreversibleAt: '2030-01-01T06:18:00Z',
    situation: [{ label: 'Новое', value: 'узел ПВО в секторе огня', unit: null }],
  });
  const mainDraft = fixtureDecision({
    id: 'shot-main',
    sectionId: fires.id,
    actionTypeId: 'artillery-fire-area',
    unitIds: ['b-a1'],
    geometry: {
      kind: 'AREA',
      coordinates: [
        [30.1, 50.1],
        [30.2, 50.1],
        [30.2, 50.2],
        [30.1, 50.2],
      ],
    },
    startAt: '2030-01-01T06:12:00Z',
    resourceAmount: null,
    forecast: FORECAST,
    options: { durationMinutes: 40, riskLevel: 'NORMAL' },
  });
  const variantB = fixtureDecision({
    id: 'shot-variant-b',
    sectionId: fires.id,
    actionTypeId: 'missile-strike-node',
    unitIds: ['b-m1'],
    geometry: { kind: 'POINT', coordinates: [[30.15, 50.12]] },
    status: 'ACCEPTED',
    forecast: FORECAST_ALT,
    options: { durationMinutes: 50, riskLevel: 'CAUTIOUS' },
  });
  return fixtureProjection({
    clock,
    sections: [fires],
    decisions: [mainDraft, variantB],
    ownUnits: [
      fixtureUnit({ id: 'b-a1', service: 'ARTILLERY', name: 'Арт 1' }),
      fixtureUnit({ id: 'b-m1', service: 'MISSILE', name: 'Ракета 1' }),
      fixtureUnit({ id: 'b-g1', service: 'GROUND', name: 'Мотострелки' }),
    ],
  });
}


async function previewAsk(messages: readonly ChatMessage[], signal: AbortSignal): Promise<unknown> {
  if (signal.aborted) return { decisions: [] };
  await new Promise(resolve => setTimeout(resolve, 400));
  const text = messages.map(message => (typeof message.content === 'string' ? message.content : '')).join('\n');
  const n = text.match(/^(\d+)\./m);
  return { decisions: n ? [{ n: Number(n[1]), reason: 'ближайшая цель по сведениям стороны' }] : [] };
}

function PreviewHost(): JSX.Element {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const shot = params.get('shot') === '1';
  const fit = params.get('fit') === '1';
  const [mainBus, bus] = useMemo(() => memoryCommandBus(), []);
  const [projection, setProjection] = useState<SideProjection>(() =>
    shot ? shotProjection() : keyboardFlowProjection(),
  );

  const logCommand = useCallback((command: DecisionCommand) => {
    const log = window.__decisionPortLog ?? [];
    log.push(command);
    window.__decisionPortLog = log;
  }, []);

  const port = useMemo((): DecisionsScreenDeps['port'] => ({
    send: async (command) => {
      logCommand(command);
      if (command.type === 'assemble') {
        const { draft } = command;
        setProjection(prev => {
          const assembled: AssembledDecision = {
            sideId: prev.sideId,
            id: draft.id ?? '',
            sectionId: draft.sectionId,
            actionTypeId: draft.actionTypeId,
            unitIds: [...draft.unitIds],
            geometry: draft.geometry,
            startAt: draft.startAt,
            resourceAmount: draft.resourceAmount,
            assembledBy: {
              userId: draft.assembledBy.userId,
              role: draft.assembledBy.role,
              area: draft.assembledBy.area ?? 'FIRES',
            },
            status: 'DRAFT',
            forecast: FORECAST,
            feasibility: [],
            conflictsWith: [],
            escalationReasons: [],
            acceptedBy: null,
            ...(draft.options !== undefined ? { options: draft.options } : {}),
          };
          return {
            ...prev,
            decisions: [...prev.decisions.filter(item => item.id !== assembled.id), assembled],
          };
        });
      }
    },
  }), [logCommand]);

  const deps: DecisionsScreenDeps = useMemo(
    () => ({
      projection,
      actor: officerFires,
      bus,
      port,
      audio: silentAudio,
      newDraftId: () => 'draft-preview-flow',
      connection: 'LIVE',
    }),
    [bus, port, projection],
  );

  useEffect(() => {
    window.__previewBus = mainBus;
    return () => {
      delete window.__previewBus;
    };
  }, [mainBus]);

  useEffect(() => {
    if (shot && fit) {
      document.body.classList.add('kshvi-dec-shot-fit');
      return () => document.body.classList.remove('kshvi-dec-shot-fit');
    }
    return undefined;
  }, [fit, shot]);

  useEffect(() => {
    if (!shot) return;
    const open = setTimeout(() => {
      mainBus.send({ type: 'openDraft', decisionId: 'shot-main' });
    }, 150);
    const compare = setTimeout(() => {
      const boxes = document.querySelectorAll('[data-testid="compare-pick-list"] input[type="checkbox"]');
      for (let i = 0; i < Math.min(2, boxes.length); i += 1) {
        (boxes[i] as HTMLInputElement).click();
      }
    }, 700);
    return () => {
      clearTimeout(open);
      clearTimeout(compare);
    };
  }, [mainBus, shot]);

  return (
    <CommandAudioContext.Provider value={silentAudio}>
      <DecisionsScreenView
        deps={deps}
        receivedAt={Date.parse(projection.clock.now)}
        askModel={previewAsk}
      />
    </CommandAudioContext.Provider>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Не найден корневой элемент предпросмотра экрана решений');
createRoot(root).render(<PreviewHost />);