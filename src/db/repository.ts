import {
  compareRadikoAreaIds,
  getRadikoAreaName,
  matchesRadikoAreaFilter,
} from '../providers/radiko/areas';
import {
  DEFAULT_COPY_TEMPLATE,
  formatProgramCopyText,
  type FormatProgramCopyOptions,
} from '../shared/programFormatter';
import {
  computeExpiresAtIso,
  ensureTemporal,
  formatZonedToIsoOffset,
  TOKYO_TZ,
} from '../shared/temporal';
import {
  buildSameDayPartMap,
  evaluateFavoriteSeriesMatch,
  extractBroadcastSlotFromFt,
  extractPartInfo,
  formatBroadcastSlotJa,
  isDirectFavoriteSeriesMatch,
  matchesFavoriteSeries,
  mergeBroadcastSlots,
  normalizeTitleForSeries,
  stripPartSuffix,
} from '../shared/seriesMatcher';
import type {
  AddFavoriteSeriesInput,
  AddKeywordInput,
  BackupPayload,
  BroadcastSlot,
  DbStats,
  FavoriteSeriesMatchMode,
  FavoriteSeriesRecord,
  ProgramRecord,
  ProgramSearchFilter,
  ProgramWithEntry,
  ProviderId,
  StationRecord,
  UpsertEntryInput,
  UserEntryRecord,
  WatchKeywordRecord,
  WatchlistFilter,
} from '../shared/types';
import {
  requestToPromise,
  STORE_FAVORITE_SERIES,
  STORE_PROGRAMS,
  STORE_STATIONS,
  STORE_USER_ENTRIES,
  STORE_WATCH_KEYWORDS,
  transactionDone,
} from './indexedDb';

export {
  buildSameDayPartMap,
  evaluateFavoriteSeriesMatch,
  extractBroadcastSlotFromFt,
  extractPartInfo,
  formatBroadcastSlotJa,
  isDirectFavoriteSeriesMatch,
  matchesFavoriteSeries,
  mergeBroadcastSlots,
  stripPartSuffix,
};

