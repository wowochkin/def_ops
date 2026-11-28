import { useEffect, useState } from 'react';
import { AnalystWorkspace } from './AnalystWorkspace';
import { LegacyConductWorkspace } from './LegacyConductWorkspace';
import { IntermediaryWorkspace } from './IntermediaryWorkspace';
import { LeaderWorkspace } from './LeaderWorkspace';
import { PlaygroupWorkspace } from './PlaygroupWorkspace';
import { ProjectorWorkspace } from './ProjectorWorkspace';
import { TechnicalAdminWorkspace } from './TechnicalAdminWorkspace';
import { TraineeWorkspace } from './TraineeWorkspace';
import { ConductSessionMap } from './ConductSessionMap';
import { WorkspaceState } from './shared/WorkspaceState';
import type { ConductClient, ConductCommands, ConductProjection, WorkspaceStatus } from './shared/types';
import { activeSessionProjection, overviewProjection } from './shared/overviewProjection';
import { conductProjectionFromSession } from './shared/sessionConductProjection';
import { AutonomyMonitor } from './AutonomyMonitor';
import { AgentAssignmentPanel } from './AgentAssignmentPanel';
import { AgentDecisionTraceView } from './AgentDecisionTraceView';
import { InterventionDialog } from './InterventionDialog';
import { DocumentEditor } from '../documents/DocumentEditor';
import { CommunicationPanel } from '../communications/CommunicationPanel';
import type { DocumentRevision } from '@def-ops/kshvi/browser';
import type { ExerciseCard, ExerciseSession, KshviClient, SessionCommand } from '../kshvi-api';
import type { InitialSituationMap } from '../../../../../../packages/kshvi/src/scenario/initial-map';
import './conduct.css';

const draftRevision: DocumentRevision = {
  id: 'draft:r1', documentId: 'draft', revision: 1, state: 'DRAFT',
  requisites: {
    exerciseId: 'new', scenarioRevisionId: 'draft', instanceId: 'hq', authorId: '', category: 'OPERATIONAL', type: 'ORDER',
    title: 'Новый документ', number: '', operationalAt: 'не задано', place: '', validFrom: '', validUntil: '', stageId: '', sideId: '',
    visibility: { sideIds: [], instanceIds: [], roles: [] }, addressees: [], copies: [], sourceRole: 'COMMANDER', deliveryChannelId: '',
    basis: '', executorId: '', deadlineAt: '', linkedEventIds: [], linkedDecisionIds: [], linkedTaskIds: [], templateVersion: 'order:v1',
  },
  content: { body: '', units: { distance: 'm', duration: 'min' } },
  map: null, attachments: [], approvalRouteId: 'default', sha256: '', supersedes: null, supersedesRevision: null,
  supersedeReason: null, signatures: [], delivery: { state: 'NOT_ISSUED', facts: [] },
};

export type ConductRole = 'OVERVIEW' | 'TRAINEE' | 'LEADER' | 'DIRECTOR' | 'PLAYGROUP' | 'INTERMEDIARY' | 'ANALYST' | 'TECH_ADMIN' | 'PROJECTOR';
export type ConductCommand = 'PAUSE' | 'RESUME' | 'JUMP' | 'PRIVATE_STOP' | 'GENERAL_STOP' | 'COMPLETE';

function errorStatus(cause: unknown): WorkspaceStatus {
  const status = typeof cause === 'object' && cause !== null && 'status' in cause ? Number((cause as { status?: unknown }).status) : 0;
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NO_DATA';
  if (status >= 500 || status === 0) return 'UNAVAILABLE';
  return 'PARTIAL_FAILURE';
}

function sealedMapFor(card: ExerciseCard | undefined, revision: number): InitialSituationMap | null {
  const sealed = card?.revisions?.find(item => item.revision === revision)?.sealedArtifact?.initialMap;
  return sealed ?? null;
}

