import type { CommandMode } from '@def-ops/kshvi/command';

export type RoomPresenceSink = Readonly<{
  mode(sessionId: string): CommandMode | null | Promise<CommandMode | null>;
  emit(sessionId: string, sideId: string, state: 'DISCONNECTED' | 'RECONNECTED'): void | Promise<void>;
}>;

function sideKey(sessionId: string, sideId: string): string {
  return `${sessionId}/${sideId}`;
}

export class RoomPresence {
  private readonly connections = new Map<string, Set<string>>();
  private readonly wasDisconnected = new Set<string>();

  constructor(private readonly sink?: RoomPresenceSink) {}

  async connect(sessionId: string, sideId: string, roomId: string): Promise<void> {
    const key = sideKey(sessionId, sideId);
    const bucket = this.connections.get(key) ?? new Set();
    const hadConnection = bucket.size > 0;
    bucket.add(roomId);
    this.connections.set(key, bucket);
    if (!hadConnection && this.wasDisconnected.has(key)) {
      this.wasDisconnected.delete(key);
      await this.emitIfTeam(sessionId, sideId, 'RECONNECTED');
    }
  }

  async disconnect(sessionId: string, sideId: string, roomId: string): Promise<void> {
    const key = sideKey(sessionId, sideId);
    const bucket = this.connections.get(key);
    if (!bucket) return;
    bucket.delete(roomId);
    if (bucket.size === 0) {
      this.connections.delete(key);
      this.wasDisconnected.add(key);
      await this.emitIfTeam(sessionId, sideId, 'DISCONNECTED');
    }
  }

  connected(sessionId: string, sideId: string): boolean {
    return (this.connections.get(sideKey(sessionId, sideId))?.size ?? 0) > 0;
  }

  private async emitIfTeam(sessionId: string, sideId: string, state: 'DISCONNECTED' | 'RECONNECTED'): Promise<void> {
    if (!this.sink) return;
    const mode = await Promise.resolve(this.sink.mode(sessionId));
    if (mode !== 'TEAM_VS_TEAM') return;
    await this.sink.emit(sessionId, sideId, state);
  }
}