import {
  advanceOperation,
  appendFact,
  COMMAND_FLOW,
  type OperationFact,
  type OperationState,
  type WeatherSampler,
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
  /** Шаг в очереди сеанса: читает сохранённую операцию, продвигает её и записывает. */
  join?(step: (stored: OperationState) => Promise<OperationState>): Promise<OperationState>;
}>;
export type CommandClockOptions = Readonly<{
  port: CommandClockPort;
  onCompleted(state: OperationState): Promise<void>;
  onError?(error: unknown): void;
  onStep?: () => void;
  realNow?: () => number;
  timers?: ClockTimers;
  advance?: (state: OperationState, untilAt: string, weather?: WeatherSampler) => OperationState;
  prepare?: (state: OperationState, untilAt: string) => Promise<WeatherSampler | undefined>;
  tickMs?: number;
  maxCatchUpRealMs?: number;
  persistEveryTicks?: number;
}>;

const defaultTimers: ClockTimers = { setInterval, clearInterval };
const defaultRealNow = (): number => performance.now();

export function developmentAuthEnabled(): boolean {
  return process.env.KSHVI_DEVELOPMENT_AUTH === '1';
}

/** Шаг тика часов: 1000 мс на показе или без KSHVI_DEVELOPMENT_AUTH; иначе 24000/tempo. */
export function tickMsFor(tempo: number, developmentAuth: boolean): number {
  if (tempo <= 24 || !developmentAuth) return 1000;
  return 24_000 / tempo;
}

export class CommandClock {
  private operation: OperationState;
  private readonly port: CommandClockPort;
  private readonly onCompleted: (state: OperationState) => Promise<void>;
  private readonly onError?: (error: unknown) => void;
  private readonly onStep?: () => void;
  private readonly realNow: () => number;
  private readonly timers: ClockTimers;
  private readonly advance: (state: OperationState, untilAt: string, weather?: WeatherSampler) => OperationState;
  private readonly prepare?: (state: OperationState, untilAt: string) => Promise<WeatherSampler | undefined>;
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
    this.onStep = options.onStep;
    this.realNow = options.realNow ?? defaultRealNow;
    this.timers = options.timers ?? defaultTimers;
    this.prepare = options.prepare;
    this.advance = options.advance ?? ((state, untilAt, weather) => advanceOperation(state, untilAt, 5, weather));
    this.tickMs = options.tickMs ?? tickMsFor(initial.clock.tempo, developmentAuthEnabled());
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

  attachPaused(): void {
    this.bindRealAnchor();
    this.lastTickRealMs = this.realNow();
    this.stopped = false;
    this.started = true;
    this.paused = true;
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
    if (this.timerHandle === null && !this.stopped) {
      const run = () => { void this.tickOnce(); };
      this.timerHandle = this.timers.setInterval(run, this.tickMs);
    }
  }

  private async produceStep(stored: OperationState, realNow: number, realStartedAt: number): Promise<OperationState> {
    let working = stored;
    const realGapMs = realNow - this.lastTickRealMs;
    if (realGapMs > this.maxCatchUpRealMs) {
      working = appendFact(working, {
        at: working.clock.now,
        type: 'break',
        sideId: null,
        payload: { reason: 'STALL', phase: 'END', realGapMs },
      });
    }
    const untilAt = operationalNowAt({
      startAt: working.clock.startAt,
      realStartedAt,
      realNow,
      tempo: working.clock.tempo,
      endAt: working.clock.endAt,
    });
    const sampler = this.prepare ? await this.prepare(working, untilAt) : undefined;
    return this.advance(working, untilAt, sampler);
  }

  async tickOnce(): Promise<void> {
    if (this.ticking || this.paused || this.stopped || this.operation.status === 'COMPLETED') return;
    this.ticking = true;
    const saved = this.operation;
    let savedOk = false;
    try {
      const realNow = this.realNow();
      const realGapMs = realNow - this.lastTickRealMs;
      const realStartedAt = realGapMs > this.maxCatchUpRealMs
        ? this.realStartedAt + realGapMs - this.maxCatchUpRealMs
        : this.realStartedAt;
      const beforeLen = saved.journal.length;
      const step = (stored: OperationState) => this.produceStep(stored, realNow, realStartedAt);
      const next = this.port.join
        ? await this.port.join(step)
        : await step(saved);
      if (!this.port.join) {
        const nextCount = this.tickCount + 1;
        const snapshot = nextCount % this.persistEveryTicks === 0 || next.status === 'COMPLETED';
        await this.port.commit({ state: next, newFacts: next.journal.slice(beforeLen), snapshot });
      }
      this.operation = next;
      this.realStartedAt = realStartedAt;
      this.lastTickRealMs = realNow;
      this.tickCount += 1;
      savedOk = true;
      this.onStep?.();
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
      if (!savedOk) this.operation = saved;
      this.onError?.(error);
    } finally {
      this.ticking = false;
    }
  }
}