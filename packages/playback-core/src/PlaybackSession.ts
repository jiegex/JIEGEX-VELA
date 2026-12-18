import type { VelaPlaybackStatus } from "../../vela-contract/src/types";

export interface PlaybackSessionSnapshot {
  id: number;
  status: VelaPlaybackStatus;
  startedAt: number;
  routeId?: string;
  engineId?: string;
}

export class PlaybackSession {
  private static nextId = 0;
  private current: PlaybackSessionSnapshot | null = null;

  begin(routeId?: string, engineId?: string): PlaybackSessionSnapshot {
    const session: PlaybackSessionSnapshot = {
      id: ++PlaybackSession.nextId,
      status: "RESOLVING",
      startedAt: Date.now(),
      routeId,
      engineId,
    };
    this.current = session;
    return { ...session };
  }

  isCurrent(sessionId: number): boolean {
    return this.current?.id === sessionId;
  }

  update(sessionId: number, status: VelaPlaybackStatus): boolean {
    if (!this.isCurrent(sessionId) || !this.current) return false;
    this.current = { ...this.current, status };
    return true;
  }

  setRoute(sessionId: number, routeId: string, engineId?: string): boolean {
    if (!this.isCurrent(sessionId) || !this.current) return false;
    this.current = { ...this.current, routeId, engineId };
    return true;
  }

  end(sessionId: number): boolean {
    if (!this.isCurrent(sessionId)) return false;
    this.current = null;
    return true;
  }

  getSnapshot(): PlaybackSessionSnapshot | null {
    return this.current ? { ...this.current } : null;
  }
}
