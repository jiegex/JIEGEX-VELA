/**
 * Shared, platform-neutral VELA media and source types.
 * Keep this package free of browser, Android, Tauri and player-engine APIs.
 */

export type VelaContentType =
  | "MOVIE"
  | "SERIES"
  | "VARIETY"
  | "ANIME"
  | "SPORTS"
  | "LIVE"
  | "SHORT_DRAMA";

export type VelaStreamProtocol =
  | "HLS"
  | "DASH"
  | "MP4"
  | "MKV"
  | "TS"
  | "UNKNOWN";

export type VelaEngineId = "MEDIA3" | "LIBMPV" | "MPV" | "HLS_PREVIEW" | "EXTERNAL";

export interface VelaEpisode {
  id: string;
  title: string;
  seasonNumber?: number;
  episodeNumber?: number;
  durationMs?: number;
  routes: VelaMediaRoute[];
}

export interface VelaMediaRoute {
  id: string;
  sourceId: string;
  label: string;
  url: string;
  protocol: VelaStreamProtocol;
  headers?: Record<string, string>;
  userAgent?: string;
  referer?: string;
  priority?: number;
  lastCheckedAt?: number;
  lastKnownHealthy?: boolean;
}

export interface VelaMediaSource {
  id: string;
  contentId?: string;
  title: string;
  originalTitle?: string;
  year?: number;
  contentType: VelaContentType;
  posterUrl?: string;
  backdropUrl?: string;
  description?: string;
  durationMs?: number;
  episodes?: VelaEpisode[];
  routes: VelaMediaRoute[];
  metadata?: Record<string, string | number | boolean>;
}

export interface VelaPlaybackItem {
  id: string;
  media: VelaMediaSource;
  episodeId?: string;
  routeId?: string;
  startPositionMs?: number;
}

export interface VelaPlaybackQueue {
  id: string;
  items: VelaPlaybackItem[];
  currentIndex: number;
  autoplay: boolean;
}

export type VelaPlaybackStatus =
  | "IDLE"
  | "RESOLVING"
  | "PREPARING"
  | "BUFFERING"
  | "PLAYING"
  | "PAUSED"
  | "ENDED"
  | "ERROR"
  | "RELEASING";

export interface VelaVideoSize {
  width: number;
  height: number;
}

export interface VelaPlaybackError {
  code: string;
  message: string;
  recoverable: boolean;
  engine?: VelaEngineId;
  routeId?: string;
  cause?: unknown;
}
