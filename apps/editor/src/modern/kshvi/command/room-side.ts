function sideKey(sessionId: string): string {
  return `def_ops.command.side:${sessionId}`;
}

export function readRoomSide(sessionId: string): string | null {
  try {
    return sessionStorage.getItem(sideKey(sessionId));
  } catch {
    return null;
  }
}

export function writeRoomSide(sessionId: string, sideId: string): void {
  try {
    sessionStorage.setItem(sideKey(sessionId), sideId);
  } catch { /* зеркало остаётся только в памяти текущего окна */ }
}