import type {
  VelaEngineId,
  VelaMediaRoute,
  VelaPlaybackError,
  VelaPlaybackStatus,
  VelaVideoSize,
} from "./types";

export interface VelaPlayerCapabilities {
  supportedProtocols: string[];
  supportsHttpHeaders: boolean;
  supportsExternalSubtitles: boolean;
  supportsHardwareDecoding: boolean;
  supportsLivePlayback: boolean;
  supportsPlaybackSpeed: boolean;
}

export interface VelaPlayerSnapshot {
  status: VelaPlaybackStatus;
  engine: VelaEngineId;
  routeId?: string;
  positionMs: number;
  durationMs?: number;
  bufferedPositionMs?: number;
  videoSize?: VelaVideoSize;
  isLive: boolean;
  isActuallyRendering: boolean;
}

export interface VelaPlayerListener {
  onSnapshot(snapshot: VelaPlayerSnapshot): void;
  onFirstFrameRendered(sessionId: number, videoSize: VelaVideoSize): void;
  onError(sessionId: number, error: VelaPlaybackError): void;
  onEnded(sessionId: number): void;
}

/**
 * Implement separately in Windows (mpv) and Android (Media3/libmpv).
 * Implementations must ignore callbacks belonging to stale session IDs.
 */
export interface VelaPlayerContract {
  readonly engineId: VelaEngineId;
  readonly capabilities: VelaPlayerCapabilities;

  setListener(listener: VelaPlayerListener | null): void;
  prepare(sessionId: number, route: VelaMediaRoute, startPositionMs?: number): Promise<void>;
  play(sessionId: number): Promise<void>;
  pause(sessionId: number): Promise<void>;
  seekTo(sessionId: number, positionMs: number): Promise<void>;
  setVolume(sessionId: number, volume: number): Promise<void>;
  release(sessionId: number): Promise<void>;
  getSnapshot(): VelaPlayerSnapshot;
}
