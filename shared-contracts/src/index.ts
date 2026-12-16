/** TypeScript view of the versioned JSON wire contracts in ../schemas. */
export const VELA_CONTRACT_VERSION = "1.0.0" as const;

export type VelaContentType =
  | "MOVIE" | "SERIES" | "VARIETY" | "ANIME" | "SPORTS" | "SHORT_DRAMA";

export type VelaSourceKind = "M3U" | "XTREAM" | "CMS_JSON" | "UZ_JS" | "WEB";
export type VelaRouteProtocol = "HLS" | "DASH" | "MP4" | "MKV" | "TS" | "UNKNOWN";
export type VelaPlaybackStatus =
  | "IDLE" | "RESOLVING" | "PREPARING" | "BUFFERING" | "PLAYING"
  | "PAUSED" | "ENDED" | "ERROR" | "RELEASING";

/** UTC Unix epoch milliseconds. Kotlin counterpart: Long. */
export type VelaEpochMs = number;

export interface VelaSyncMetadata {
  schemaVersion: typeof VELA_CONTRACT_VERSION;
  updatedAtMs: VelaEpochMs;
  isDeleted: boolean;
}

export interface VelaRouteDocument {
  id: string;
  sourceId: string;
  label: string;
  url: string;
  protocol: VelaRouteProtocol;
  headers?: Record<string, string>;
  userAgent?: string;
  referer?: string;
  priority?: number;
  lastCheckedAtMs?: VelaEpochMs;
  lastKnownHealthy?: boolean;
}

export interface VelaMediaItemDocument {
  schemaVersion: typeof VELA_CONTRACT_VERSION;
  id: string;
  sourceContentId?: string;
  title: string;
  originalTitle?: string;
  year?: number;
  contentType: VelaContentType;
  description?: string;
  posterUrl?: string;
  backdropUrl?: string;
  durationMs?: number;
  genres?: string[];
  episodes?: Array<{
    id: string;
    title: string;
    seasonNumber?: number;
    episodeNumber?: number;
    durationMs?: number;
  }>;
  routes: VelaRouteDocument[];
  updatedAtMs: VelaEpochMs;
  metadata?: Record<string, string | number | boolean>;
}

export interface VelaLiveChannelDocument {
  schemaVersion: typeof VELA_CONTRACT_VERSION;
  id: string;
  name: string;
  groupId: string;
  tvgId?: string;
  logoUrl?: string;
  country?: string;
  language?: string;
  isFavorite?: boolean;
  sortOrder?: number;
  routes: VelaRouteDocument[];
  updatedAtMs: VelaEpochMs;
}

export interface VelaSourceConfigDocument {
  schemaVersion: typeof VELA_CONTRACT_VERSION;
  id: string;
  name: string;
  kind: VelaSourceKind;
  enabled: boolean;
  config: Record<string, string | number | boolean>;
  credentialRef?: string;
  createdAtMs: VelaEpochMs;
  updatedAtMs: VelaEpochMs;
  isDeleted: boolean;
}

export interface VelaFavoriteDocument extends VelaSyncMetadata {
  id: string;
  contentId: string;
  title: string;
  matchKey?: string;
  posterUrl?: string;
}

export interface VelaWatchHistoryDocument extends VelaSyncMetadata {
  id: string;
  /** Stable cross-source identity: normalizedTitle_year_episodeIndex. */
  matchKey: string;
  title: string;
  year: number;
  /** 0 for movies; 1-based for episodes. */
  episodeIndex: number;
  sourceId?: string;
  vodId?: string;
  positionMs: number;
  durationMs?: number;
  completed: boolean;
}

export type VelaPlaybackEventType =
  | "SESSION_CREATED" | "SOURCE_RESOLVING" | "PREPARING" | "BUFFERING"
  | "FIRST_FRAME_RENDERED" | "PLAYING" | "PAUSED" | "SEEKED"
  | "ROUTE_SWITCH_STARTED" | "ROUTE_SWITCHED" | "ERROR" | "ENDED" | "RELEASED";

export interface VelaPlaybackSessionEvent {
  schemaVersion: typeof VELA_CONTRACT_VERSION;
  eventId: string;
  sessionId: string;
  deviceId: string;
  sequence?: number;
  occurredAtMs: VelaEpochMs;
  type: VelaPlaybackEventType;
  status: VelaPlaybackStatus;
  contentId?: string;
  episodeId?: string;
  routeId?: string;
  engineId?: "MEDIA3" | "LIBMPV" | "MPV" | "HLS_PREVIEW" | "EXTERNAL";
  positionMs?: number;
  durationMs?: number;
  videoWidth?: number;
  videoHeight?: number;
  errorCode?: string;
  errorMessage?: string;
}

export interface VelaSyncEnvelope<T extends object = Record<string, unknown>> {
  schemaVersion: typeof VELA_CONTRACT_VERSION;
  messageId: string;
  deviceId: string;
  entityType: "FAVORITE" | "WATCH_HISTORY" | "SOURCE_CONFIG" | "PLAYBACK_SESSION";
  entityId: string;
  operation: "UPSERT" | "DELETE";
  /** UTC Unix epoch milliseconds; mirrors the entity's updatedAtMs. */
  updatedAtMs: VelaEpochMs;
  isDeleted: boolean;
  revision: number;
  payload: T | null;
}
