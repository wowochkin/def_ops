import {
  advanceOperation,
  appendFact,
  COMMAND_FLOW,
  type OperationFact,
  type OperationState,
} from '@def-ops/kshvi/command';

export function operationalNowAt(input: Readonly<{
  startAt: string;
  realStartedAt: number;
  realNow: number;
  tempo: number;
  endAt: string;
}>): string {
  const startMs = Date.parse(input.startAt);
  const endMs = Date.parse(input.endAt);
  const operationalMs = startMs + (input.realNow - input.realStartedAt) * input.tempo;
  return new Date(Math.min(operationalMs, endMs)).toISOString();
}

export type ClockTimers = Readonly<{ setInterval(handler: () => void, ms: number): unknown; clearInterval(handle: unknown): void }>;
export type CommandClockPort = Readonly<{
  commit(input: Readonly<{ state: OperationState; newFacts: readonly OperationFact[]; snapshot: boolean }>): Promise<void>;
}>;
export type CommandClockOptions = Readonly<{
  port: CommandClockPort;
  onCompleted(state: OperationState): Promise<void>;
  onError?(error: unknown): void;
  realNow?: () => number;
  timers?: ClockTimers;
  advance?: (state: OperationState, untilAt: string) => OperationState;
  tickMs?: number;
  maxCatchUpRealMs?: number;
  persistEveryTicks?: number;
}>;

const defaultTimers: ClockTimers = { setInterval, clearInterval };
const defaultRealNow = (): number => performance.now();

export class CommandClock {
  private operation: OperationState;
  private readonly port: CommandClockPort;
  private readonly onCompleted: (state: OperationState) => Promise<void>;
  private readonly onError?: (error: unknown) => void;
  private readonly realNow: () => number;
  private readonly timers: ClockTimers;
  private readonly advance: (state: OperationState, untilAt: string) => OperationState;
  private readonly tickMs: number;
  private readonly maxCatchUpRealMs: number;
  private readonly persistEveryTicks: number;

  private realStartedAt = 0;
  private lastTickRealMs = 0;
  private timerHandle: unknown | null = null;
  private ticking = false;
  private paused = false;
  private stopped = false;
  private tickCount = 0;
  private completedCalled = false;
  private started = false;

  constructor(initial: OperationState, options: CommandClockOptions) {
    this.operation = initial;
    this.port = options.port;
    this.onCompleted = options.onCompleted;
    this.onError = options.onError;
    this.realNow = options.realNow ?? defaultRealNow;
    this.timers = options.timers ?? defaultTimers;
    this.advance = options.advance ?? ((state, untilAt) => advanceOperation(state, untilAt, 5));
    this.tickMs = options.tickMs ?? COMMAND_FLOW.clock.tickMs;
    this.maxCatchUpRealMs = options.maxCatchUpRealMs ?? COMMAND_FLOW.clock.maxCatchUpRealMs;
    this.persistEveryTicks = options.persistEveryTicks ?? COMMAND_FLOW.clock.persistEveryTicks;
  }

  state(): OperationState {
    return this.operation;
  }

  isRunning(): boolean {
    return this.timerHandle !== null;
  }

  private bindRealAnchor(): void {
    const { startAt, now } = this.operation.clock;
    const operationalElapsed = (Date.parse(now) - Date.parse(startAt)) / this.operation.clock.tempo;
    this.realStartedAt = this.realNow() - operationalElapsed;
  }

  start(): void {
    if (this.started && this.timerHandle !== null) return;
    this.bindRealAnchor();
    this.lastTickRealMs = this.realNow();
    this.stopped = false;
    this.started = true;
    const run = () => { void this.tickOnce(); };
    this.timerHandle = this.timers.setInterval(run, this.tickMs);
  }

  async stop(): Promise<void> {
    if (this.timerHandle !== null) {
      this.timers.clearInterval(this.timerHandle);
      this.timerHandle = null;
    }
    this.stopped = true;
    await this.port.commit({ state: this.operation, newFacts: [], snapshot: true });
  }

  async pause(reason: 'TECHNICAL_STOP'): Promise<void> {
    const journalLen = this.operation.journal.length;
    this.operation = appendFact(this.operation, {
      at: this.operation.clock.now,
      type: 'break',
      sideId: null,
      payload: { reason, phase: 'START' },
    });
    const newFacts = this.operation.journal.slice(journalLen);
    this.paused = true;
    await this.port.commit({ state: this.operation, newFacts, snapshot: true });
  }

  resume(): void {
    if (!this.paused) return;
    const journalLen = this.operation.journal.length;
    this.operation = appendFact(this.operation, {
      at: this.operation.clock.now,
      type: 'break',
      sideId: null,
      payload: { reason: 'TECHNICAL_STOP', phase: 'END' },
    });
    void this.port.commit({ state: this.operation, newFacts: this.operation.journal.slice(journalLen), snapshot: false });
    this.bindRealAnchor();
    this.lastTickRealMs = this.realNow();
    this.paused = false;
  }

  async tickOnce(): Promise<void> {
    if (this.ticking || this.paused || this.stopped || this.operation.status === 'COMPLETED') return;
    this.ticking = true;
    try {
      const realNow = this.realNow();
      const journalLen = this.operation.journal.length;
      const realGapMs = realNow - this.lastTickRealMs;
      if (realGapMs > this.maxCatchUpRealMs) {
        this.operation = appendFact(this.operation, {
          at: this.operation.clock.now,
          type: 'break',
          sideId: null,
          payload: { reason: 'STALL', phase: 'END', realGapMs },
        });
        this.realStartedAt += realGapMs - this.maxCatchUpRealMs;
      }
      const untilAt = operationalNowAt({
        startAt: this.operation.clock.startAt,
        realStartedAt: this.realStartedAt,
        realNow,
        tempo: this.operation.clock.tempo,
        endAt: this.operation.clock.endAt,
      });
      this.operation = this.advance(this.operation, untilAt);
      this.lastTickRealMs = realNow;
      this.tickCount += 1;
      const newFacts = this.operation.journal.slice(journalLen);
      const snapshot = this.tickCount % this.persistEveryTicks === 0 || this.operation.status === 'COMPLETED';
      await this.port.commit({ state: this.operation, newFacts, snapshot });
      if (this.operation.status === 'COMPLETED') {
        if (this.timerHandle !== null) {
          this.timers.clearInterval(this.timerHandle);
          this.timerHandle = null;
        }
        if (!this.completedCalled) {
          this.completedCalled = true;
          await this.onCompleted(this.operation);
        }
      }
    } catch (error) {
      this.onError?.(error);
    } finally {
      this.ticking = false;
    }
  }
}