export function ConductWorkspace({
  role = 'OVERVIEW',
  client,
  context,
  exerciseClient,
  exerciseId,
  card,
  session,
  canReadTruth = false,
  onExecute,
  onSessionChange,
  onOrderCancel,
  onHandover,
  onAudit,
}: {
  role?: ConductRole | string;
  client?: ConductClient;
  context?: { instanceId: string; sideId: string; role: string; operationalAt?: string };
  exerciseClient?: KshviClient;
  exerciseId?: string;
  card?: ExerciseCard;
  session?: ExerciseSession | {
    sessionId: string;
    exerciseTitle: string;
    revision: number;
    state: string;
    confirmedRevision: number;
  };
  canReadTruth?: boolean;
  onExecute?: (command: ConductCommand | SessionCommand) => string | Promise<string>;
  onSessionChange?: (session: ExerciseSession) => void;
  onOrderCancel?: (input: { reason: string }) => void;
  onHandover?: () => void | Promise<void>;
  onAudit?: (entry: { reason: string; scope: 'RECOVERY'; contentGranted: false }) => void;
}) {
  const [projection, setProjection] = useState<ConductProjection | null>(null);
  const [status, setStatus] = useState<WorkspaceStatus | 'READY'>('LOADING');
  const [reload, setReload] = useState(0);
  const [sessionProjection, setSessionProjection] = useState<ConductProjection | null>(null);
  const [domains, setDomains] = useState<Record<string, unknown>>({});
  const [liveSession, setLiveSession] = useState<ExerciseSession | null>(null);
  const [sessionLoad, setSessionLoad] = useState<WorkspaceStatus | 'READY' | 'IDLE'>('IDLE');
  const handover = onHandover ? () => { void onHandover(); } : undefined;

  const officialSession = session && 'id' in session ? session : null;
  const legacySession = session && !('id' in session) ? session : null;
  const exerciseTitle = card?.title ?? legacySession?.exerciseTitle ?? 'Учение';
  const fallbackSessionView = officialSession
    ? activeSessionProjection({
      sessionId: officialSession.id,
      exerciseTitle,
      revision: officialSession.revision,
      state: officialSession.state,
      confirmedRevision: officialSession.confirmedRevision,
      role: role || 'DIRECTOR',
      canReadTruth,
    })
    : legacySession
      ? activeSessionProjection({ ...legacySession, role: role || 'DIRECTOR', canReadTruth })
      : overviewProjection;

  useEffect(() => {
    if (!client || !context || role === 'PROJECTOR') return;
    let current = true;
    setStatus('LOADING');
    void client.loadProjection(context).then(result => {
      if (!current) return;
      if (result.status === 'READY') { setProjection(result); setStatus('READY'); }
      else setStatus(result.status);
    }).catch(cause => { if (current) setStatus(errorStatus(cause)); });
    return () => { current = false; };
  }, [client, context?.instanceId, context?.sideId, context?.role, context?.operationalAt, reload, role]);

  useEffect(() => {
    if (!exerciseClient || !exerciseId || !officialSession) {
      setSessionProjection(null);
      setDomains({});
      setLiveSession(null);
      setSessionLoad('IDLE');
      return;
    }
    let current = true;
    setSessionLoad('LOADING');
    const perspective = canReadTruth ? 'TRUTH' as const : 'PARTICIPANT' as const;
    void exerciseClient.projection(exerciseId, officialSession.id, perspective).then(result => {
      if (!current) return;
      setLiveSession(result.session);
      onSessionChange?.(result.session);
      setDomains(result.domains);
      setSessionProjection(conductProjectionFromSession({
        session: result.session,
        domains: result.domains,
        exerciseTitle,
        role: role || 'DIRECTOR',
        canReadTruth,
      }));
      setSessionLoad('READY');
    }).catch(cause => {
      if (!current) return;
      setSessionProjection(null);
      setSessionLoad(errorStatus(cause));
    });
    return () => { current = false; };
  }, [exerciseClient, exerciseId, officialSession?.id, officialSession?.confirmedRevision, officialSession?.state, canReadTruth, exerciseTitle, role, reload]);

  async function runOfficialCommand(command: ConductCommand): Promise<string> {
    const message = await onExecute?.(command);
    setReload(value => value + 1);
    return message ?? 'Команда подтверждена сервером';
  }

  if (client && context) {
    if (role === 'PROJECTOR') return <ProjectorWorkspace commands={client} />;
    if (status !== 'READY') return <main className="kshvi-conduct-workspace"><h1>Серверная проекция КШВИ</h1><WorkspaceState status={status} onAction={() => setReload(value => value + 1)} /></main>;
    if (!projection) return <WorkspaceState status="NO_DATA" onAction={() => setReload(value => value + 1)} />;
    if (role === 'TRAINEE') return <TraineeWorkspace projection={projection} commands={client} onHandover={onHandover} />;
    if (role === 'LEADER' || role === 'DIRECTOR') return <LeaderWorkspace projection={projection} commands={client} onHandover={onHandover} />;
    if (role === 'PLAYGROUP') return <PlaygroupWorkspace projection={projection} commands={client} onHandover={onHandover} />;
    if (role === 'INTERMEDIARY') return <IntermediaryWorkspace projection={projection} onHandover={onHandover} />;
    return <AnalystWorkspace projection={projection} commands={client} onHandover={onHandover} />;
  }

  const hasOfficial = !!officialSession || !!legacySession;
  const sessionView = sessionProjection ?? fallbackSessionView;
  const currentSession = liveSession ?? officialSession;
  const map = currentSession && card ? sealedMapFor(card, currentSession.revision) : null;
  const mapDomain = domains.Map && typeof domains.Map === 'object' && !Array.isArray(domains.Map)
    ? domains.Map as Record<string, unknown>
    : null;
  const mapSnapshotId = typeof mapDomain?.snapshotId === 'string' ? mapDomain.snapshotId : null;
  const mapContent = exerciseClient && (map || mapSnapshotId)
    ? <ConductSessionMap client={exerciseClient} map={map} snapshotId={mapSnapshotId} />
    : undefined;

  if (officialSession && exerciseClient && sessionLoad !== 'READY' && sessionLoad !== 'IDLE' && !sessionProjection) {
    return <main className="kshvi-conduct-workspace">
      <h1>Проведение КШВИ</h1>
      <WorkspaceState status={sessionLoad === 'LOADING' ? 'LOADING' : sessionLoad} onAction={() => setReload(value => value + 1)} />
    </main>;
  }

  const overviewCommands: ConductCommands = {
    saveDecision: async draft => draft,
    transitionDecision: async input => ({ ...input.draft, status: input.to }),
    cancelOrder: async ({ orderId }) => {
      onOrderCancel?.({ reason: `Отмена приказа ${orderId}` });
      return { id: orderId, status: 'CANCELLED_AFTER_RECEIPT', receivedAt: 'Не подтверждено сервером', actualCosts: { timeMinutes: 0, resources: {} }, position: { remainingMeters: 0, travelledMeters: 0 } };
    },
    previewInputs: async ({ objectIds }) => objectIds.map(objectId => ({
      objectId, status: hasOfficial ? 'ALLOWED' : 'APPROVAL_REQUIRED',
      message: hasOfficial ? 'Команда будет отправлена на сервер сеанса' : 'Сначала откройте официальный сеанс',
    })),
    applyInputs: async ({ objectIds }) => objectIds.map(objectId => ({
      objectId, status: hasOfficial ? 'ALLOWED' : 'APPROVAL_REQUIRED',
      message: hasOfficial ? 'Команда будет отправлена на сервер сеанса' : 'Сначала откройте официальный сеанс',
    })),
    executeCritical: async command => runOfficialCommand(command),
    saveConclusion: async input => input.evidenceIds,
    loadPerspective: async () => ({ ...sessionView, canReadTruth }),
  };

  if (!role || role === 'OVERVIEW') return <section className="kshvi-conduct-workspace">
    <AutonomyMonitor attempts={[]} />
    <DocumentEditor revision={draftRevision} />
    <CommunicationPanel channels={[]} attempts={[]} />
    <AgentAssignmentPanel mode="DELEGATED" currentTask="Ожидание новых данных" authorities={['document.issue']} />
    <AgentDecisionTraceView selected="Решение ещё не принято" alternatives={[]} unknown={[]} />
    <InterventionDialog currentAction="Ожидание решения" onConfirm={() => undefined} />
  </section>;

  if (role === 'LEADER' || role === 'DIRECTOR') {
    return <LeaderWorkspace
      projection={sessionView}
      commands={overviewCommands}
      onExecute={runOfficialCommand}
      onHandover={handover}
      mapContent={mapContent}
      domains={Object.keys(domains).length ? domains : undefined}
      sessionState={currentSession?.state ?? legacySession?.state}
    />;
  }
  if (role === 'PLAYGROUP') return <PlaygroupWorkspace projection={sessionView} commands={overviewCommands} onHandover={handover} />;
  if (role === 'INTERMEDIARY') return <IntermediaryWorkspace projection={sessionView} onHandover={handover} />;
  if (role === 'ANALYST') return <AnalystWorkspace projection={sessionView} commands={overviewCommands} onHandover={handover} />;
  if (role === 'TECH_ADMIN') return <TechnicalAdminWorkspace projection={sessionView} onTemporaryAccess={async entry => onAudit?.({ ...entry, contentGranted: false })} />;
  if (role === 'TRAINEE') return <TraineeWorkspace projection={sessionView} commands={overviewCommands} onHandover={handover} />;
  return <LegacyConductWorkspace />;
}
