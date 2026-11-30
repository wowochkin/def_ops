import { projectSide, type OperationState, type SideProjection } from '@def-ops/kshvi/command';

type Writer = (event: 'projection', data: SideProjection) => void;

function sideKey(sessionId: string, sideId: string): string {
  return `${sessionId}/${sideId}`;
}

export class CommandStreamHub {
  private readonly subscribers = new Map<string, Set<Writer>>();
  private readonly projections = new Map<string, Map<string, SideProjection>>();

  subscribe(
    sessionId: string,
    sideId: string,
    writer: Writer,
    current: OperationState,
    currentProjection?: SideProjection,
  ): () => void {
    const key = sideKey(sessionId, sideId);
    const bucket = this.subscribers.get(key) ?? new Set();
    bucket.add(writer);
    this.subscribers.set(key, bucket);
    try {
      writer('projection', currentProjection ?? projectSide(current, sideId));
    } catch {
      bucket.delete(writer);
      if (bucket.size === 0) this.subscribers.delete(key);
    }
    return () => {
      bucket.delete(writer);
      if (bucket.size === 0) this.subscribers.delete(key);
    };
  }

  publish(
    sessionId: string,
    state: OperationState,
    provided?: ReadonlyMap<string, SideProjection>,
  ): void {
    const sides = new Set<string>();
    for (const key of this.subscribers.keys()) {
      if (!key.startsWith(`${sessionId}/`)) continue;
      sides.add(key.slice(sessionId.length + 1));
    }
    const built = new Map<string, SideProjection>();
    for (const sideId of sides) {
      built.set(sideId, provided?.get(sideId) ?? projectSide(state, sideId));
    }
    this.projections.set(sessionId, built);
    for (const sideId of sides) {
      const key = sideKey(sessionId, sideId);
      const bucket = this.subscribers.get(key);
      if (!bucket) continue;
      const projection = built.get(sideId)!;
      for (const writer of [...bucket]) {
        try {
          writer('projection', projection);
        } catch {
          bucket.delete(writer);
          if (bucket.size === 0) this.subscribers.delete(key);
        }
      }
    }
  }

  unsubscribeAll(sessionId: string, sideId: string): void {
    this.subscribers.delete(sideKey(sessionId, sideId));
  }

  subscriberCount(sessionId: string, sideId: string): number {
    return this.subscribers.get(sideKey(sessionId, sideId))?.size ?? 0;
  }
}