export type ProviderId = 'radiko' | 'rajiru';

export type EntryStatus = 'unheard' | 'listening' | 'listened' | 'archived';

export interface StationRecord {
  /** Composite key: `${provider}:${stationId}` */
  key: string;
  provider: ProviderId;
  stationId: string;
  name: string;
  areaId: string;
  areaName: string;
  logoUrl: string;
  homepageUrl: string;
  isFavorite: boolean;
}

export interface ProgramRecord {
  /** Composite key: `${provider}:${stationId}:${ft}` */
  id: string;
  provider: ProviderId;
  stationId: string;
  stationName: string;
  areaId?: string;
  areaName?: string;
  radikoProgramId?: string;
  radikoMasterId?: string;
  /** 14-digit YYYYMMDDHHmmss in JST */
  ft: string;
  /** 14-digit YYYYMMDDHHmmss in JST */
  to: string;
  /** Duration in seconds */
  durationSec: number;
  title: string;
  performer: string;
  description: string;
  info: string;
  imageUrl: string;
  programUrl: string;
  programInfoString?: string;
  tags: string[];
  /** ISO 8601 offset string */
  startAt: string;
  endAt: string;
  /** Timefree-30 expiration ISO 8601 offset string (+30 days from startAt) */
  expiresAt: string;
  fetchedAt: string;
}

export interface UserEntryRecord {
  programId: string;
  status: EntryStatus;
  isStarred: boolean;
  memo: string;
  userTags: string[];
  audioFilePath?: string;
  matchedKeyword: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SameDayPartSummary {
  broadcastDate: string;
  baseTitle: string;
  partNumber: number;
  totalParts: number;
  isSequential: boolean;
  missingParts: number[];
  label: string;
}

export interface ProgramWithEntry extends ProgramRecord {
  entry: UserEntryRecord | null;
  sameDayPart?: SameDayPartSummary;
}

export interface WatchKeywordRecord {
  id: number;
  keyword: string;
  provider: ProviderId | null;
  stationId: string | null;
  autoAdd: boolean;
  createdAt: string;
}

export type RadikoUrlMatch =
  | { kind: 'timefree'; stationId: string; ft: string }
  | { kind: 'live'; stationId: string }
  | { kind: 'other'; url: string };

export interface ProgramSearchFilter {
  query?: string;
  areaId?: string;
  stationId?: string;
  status?: EntryStatus | 'all';
  onlyStarred?: boolean;
  includeExpired?: boolean;
  retentionDays?: 7 | 30;
  limit?: number;
}

export interface WatchlistFilter {
  includeExpired?: boolean;
  statusFilter?: EntryStatus | 'active' | 'starred' | 'all';
  retentionDays?: 7 | 30;
}

export type FavoriteSeriesMatchMode = 'contains' | 'exact';

export interface BroadcastSlot {
  /** ISO weekday 1 (Monday) .. 7 (Sunday) in radiko broadcast day */
  weekday: number;
  /** Start time in radiko broadcast day (05:00 .. 28:59) */
  startTime: string;
}

export interface FavoriteSeriesRecord {
  /** Independent stable series ID (e.g. `series:<uuid>`; legacy `radiko:<stationId>:<title>` also supported) */
  key: string;
  provider: ProviderId;
  stationId: string;
  stationName: string;
  areaId: string;
  areaName: string;
  title: string;
  matchMode: FavoriteSeriesMatchMode;
  autoTrack: boolean;
  radikoMasterId?: string;
  slots?: BroadcastSlot[];
  trackBySlot?: boolean;
  createdAt: string;
}

export interface AddFavoriteSeriesInput {
  provider?: ProviderId;
  stationId: string;
  stationName?: string;
  areaId?: string;
  areaName?: string;
  title: string;
  matchMode?: FavoriteSeriesMatchMode;
  autoTrack?: boolean;
  radikoMasterId?: string;
  slots?: BroadcastSlot[];
  trackBySlot?: boolean;
  preserveRawTitle?: boolean;
}

export interface DbStats {
  stations: number;
  programs: number;
  entries: number;
  keywords: number;
  favoriteSeries: number;
  linkedAudioCount: number;
}

export interface UpsertEntryInput {
  programId: string;
  status: EntryStatus;
  isStarred: boolean;
  memo: string;
  userTags: string[];
  audioFilePath?: string;
  matchedKeyword?: string | null;
}

export interface AddKeywordInput {
  keyword: string;
  provider?: ProviderId | null;
  stationId?: string | null;
  autoAdd?: boolean;
}

export interface BulkImportProgress {
  phase: 'running' | 'completed' | 'cancelled' | 'error';
  totalSteps: number;
  completedSteps: number;
  currentLabel: string;
  importedPrograms: number;
  autoAddedEntries: number;
  errorMessage?: string;
}

export interface BackupPayload {
  version: 1;
  exportedAt: string;
  stations: StationRecord[];
  programs: ProgramRecord[];
  entries: UserEntryRecord[];
  keywords: WatchKeywordRecord[];
  favoriteSeries?: FavoriteSeriesRecord[];
}
