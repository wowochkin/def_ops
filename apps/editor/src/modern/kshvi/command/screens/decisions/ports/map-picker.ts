import type { DecisionGeometry, StaffAreaId } from '@def-ops/kshvi/command';
import type { CommandBus } from '../../../command-bus';

type ActiveRequest = {
  requestId: string;
  resolve: (value: DecisionGeometry | null) => void;
};

function defaultRequestId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function createMapPicker(
  bus: CommandBus,
  newRequestId: () => string = defaultRequestId,
): Readonly<{
  request(area: StaffAreaId, kind: DecisionGeometry['kind']): Promise<DecisionGeometry | null>;
  cancel(): void;
  dispose(): void;
}> {
  let active: ActiveRequest | null = null;
  let disposed = false;

  const finish = (requestId: string, value: DecisionGeometry | null) => {
    if (!active || active.requestId !== requestId) return;
    const req = active;
    active = null;
    req.resolve(value);
  };

  const cancelActive = () => {
    if (!active) return;
    const { requestId, resolve } = active;
    active = null;
    bus.send({ type: 'cancelPick', requestId });
    resolve(null);
  };

  const off = bus.on((m) => {
    if (disposed || !active) return;
    if (m.type === 'picked' && m.requestId === active.requestId) {
      finish(m.requestId, m.geometry);
    } else if (m.type === 'pickCancelled' && m.requestId === active.requestId) {
      finish(m.requestId, null);
    }
  });

  const request = (area: StaffAreaId, kind: DecisionGeometry['kind']): Promise<DecisionGeometry | null> => {
    if (disposed) return Promise.resolve(null);
    cancelActive();
    const requestId = newRequestId();
    return new Promise<DecisionGeometry | null>((resolve) => {
      active = { requestId, resolve };
      bus.send({ type: 'focusArea', area });
      bus.send({ type: 'pickOnMap', requestId, kind });
    });
  };

  const cancel = (): void => {
    if (disposed) return;
    cancelActive();
  };

  const dispose = (): void => {
    disposed = true;
    cancelActive();
    off();
  };

  return { request, cancel, dispose };
}