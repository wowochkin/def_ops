import type { DecisionCommand } from '@def-ops/kshvi/command';

export type DecisionQueue = Readonly<{
  submit(key: string, command: DecisionCommand): Promise<void>;
  pending(): number;
  idle(): Promise<void>;
}>;

export function createDecisionQueue(
  post: (command: DecisionCommand) => Promise<unknown>,
  onChange?: (pending: number) => void,
): DecisionQueue {
  const lanes = new Map<string, Promise<void>>();
  const tracked = new Set<Promise<void>>();
  let inFlight = 0;

  const bump = (delta: number) => {
    inFlight += delta;
    onChange?.(inFlight);
  };

  const submit = (key: string, command: DecisionCommand): Promise<void> => {
    const tail = lanes.get(key) ?? Promise.resolve();
    const step = tail.catch(() => {}).then(async () => {
      bump(1);
      try {
        let sent: Promise<unknown>;
        try {
          sent = post(command);
        } catch (err) {
          throw err;
        }
        void sent.catch(() => {});
        await sent;
      } finally {
        bump(-1);
      }
    });
    lanes.set(key, step.catch(() => {}));

    tracked.add(step);
    void step.catch(() => {}).finally(() => tracked.delete(step));
    return step;
  };

  return {
    submit,
    pending: () => inFlight,
    idle: () =>
      Promise.all([...tracked].map((p) => p.catch(() => {}))).then(() => undefined),
  };
}