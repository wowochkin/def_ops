import { appendFact, type OperationState } from '@def-ops/kshvi/command';
import { CommandClock, type CommandClockOptions, type CommandClockPort } from './command-clock';
import type { CommandMode } from '@def-ops/kshvi/command';
import type { ExerciseSession } from '../store/exercise-store';

export type CommandSessionRef = Readonly<{
  id: string;
  state: ExerciseSession['state'];
  commandMode: CommandMode | null;
  exerciseId?: string;
  organizationId?: string;
}>;

export type CommandSessionLifecycleOptions = Readonly<{
  loadOperation(sessionId: string): Promise<OperationState | null>;
  createPort(sessionId: string): CommandClockPort;
  completeSession(sessionId: string): Promise<void>;
  onClockCreated?(sessionId: string): void;
  clockFactory?(initial: OperationState, options: CommandClockOptions): CommandClock;
  clockExtras?(sessionId: string): Partial<Omit<CommandClockOptions, 'port' | 'onCompleted'>>;
}>;

type ClockEntry = { clock: CommandClock; paused: boolean };

export class CommandSessionLifecycle {
  private readonly clocks = new Map<string, ClockEntry>();
  private readonly commandSessions = new Set<string>();
  private readonly sessionMeta = new Map<string, { organizationId: string; exerciseId: string }>();

  constructor(private readonly options: CommandSessionLifecycleOptions) {}

  registerSession(session: Readonly<{
    id: string;
    commandMode: CommandMode | null;
    exerciseId?: string;
    organizationId?: string;
  }>): void {
    if (session.commandMode === null) return;
    this.commandSessions.add(session.id);
    if (session.exerciseId && session.organizationId) {
      this.sessionMeta.set(session.id, { organizationId: session.organizationId, exerciseId: session.exerciseId });
    }
  }

  sessionContext(sessionId: string): { organizationId: string; exerciseId: string } | undefined {
    return this.sessionMeta.get(sessionId);
  }

  isCommandSession(sessionId: string): boolean {
    return this.commandSessions.has(sessionId);
  }

  async start(sessionId: string): Promise<{ started: boolean; operationalNow: string }> {
    const existing = this.clocks.get(sessionId);
    if (existing) {
      return { started: false, operationalNow: existing.clock.state().clock.now };
    }
    const loaded = await this.options.loadOperation(sessionId);
    if (!loaded) {
      return { started: false, operationalNow: new Date(0).toISOString() };
    }
    const port = this.options.createPort(sessionId);
    const factory = this.options.clockFactory ?? ((initial, clockOptions) => new CommandClock(initial, clockOptions));
    const clock = factory(loaded, {
      port,
      onCompleted: async () => { await this.options.completeSession(sessionId); },
      ...(this.options.clockExtras?.(sessionId) ?? {}),
    });
    clock.start();
    this.clocks.set(sessionId, { clock, paused: false });
    this.options.onClockCreated?.(sessionId);
    return { started: true, operationalNow: clock.state().clock.now };
  }

  async onTransition(session: CommandSessionRef): Promise<void> {
    const entry = this.clocks.get(session.id);
    if (!entry) return;
    if (session.state === 'PAUSED') {
      await entry.clock.pause('TECHNICAL_STOP');
      entry.paused = true;
      return;
    }
    if (session.state === 'ACTIVE') {
      if (entry.paused) {
        entry.clock.resume();
        entry.paused = false;
      }
      return;
    }
    if (session.state === 'COMPLETED' || session.state === 'ABORTED') {
      await entry.clock.stop();
      this.clocks.delete(session.id);
    }
  }

  async restoreActive(sessions: readonly CommandSessionRef[]): Promise<number> {
    let restored = 0;
    for (const session of sessions) {
      if (session.commandMode === null) continue;
      this.registerSession(session);
      const loaded = await this.options.loadOperation(session.id);
      if (!loaded || loaded.clock.tick <= 0) continue;
      if (session.state === 'COMPLETED' || session.state === 'ABORTED') continue;

      const port = this.options.createPort(session.id);
      const factory = this.options.clockFactory ?? ((initial, clockOptions) => new CommandClock(initial, clockOptions));
      const extras = this.options.clockExtras?.(session.id) ?? {};
      const baseOptions = {
        port,
        onCompleted: async () => { await this.options.completeSession(session.id); },
        ...extras,
      };

      if (session.state === 'PAUSED') {
        const clock = factory(loaded, baseOptions);
        clock.attachPaused();
        this.clocks.set(session.id, { clock, paused: true });
        this.options.onClockCreated?.(session.id);
        continue;
      }

      if (session.state !== 'ACTIVE') continue;

      const journalLen = loaded.journal.length;
      const withRestart = appendFact(loaded, {
        at: loaded.clock.now,
        type: 'break',
        sideId: null,
        payload: { reason: 'RESTART', phase: 'END' },
      });
      const newFacts = withRestart.journal.slice(journalLen);
      try {
        await port.commit({ state: withRestart, newFacts, snapshot: false });
      } catch {
        continue;
      }
      const clock = factory(withRestart, baseOptions);
      clock.start();
      this.clocks.set(session.id, { clock, paused: false });
      this.options.onClockCreated?.(session.id);
      restored += 1;
    }
    return restored;
  }

  async stopAll(): Promise<void> {
    for (const [sessionId, entry] of this.clocks) {
      await entry.clock.stop();
      this.clocks.delete(sessionId);
    }
  }
}