function normalizeSearchText(text: string): string {
  return text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function generateFavoriteSeriesKey(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `series:${globalThis.crypto.randomUUID()}`;
  }
  return `series:${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function buildFavoriteSeriesKey(
  provider: ProviderId,
  stationId: string,
  title: string,
): string {
  return `${provider}:${stationId}:${title.trim()}`;
}

function nowIso(): string {
  return formatZonedToIsoOffset(globalThis.Temporal.Now.zonedDateTimeISO(TOKYO_TZ));
}

function getEffectiveExpiresAt(program: ProgramRecord, retentionDays: 7 | 30 = 30): string {
  if (retentionDays === 30 || !/^\d{14}$/.test(program.ft)) {
    return program.expiresAt;
  }
  const sevenDayExpiry = computeExpiresAtIso(program.ft, retentionDays);
  return sevenDayExpiry < program.expiresAt ? sevenDayExpiry : program.expiresAt;
}

const DEFAULT_FORMAT_OPTIONS: FormatProgramCopyOptions = {
  template: DEFAULT_COPY_TEMPLATE,
  sanitizeForFilename: false,
};

function enrichProgramRecord(
  program: ProgramRecord,
  stationMap: Map<string, StationRecord>,
  formatOptions: FormatProgramCopyOptions = DEFAULT_FORMAT_OPTIONS,
): ProgramRecord {
  const st = stationMap.get(program.stationId);
  const areaId = program.areaId || st?.areaId || '';
  const areaName =
    program.areaName || (areaId ? getRadikoAreaName(areaId, st?.areaName) : '');
  const programInfoString =
    program.programInfoString && program.programInfoString.trim()
      ? program.programInfoString
      : formatProgramCopyText(program, formatOptions);

  return {
    ...program,
    areaId,
    areaName,
    programInfoString,
  };
}

function enrichEntryRecord(entry: UserEntryRecord | undefined): UserEntryRecord | null {
  if (!entry) return null;
  return {
    ...entry,
    audioFilePath: entry.audioFilePath ?? '',
  };
}

export class ExtensionRepository {
  constructor(private readonly db: IDBDatabase) {}

  close(): void {
    this.db.close();
  }

  async upsertStations(stations: StationRecord[]): Promise<void> {
    if (stations.length === 0) return;
    const tx = this.db.transaction(STORE_STATIONS, 'readwrite');
    const store = tx.objectStore(STORE_STATIONS);

    for (const s of stations) {
      const existing = (await requestToPromise(store.get(s.key))) as StationRecord | undefined;
      await requestToPromise(
        store.put({
          ...s,
          isFavorite: existing ? existing.isFavorite : s.isFavorite,
        }),
      );
    }

    await transactionDone(tx);
  }

  async listStations(areaId?: string): Promise<StationRecord[]> {
    const tx = this.db.transaction(STORE_STATIONS, 'readonly');
    const all = (await requestToPromise(
      tx.objectStore(STORE_STATIONS).getAll(),
    )) as StationRecord[];
    await transactionDone(tx);

    const filtered = (areaId ? all.filter((s) => s.areaId === areaId) : all).map((s) => ({
      ...s,
      areaName: getRadikoAreaName(s.areaId, s.areaName),
    }));
    return filtered.sort((a, b) => {
      if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
      const areaCmp = compareRadikoAreaIds(a.areaId, b.areaId);
      if (areaCmp !== 0) return areaCmp;
      return a.name.localeCompare(b.name, 'ja');
    });
  }

  async toggleFavoriteStation(provider: ProviderId, stationId: string): Promise<StationRecord[]> {
    const key = `${provider}:${stationId}`;
    const tx = this.db.transaction(STORE_STATIONS, 'readwrite');
    const store = tx.objectStore(STORE_STATIONS);
    const existing = (await requestToPromise(store.get(key))) as StationRecord | undefined;
    if (existing) {
      await requestToPromise(store.put({ ...existing, isFavorite: !existing.isFavorite }));
    }
    await transactionDone(tx);
    return this.listStations();
  }

  async upsertPrograms(
    programs: ProgramRecord[],
    retentionDays: 7 | 30 = 30,
    formatOptions: FormatProgramCopyOptions = DEFAULT_FORMAT_OPTIONS,
  ): Promise<{ savedCount: number; autoAddedCount: number }> {
    if (programs.length === 0) return { savedCount: 0, autoAddedCount: 0 };
    await ensureTemporal();

    const tx = this.db.transaction([STORE_PROGRAMS, STORE_STATIONS], 'readwrite');
    const stations = (await requestToPromise(
      tx.objectStore(STORE_STATIONS).getAll(),
    )) as StationRecord[];
    const stationMap = new Map<string, StationRecord>();
    for (const s of stations) {
      stationMap.set(s.stationId, s);
    }

    const store = tx.objectStore(STORE_PROGRAMS);
    const enrichedList: ProgramRecord[] = [];
    for (const p of programs) {
      const enriched = enrichProgramRecord(p, stationMap, formatOptions);
      enrichedList.push(enriched);
      await requestToPromise(store.put(enriched));
    }
    await transactionDone(tx);

    const autoAddedCount = await this.applyKeywordsToPrograms(enrichedList, retentionDays);
    return { savedCount: enrichedList.length, autoAddedCount };
  }

  async getProgramWithEntry(
    programId: string,
    formatOptions: FormatProgramCopyOptions = DEFAULT_FORMAT_OPTIONS,
  ): Promise<ProgramWithEntry | null> {
    await ensureTemporal();
    const tx = this.db.transaction(
      [STORE_PROGRAMS, STORE_USER_ENTRIES, STORE_STATIONS],
      'readonly',
    );
    const progStore = tx.objectStore(STORE_PROGRAMS);
    const [program, entry, stations] = await Promise.all([
      requestToPromise(progStore.get(programId)) as Promise<ProgramRecord | undefined>,
      requestToPromise(tx.objectStore(STORE_USER_ENTRIES).get(programId)) as Promise<
        UserEntryRecord | undefined
      >,
      requestToPromise(tx.objectStore(STORE_STATIONS).getAll()) as Promise<StationRecord[]>,
    ]);
    let sameDayPart: ProgramWithEntry['sameDayPart'];
    if (program) {
      const stationPrograms = (await requestToPromise(
        progStore.index('stationId').getAll(program.stationId),
      )) as ProgramRecord[];
      sameDayPart = buildSameDayPartMap(stationPrograms).get(program.id);
    }
    await transactionDone(tx);
    if (!program) return null;

    const stationMap = new Map<string, StationRecord>();
    for (const s of stations) {
      stationMap.set(s.stationId, s);
    }
    return {
      ...enrichProgramRecord(program, stationMap, formatOptions),
      entry: enrichEntryRecord(entry),
      sameDayPart,
    };
  }

  async searchPrograms(
    filter: ProgramSearchFilter = {},
    formatOptions: FormatProgramCopyOptions = DEFAULT_FORMAT_OPTIONS,
  ): Promise<ProgramWithEntry[]> {
    await ensureTemporal();
    const now = nowIso();
    const tx = this.db.transaction(
      [STORE_PROGRAMS, STORE_USER_ENTRIES, STORE_STATIONS],
      'readonly',
    );
    const [programs, entries, stations] = await Promise.all([
      requestToPromise(tx.objectStore(STORE_PROGRAMS).getAll()) as Promise<ProgramRecord[]>,
      requestToPromise(tx.objectStore(STORE_USER_ENTRIES).getAll()) as Promise<UserEntryRecord[]>,
      requestToPromise(tx.objectStore(STORE_STATIONS).getAll()) as Promise<StationRecord[]>,
    ]);
    await transactionDone(tx);

    const entryMap = new Map<string, UserEntryRecord>();
    for (const e of entries) {
      entryMap.set(e.programId, e);
    }

    const stationMap = new Map<string, StationRecord>();
    for (const s of stations) {
      stationMap.set(s.stationId, s);
    }

    const partMap = buildSameDayPartMap(programs);
    const q = normalizeSearchText(filter.query ?? '');
    const limit = Math.max(1, Math.min(500, filter.limit ?? 150));
    const retentionDays = filter.retentionDays ?? 30;

    const matched: ProgramWithEntry[] = [];
    for (const rawProgram of programs) {
      const p = enrichProgramRecord(rawProgram, stationMap, formatOptions);
      if (filter.areaId) {
        if (!matchesRadikoAreaFilter(p.areaId ?? '', filter.areaId)) continue;
      }
      if (filter.stationId && p.stationId !== filter.stationId) continue;
      if (filter.includeExpired === false && getEffectiveExpiresAt(p, retentionDays) <= now) continue;

      const entry = enrichEntryRecord(entryMap.get(p.id));
      if (filter.onlyStarred && !entry?.isStarred) continue;
      if (filter.status && filter.status !== 'all') {
        if (!entry || entry.status !== filter.status) continue;
      }

      if (q) {
        const haystack = normalizeSearchText(
          [
            p.title,
            p.performer,
            p.description,
            p.info,
            p.programInfoString ?? '',
            p.tags.join(' '),
            entry?.memo ?? '',
            entry?.audioFilePath ?? '',
            entry?.userTags.join(' ') ?? '',
          ].join('\n'),
        );
        if (!haystack.includes(q)) continue;
      }

      matched.push({ ...p, entry, sameDayPart: partMap.get(p.id) });
    }

    matched.sort((a, b) => b.startAt.localeCompare(a.startAt));
    return matched.slice(0, limit);
  }

  async listWatchlist(
    filter: WatchlistFilter = {},
    formatOptions: FormatProgramCopyOptions = DEFAULT_FORMAT_OPTIONS,
  ): Promise<ProgramWithEntry[]> {
    await ensureTemporal();
    const now = nowIso();
    const tx = this.db.transaction(
      [STORE_PROGRAMS, STORE_USER_ENTRIES, STORE_STATIONS],
      'readonly',
    );
    const [programs, entries, stations] = await Promise.all([
      requestToPromise(tx.objectStore(STORE_PROGRAMS).getAll()) as Promise<ProgramRecord[]>,
      requestToPromise(tx.objectStore(STORE_USER_ENTRIES).getAll()) as Promise<UserEntryRecord[]>,
      requestToPromise(tx.objectStore(STORE_STATIONS).getAll()) as Promise<StationRecord[]>,
    ]);
    await transactionDone(tx);

    const stationMap = new Map<string, StationRecord>();
    for (const s of stations) {
      stationMap.set(s.stationId, s);
    }

    const partMap = buildSameDayPartMap(programs);
    const programMap = new Map<string, ProgramRecord>();
    for (const p of programs) {
      programMap.set(p.id, enrichProgramRecord(p, stationMap, formatOptions));
    }

    const statusFilter = filter.statusFilter ?? 'active';
    const retentionDays = filter.retentionDays ?? 30;
    const result: ProgramWithEntry[] = [];

    for (const rawEntry of entries) {
      const entry = enrichEntryRecord(rawEntry)!;
      const p = programMap.get(entry.programId);
      if (!p) continue;

      if (statusFilter === 'active') {
        if (entry.status !== 'unheard' && entry.status !== 'listening') continue;
      } else if (statusFilter === 'starred') {
        if (!entry.isStarred) continue;
      } else if (statusFilter !== 'all') {
        if (entry.status !== statusFilter) continue;
      }

      if (!filter.includeExpired && getEffectiveExpiresAt(p, retentionDays) <= now) continue;
      result.push({ ...p, entry, sameDayPart: partMap.get(p.id) });
    }

    result.sort((a, b) =>
      getEffectiveExpiresAt(a, retentionDays).localeCompare(getEffectiveExpiresAt(b, retentionDays)),
    );
    return result;
  }

  async upsertUserEntry(input: UpsertEntryInput): Promise<ProgramWithEntry | null> {
    await ensureTemporal();
    const ts = nowIso();
    const tx = this.db.transaction(STORE_USER_ENTRIES, 'readwrite');
    const store = tx.objectStore(STORE_USER_ENTRIES);
    const existing = (await requestToPromise(store.get(input.programId))) as
      | UserEntryRecord
      | undefined;

    const record: UserEntryRecord = {
      programId: input.programId,
      status: input.status,
      isStarred: input.isStarred,
      memo: input.memo,
      userTags: input.userTags,
      audioFilePath:
        input.audioFilePath !== undefined
          ? input.audioFilePath.trim()
          : (existing?.audioFilePath ?? ''),
      matchedKeyword: input.matchedKeyword ?? existing?.matchedKeyword ?? null,
      createdAt: existing?.createdAt ?? ts,
      updatedAt: ts,
    };

    await requestToPromise(store.put(record));
    await transactionDone(tx);
    return this.getProgramWithEntry(input.programId);
  }

  async updateAudioFilePath(
    programId: string,
    audioFilePath: string,
  ): Promise<ProgramWithEntry | null> {
    await ensureTemporal();
    const ts = nowIso();
    const tx = this.db.transaction(STORE_USER_ENTRIES, 'readwrite');
    const store = tx.objectStore(STORE_USER_ENTRIES);
    const existing = (await requestToPromise(store.get(programId))) as
      | UserEntryRecord
      | undefined;

    const record: UserEntryRecord = existing
      ? {
          ...existing,
          audioFilePath: audioFilePath.trim(),
          updatedAt: ts,
        }
      : {
          programId,
          status: 'archived',
          isStarred: false,
          memo: '',
          userTags: [],
          audioFilePath: audioFilePath.trim(),
          matchedKeyword: null,
          createdAt: ts,
          updatedAt: ts,
        };

    await requestToPromise(store.put(record));
    await transactionDone(tx);
    return this.getProgramWithEntry(programId);
  }

  async regenerateProgramInfoStrings(formatOptions: FormatProgramCopyOptions): Promise<number> {
    const tx = this.db.transaction([STORE_PROGRAMS, STORE_STATIONS], 'readwrite');
    const [programs, stations] = await Promise.all([
      requestToPromise(tx.objectStore(STORE_PROGRAMS).getAll()) as Promise<ProgramRecord[]>,
      requestToPromise(tx.objectStore(STORE_STATIONS).getAll()) as Promise<StationRecord[]>,
    ]);
    const stationMap = new Map<string, StationRecord>();
    for (const s of stations) {
      stationMap.set(s.stationId, s);
    }

    const store = tx.objectStore(STORE_PROGRAMS);
    let updated = 0;
    for (const p of programs) {
      const nextStr = formatProgramCopyText(p, formatOptions);
      const st = stationMap.get(p.stationId);
      const areaId = p.areaId || st?.areaId || '';
      const areaName =
        p.areaName || (areaId ? getRadikoAreaName(areaId, st?.areaName) : '');
      await requestToPromise(
        store.put({
          ...p,
          areaId,
          areaName,
          programInfoString: nextStr,
        }),
      );
      updated += 1;
    }
    await transactionDone(tx);
    return updated;
  }

  async deleteUserEntry(programId: string): Promise<void> {
    const tx = this.db.transaction(STORE_USER_ENTRIES, 'readwrite');
    await requestToPromise(tx.objectStore(STORE_USER_ENTRIES).delete(programId));
    await transactionDone(tx);
  }

  async listKeywords(): Promise<WatchKeywordRecord[]> {
    const tx = this.db.transaction(STORE_WATCH_KEYWORDS, 'readonly');
    const all = (await requestToPromise(
      tx.objectStore(STORE_WATCH_KEYWORDS).getAll(),
    )) as WatchKeywordRecord[];
    await transactionDone(tx);
    return all.sort((a, b) => b.id - a.id);
  }

  async addKeyword(
    input: AddKeywordInput,
    retentionDays: 7 | 30 = 30,
  ): Promise<{ keyword: WatchKeywordRecord; autoAddedCount: number }> {
    await ensureTemporal();
    const trimmed = input.keyword.trim();
    if (!trimmed) {
      throw new Error('Keyword must not be empty');
    }

    const ts = nowIso();
    const recordWithoutId: Omit<WatchKeywordRecord, 'id'> = {
      keyword: trimmed,
      provider: input.provider ?? null,
      stationId: input.stationId ?? null,
      autoAdd: input.autoAdd !== false,
      createdAt: ts,
    };

    const tx = this.db.transaction(STORE_WATCH_KEYWORDS, 'readwrite');
    const id = (await requestToPromise(
      tx.objectStore(STORE_WATCH_KEYWORDS).add(recordWithoutId),
    )) as number;
    await transactionDone(tx);

    const created: WatchKeywordRecord = { id, ...recordWithoutId };
    const autoAddedCount = created.autoAdd
      ? await this.applyKeywordsToExistingPrograms(retentionDays)
      : 0;
    return { keyword: created, autoAddedCount };
  }

  async deleteKeyword(id: number): Promise<void> {
    const tx = this.db.transaction(STORE_WATCH_KEYWORDS, 'readwrite');
    await requestToPromise(tx.objectStore(STORE_WATCH_KEYWORDS).delete(id));
    await transactionDone(tx);
  }

  async listFavoriteSeries(): Promise<FavoriteSeriesRecord[]> {
    const tx = this.db.transaction(STORE_FAVORITE_SERIES, 'readonly');
    const all = (await requestToPromise(
      tx.objectStore(STORE_FAVORITE_SERIES).getAll(),
    )) as FavoriteSeriesRecord[];
    await transactionDone(tx);
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async upsertFavoriteSeries(
    input: AddFavoriteSeriesInput,
    retentionDays: 7 | 30 = 30,
  ): Promise<{ series: FavoriteSeriesRecord; autoAddedCount: number }> {
    await ensureTemporal();
    const rawTitle = input.title.trim();
    const cleanedTitle = input.preserveRawTitle ? rawTitle : stripPartSuffix(rawTitle);
    const titleToStore = cleanedTitle || rawTitle;
    if (!titleToStore) {
      throw new Error('番組名を入力してください');
    }

    const provider: ProviderId = input.provider ?? 'radiko';
    const tx = this.db.transaction(
      [STORE_FAVORITE_SERIES, STORE_STATIONS, STORE_PROGRAMS],
      'readwrite',
    );
    const stStore = tx.objectStore(STORE_STATIONS);
    const favStore = tx.objectStore(STORE_FAVORITE_SERIES);
    const prStore = tx.objectStore(STORE_PROGRAMS);

    const [station, allSeries, allPrograms] = await Promise.all([
      requestToPromise(stStore.get(`${provider}:${input.stationId}`)) as Promise<
        StationRecord | undefined
      >,
      requestToPromise(favStore.getAll()) as Promise<FavoriteSeriesRecord[]>,
      requestToPromise(prStore.getAll()) as Promise<ProgramRecord[]>,
    ]);

    const normNewTitle = normalizeTitleForSeries(stripPartSuffix(titleToStore));
    const inputMasterId = input.radikoMasterId?.trim() || undefined;
    const existing = allSeries.find((s) => {
      if (s.provider !== provider || s.stationId !== input.stationId) return false;
      if (inputMasterId && s.radikoMasterId && s.radikoMasterId.trim() === inputMasterId) {
        return true;
      }
      return normalizeTitleForSeries(stripPartSuffix(s.title)) === normNewTitle;
    });

    const key = existing?.key ?? generateFavoriteSeriesKey();
    const matchMode = input.matchMode ?? existing?.matchMode ?? 'contains';
    let resolvedMasterId = inputMasterId || existing?.radikoMasterId || undefined;

    const candidateForSlotScan: Pick<
      FavoriteSeriesRecord,
      'provider' | 'stationId' | 'title' | 'matchMode' | 'radikoMasterId' | 'slots' | 'trackBySlot'
    > = {
      provider,
      stationId: input.stationId,
      title: titleToStore,
      matchMode,
      radikoMasterId: resolvedMasterId,
      slots: [],
      trackBySlot: false,
    };

    const scannedSlots: BroadcastSlot[] = [];
    for (const p of allPrograms) {
      if (isDirectFavoriteSeriesMatch(p, candidateForSlotScan)) {
        const slot = extractBroadcastSlotFromFt(p.ft);
        if (slot) scannedSlots.push(slot);
        if (!resolvedMasterId && p.radikoMasterId?.trim()) {
          resolvedMasterId = p.radikoMasterId.trim();
        }
      }
    }

    const mergedSlots = mergeBroadcastSlots(existing?.slots, [
      ...(input.slots ?? []),
      ...scannedSlots,
    ]);

    const areaId = input.areaId || station?.areaId || existing?.areaId || '';
    const areaName =
      input.areaName ||
      (areaId ? getRadikoAreaName(areaId, station?.areaName) : existing?.areaName || '');

    const record: FavoriteSeriesRecord = {
      key,
      provider,
      stationId: input.stationId,
      stationName: input.stationName || station?.name || existing?.stationName || input.stationId,
      areaId,
      areaName,
      title: titleToStore,
      matchMode,
      autoTrack: input.autoTrack !== undefined ? input.autoTrack : (existing?.autoTrack ?? true),
      radikoMasterId: resolvedMasterId,
      slots: mergedSlots,
      trackBySlot: input.trackBySlot ?? existing?.trackBySlot ?? false,
      createdAt: existing?.createdAt ?? nowIso(),
    };

    await requestToPromise(favStore.put(record));
    await transactionDone(tx);

    const autoAddedCount = record.autoTrack
      ? await this.applyKeywordsToExistingPrograms(retentionDays)
      : 0;
    return { series: record, autoAddedCount };
  }

  async updateFavoriteSeries(
    key: string,
    patch: {
      title?: string;
      autoTrack?: boolean;
      matchMode?: FavoriteSeriesMatchMode;
      trackBySlot?: boolean;
      slots?: BroadcastSlot[];
    },
    retentionDays: 7 | 30 = 30,
  ): Promise<FavoriteSeriesRecord[]> {
    const tx = this.db.transaction(STORE_FAVORITE_SERIES, 'readwrite');
    const store = tx.objectStore(STORE_FAVORITE_SERIES);
    const existing = (await requestToPromise(store.get(key))) as FavoriteSeriesRecord | undefined;
    if (existing) {
      const nextTitle =
        patch.title !== undefined && patch.title.trim() ? patch.title.trim() : existing.title;
      await requestToPromise(
        store.put({
          ...existing,
          title: nextTitle,
          autoTrack: patch.autoTrack !== undefined ? patch.autoTrack : existing.autoTrack,
          matchMode: patch.matchMode !== undefined ? patch.matchMode : existing.matchMode,
          trackBySlot: patch.trackBySlot !== undefined ? patch.trackBySlot : existing.trackBySlot,
          slots: patch.slots !== undefined ? mergeBroadcastSlots([], patch.slots) : existing.slots,
        }),
      );
    }
    await transactionDone(tx);
    if (patch.autoTrack || patch.trackBySlot || patch.title !== undefined) {
      await this.applyKeywordsToExistingPrograms(retentionDays);
    }
    return this.listFavoriteSeries();
  }

  async deleteFavoriteSeries(key: string): Promise<void> {
    const tx = this.db.transaction(STORE_FAVORITE_SERIES, 'readwrite');
    await requestToPromise(tx.objectStore(STORE_FAVORITE_SERIES).delete(key));
    await transactionDone(tx);
  }

  async countEpisodesForSeries(
    seriesList: FavoriteSeriesRecord[],
  ): Promise<Record<string, number>> {
    if (seriesList.length === 0) return {};
    const tx = this.db.transaction(STORE_PROGRAMS, 'readonly');
    const programs = (await requestToPromise(
      tx.objectStore(STORE_PROGRAMS).getAll(),
    )) as ProgramRecord[];
    await transactionDone(tx);

    const counts: Record<string, number> = {};
    for (const series of seriesList) {
      let count = 0;
      for (const p of programs) {
        if (matchesFavoriteSeries(p, series)) count += 1;
      }
      counts[series.key] = count;
    }
    return counts;
  }

  async applyKeywordsToExistingPrograms(retentionDays: 7 | 30 = 30): Promise<number> {
    await ensureTemporal();
    const now = nowIso();
    const tx = this.db.transaction(STORE_PROGRAMS, 'readonly');
    const programs = (await requestToPromise(
      tx.objectStore(STORE_PROGRAMS).getAll(),
    )) as ProgramRecord[];
    await transactionDone(tx);

    const activePrograms = programs.filter((p) => getEffectiveExpiresAt(p, retentionDays) > now);
    return this.applyKeywordsToPrograms(activePrograms, retentionDays);
  }

  private async applyKeywordsToPrograms(
    programs: ProgramRecord[],
    retentionDays: 7 | 30 = 30,
  ): Promise<number> {
    const [keywordsAll, seriesAll] = await Promise.all([
      this.listKeywords(),
      this.listFavoriteSeries(),
    ]);
    const keywords = keywordsAll.filter((k) => k.autoAdd);
    const trackedSeries = seriesAll.filter((s) => s.autoTrack);

    if ((keywords.length === 0 && trackedSeries.length === 0) || programs.length === 0) {
      return 0;
    }

    await ensureTemporal();
    const now = nowIso();

    const readTx = this.db.transaction(STORE_USER_ENTRIES, 'readonly');
    const existingEntries = (await requestToPromise(
      readTx.objectStore(STORE_USER_ENTRIES).getAll(),
    )) as UserEntryRecord[];
    await transactionDone(readTx);

    const existingIds = new Set(existingEntries.map((e) => e.programId));
    const toInsert: UserEntryRecord[] = [];
    const seriesUpdates = new Map<string, FavoriteSeriesRecord>();

    for (const p of programs) {
      let directSeries: FavoriteSeriesRecord | undefined;
      let slotOnlySeries: FavoriteSeriesRecord | undefined;

      for (const s of trackedSeries) {
        const res = evaluateFavoriteSeriesMatch(p, s);
        if (!res.matched) continue;
        if (res.reason === 'master_id' || res.reason === 'title') {
          if (!directSeries) directSeries = s;
          const base = seriesUpdates.get(s.key) ?? s;
          const pSlot = extractBroadcastSlotFromFt(p.ft);
          const mergedSlots = pSlot ? mergeBroadcastSlots(base.slots, [pSlot]) : (base.slots ?? []);
          const nextMasterId = base.radikoMasterId || p.radikoMasterId?.trim() || undefined;
          const slotsChanged = mergedSlots.length !== (base.slots?.length ?? 0);
          const masterChanged = nextMasterId !== base.radikoMasterId;
          if (slotsChanged || masterChanged) {
            seriesUpdates.set(s.key, {
              ...base,
              slots: mergedSlots,
              radikoMasterId: nextMasterId,
            });
          }
        } else if (res.reason === 'slot_only' && !slotOnlySeries) {
          slotOnlySeries = s;
        }
      }

      if (existingIds.has(p.id)) continue;
      if (getEffectiveExpiresAt(p, retentionDays) <= now) continue;

      let matchedLabel: string | null = directSeries
        ? `★${directSeries.title}`
        : slotOnlySeries
          ? `枠一致(改題/特番?): ${slotOnlySeries.title}`
          : null;

      if (!matchedLabel && keywords.length > 0) {
        const haystack = `${p.title}\n${p.performer}\n${p.description}\n${p.info}\n${p.tags.join(' ')}`.toLowerCase();
        const matchedKw = keywords.find((kw) => {
          if (kw.provider && kw.provider !== p.provider) return false;
          if (kw.stationId && kw.stationId !== p.stationId) return false;
          return haystack.includes(kw.keyword.toLowerCase());
        });
        if (matchedKw) {
          matchedLabel = matchedKw.keyword;
        }
      }

      if (matchedLabel) {
        existingIds.add(p.id);
        toInsert.push({
          programId: p.id,
          status: 'unheard',
          isStarred: false,
          memo: '',
          userTags: [],
          audioFilePath: '',
          matchedKeyword: matchedLabel,
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    if (seriesUpdates.size > 0) {
      const seriesTx = this.db.transaction(STORE_FAVORITE_SERIES, 'readwrite');
      const favStore = seriesTx.objectStore(STORE_FAVORITE_SERIES);
      for (const updated of seriesUpdates.values()) {
        await requestToPromise(favStore.put(updated));
      }
      await transactionDone(seriesTx);
    }

    if (toInsert.length === 0) return 0;

    const writeTx = this.db.transaction(STORE_USER_ENTRIES, 'readwrite');
    const entryStore = writeTx.objectStore(STORE_USER_ENTRIES);
    for (const entry of toInsert) {
      await requestToPromise(entryStore.put(entry));
    }
    await transactionDone(writeTx);

    return toInsert.length;
  }

  async exportBackup(): Promise<BackupPayload> {
    await ensureTemporal();
    const tx = this.db.transaction(
      [
        STORE_STATIONS,
        STORE_PROGRAMS,
        STORE_USER_ENTRIES,
        STORE_WATCH_KEYWORDS,
        STORE_FAVORITE_SERIES,
      ],
      'readonly',
    );
    const [stations, programs, entries, keywords, favoriteSeries] = await Promise.all([
      requestToPromise(tx.objectStore(STORE_STATIONS).getAll()) as Promise<StationRecord[]>,
      requestToPromise(tx.objectStore(STORE_PROGRAMS).getAll()) as Promise<ProgramRecord[]>,
      requestToPromise(tx.objectStore(STORE_USER_ENTRIES).getAll()) as Promise<UserEntryRecord[]>,
      requestToPromise(tx.objectStore(STORE_WATCH_KEYWORDS).getAll()) as Promise<WatchKeywordRecord[]>,
      requestToPromise(tx.objectStore(STORE_FAVORITE_SERIES).getAll()) as Promise<FavoriteSeriesRecord[]>,
    ]);
    await transactionDone(tx);

    return {
      version: 1,
      exportedAt: nowIso(),
      stations,
      programs,
      entries,
      keywords,
      favoriteSeries,
    };
  }

  async importBackup(
    payload: BackupPayload,
  ): Promise<{
    stations: number;
    programs: number;
    entries: number;
    keywords: number;
    favoriteSeries: number;
  }> {
    if (payload.version !== 1) {
      throw new Error(`Unsupported backup version: ${String((payload as { version?: unknown }).version)}`);
    }

    const tx = this.db.transaction(
      [
        STORE_STATIONS,
        STORE_PROGRAMS,
        STORE_USER_ENTRIES,
        STORE_WATCH_KEYWORDS,
        STORE_FAVORITE_SERIES,
      ],
      'readwrite',
    );

    const stStore = tx.objectStore(STORE_STATIONS);
    for (const s of payload.stations ?? []) {
      await requestToPromise(stStore.put(s));
    }

    const prStore = tx.objectStore(STORE_PROGRAMS);
    for (const p of payload.programs ?? []) {
      await requestToPromise(prStore.put(p));
    }

    const enStore = tx.objectStore(STORE_USER_ENTRIES);
    for (const e of payload.entries ?? []) {
      await requestToPromise(enStore.put(e));
    }

    const favStore = tx.objectStore(STORE_FAVORITE_SERIES);
    for (const f of payload.favoriteSeries ?? []) {
      await requestToPromise(favStore.put(f));
    }

    const kwStore = tx.objectStore(STORE_WATCH_KEYWORDS);
    const existingKws = (await requestToPromise(kwStore.getAll())) as WatchKeywordRecord[];
    const existingKwTexts = new Set(
      existingKws.map((k) => `${k.keyword}::${k.stationId ?? ''}`),
    );
    let importedKeywords = 0;
    for (const kw of payload.keywords ?? []) {
      const sig = `${kw.keyword}::${kw.stationId ?? ''}`;
      if (existingKwTexts.has(sig)) continue;
      existingKwTexts.add(sig);
      await requestToPromise(
        kwStore.add({
          keyword: kw.keyword,
          provider: kw.provider ?? null,
          stationId: kw.stationId ?? null,
          autoAdd: kw.autoAdd !== false,
          createdAt: kw.createdAt,
        }),
      );
      importedKeywords += 1;
    }

    await transactionDone(tx);
    return {
      stations: payload.stations?.length ?? 0,
      programs: payload.programs?.length ?? 0,
      entries: payload.entries?.length ?? 0,
      keywords: importedKeywords,
      favoriteSeries: payload.favoriteSeries?.length ?? 0,
    };
  }

  async getDbStats(): Promise<DbStats> {
    const tx = this.db.transaction(
      [
        STORE_STATIONS,
        STORE_PROGRAMS,
        STORE_USER_ENTRIES,
        STORE_WATCH_KEYWORDS,
        STORE_FAVORITE_SERIES,
      ],
      'readonly',
    );
    const [stations, programs, entriesList, keywords, favoriteSeries] = await Promise.all([
      requestToPromise(tx.objectStore(STORE_STATIONS).count()),
      requestToPromise(tx.objectStore(STORE_PROGRAMS).count()),
      requestToPromise(tx.objectStore(STORE_USER_ENTRIES).getAll()) as Promise<UserEntryRecord[]>,
      requestToPromise(tx.objectStore(STORE_WATCH_KEYWORDS).count()),
      requestToPromise(tx.objectStore(STORE_FAVORITE_SERIES).count()),
    ]);
    await transactionDone(tx);
    const linkedAudioCount = entriesList.filter((e) => Boolean(e.audioFilePath?.trim())).length;
    return {
      stations,
      programs,
      entries: entriesList.length,
      keywords,
      favoriteSeries,
      linkedAudioCount,
    };
  }
}
