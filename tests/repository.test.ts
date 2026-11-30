import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openRadioDb } from '../src/db/indexedDb';
import { ExtensionRepository } from '../src/db/repository';
import {
  computeExpiresAtIso,
  ensureTemporal,
  formatZonedToIsoOffset,
  TOKYO_TZ,
} from '../src/shared/temporal';
import type { ProgramRecord } from '../src/shared/types';

function makeProgram(overrides: Partial<ProgramRecord> = {}): ProgramRecord {
  const T = globalThis.Temporal;
  const now = T.Now.zonedDateTimeISO(TOKYO_TZ);
  const start = now.subtract({ days: 2 });
  const ft = `${String(start.year).padStart(4, '0')}${String(start.month).padStart(2, '0')}${String(start.day).padStart(2, '0')}${String(start.hour).padStart(2, '0')}0000`;
  const end = start.add({ hours: 1 });
  const to = `${String(end.year).padStart(4, '0')}${String(end.month).padStart(2, '0')}${String(end.day).padStart(2, '0')}${String(end.hour).padStart(2, '0')}0000`;

  return {
    id: `radiko:TBS:${ft}`,
    provider: 'radiko',
    stationId: 'TBS',
    stationName: 'TBSラジオ',
    ft,
    to,
    durationSec: 3600,
    title: 'テスト番組',
    performer: 'テスト出演者',
    description: '概要テキスト',
    info: '',
    imageUrl: '',
    programUrl: 'https://radiko.jp/',
    tags: ['トーク'],
    startAt: formatZonedToIsoOffset(start),
    endAt: formatZonedToIsoOffset(end),
    expiresAt: computeExpiresAtIso(ft, 30),
    fetchedAt: formatZonedToIsoOffset(now),
    ...overrides,
  };
}

describe('ExtensionRepository (IndexedDB)', () => {
  let repo: ExtensionRepository;

  beforeAll(async () => {
    await ensureTemporal();
  });

  beforeEach(async () => {
    const db = await openRadioDb('radio-companion-test', new IDBFactory());
    repo = new ExtensionRepository(db);
  });

  afterEach(() => {
    repo.close();
  });

  it('stores stations and sorts favorites first', async () => {
    await repo.upsertStations([
      {
        key: 'radiko:TBS',
        provider: 'radiko',
        stationId: 'TBS',
        name: 'TBSラジオ',
        areaId: 'JP13',
        areaName: '東京都',
        logoUrl: '',
        homepageUrl: '',
        isFavorite: false,
      },
      {
        key: 'radiko:FMT',
        provider: 'radiko',
        stationId: 'FMT',
        name: 'TOKYO FM',
        areaId: 'JP13',
        areaName: '東京都',
        logoUrl: '',
        homepageUrl: '',
        isFavorite: false,
      },
    ]);

    const afterFav = await repo.toggleFavoriteStation('radiko', 'TBS');
    expect(afterFav[0].stationId).toBe('TBS');
    expect(afterFav[0].isFavorite).toBe(true);
  });

  it('auto-adds matching active programs by watch keyword and sorts watchlist by expiry ASC', async () => {
    await repo.addKeyword({ keyword: '伊集院' });

    const T = globalThis.Temporal;
    const now = T.Now.zonedDateTimeISO(TOKYO_TZ);

    const olderActive = makeProgram({
      id: 'radiko:TBS:older',
      ft: '20261105010000',
      title: '伊集院光 深夜の馬鹿力',
      expiresAt: formatZonedToIsoOffset(now.add({ days: 2 })),
    });
    const newerActive = makeProgram({
      id: 'radiko:LFR:newer',
      stationId: 'LFR',
      stationName: 'ニッポン放送',
      ft: '20261125010000',
      title: '伊集院光ゲスト回',
      expiresAt: formatZonedToIsoOffset(now.add({ days: 20 })),
    });
    const expiredMatch = makeProgram({
      id: 'radiko:TBS:expired',
      ft: '20261001010000',
      title: '伊集院光 過去の特番',
      expiresAt: formatZonedToIsoOffset(now.subtract({ days: 5 })),
    });

    const result = await repo.upsertPrograms([newerActive, olderActive, expiredMatch]);
    expect(result.savedCount).toBe(3);
    expect(result.autoAddedCount).toBe(2);

    const watchlist = await repo.listWatchlist({ statusFilter: 'active', includeExpired: false });
    expect(watchlist.map((p) => p.id)).toEqual(['radiko:TBS:older', 'radiko:LFR:newer']);
    expect(watchlist[0].entry?.matchedKeyword).toBe('伊集院');

    const archiveResults = await repo.searchPrograms({ query: '過去の特番', includeExpired: true });
    expect(archiveResults).toHaveLength(1);
    expect(archiveResults[0].id).toBe('radiko:TBS:expired');
  });

  it('exports and imports JSON backup cleanly into a fresh DB', async () => {
    const p = makeProgram();
    await repo.upsertPrograms([p]);
    await repo.upsertUserEntry({
      programId: p.id,
      status: 'listening',
      isStarred: true,
      memo: '大事なメモ',
      userTags: ['保存'],
    });
    await repo.addKeyword({ keyword: 'テスト' });

    const backup = await repo.exportBackup();

    const freshDb = await openRadioDb('radio-companion-restore', new IDBFactory());
    const freshRepo = new ExtensionRepository(freshDb);
    try {
      const counts = await freshRepo.importBackup(backup);
      expect(counts.programs).toBe(1);
      expect(counts.entries).toBe(1);
      expect(counts.keywords).toBe(1);

      const loaded = await freshRepo.getProgramWithEntry(p.id);
      expect(loaded?.entry?.memo).toBe('大事なメモ');
      expect(loaded?.entry?.isStarred).toBe(true);
    } finally {
      freshRepo.close();
    }
  });

  it('filters searched programs by prefecture areaId and regional block', async () => {
    await repo.upsertStations([
      {
        key: 'radiko:TBS',
        provider: 'radiko',
        stationId: 'TBS',
        name: 'TBSラジオ',
        areaId: 'JP13',
        areaName: '東京都',
        logoUrl: '',
        homepageUrl: '',
        isFavorite: false,
      },
      {
        key: 'radiko:JORF',
        provider: 'radiko',
        stationId: 'JORF',
        name: 'ラジオ日本',
        areaId: 'JP14',
        areaName: '神奈川県',
        logoUrl: '',
        homepageUrl: '',
        isFavorite: false,
      },
      {
        key: 'radiko:MBS',
        provider: 'radiko',
        stationId: 'MBS',
        name: 'MBSラジオ',
        areaId: 'JP27',
        areaName: '大阪府',
        logoUrl: '',
        homepageUrl: '',
        isFavorite: false,
      },
    ]);

    await repo.upsertPrograms([
      makeProgram({ id: 'radiko:TBS:p1', stationId: 'TBS', title: '東京番組' }),
      makeProgram({ id: 'radiko:JORF:p2', stationId: 'JORF', title: '神奈川番組' }),
      makeProgram({ id: 'radiko:MBS:p3', stationId: 'MBS', title: '大阪番組' }),
    ]);

    const tokyoOnly = await repo.searchPrograms({ areaId: 'JP13' });
    expect(tokyoOnly.map((p) => p.stationId)).toEqual(['TBS']);

    const kantoAll = await repo.searchPrograms({ areaId: 'region:2' });
    expect(kantoAll.map((p) => p.stationId).sort()).toEqual(['JORF', 'TBS']);
  });

  it('applies 7-day vs 30-day retention dynamically and reports db stats', async () => {
    const T = globalThis.Temporal;
    const now = T.Now.zonedDateTimeISO(TOKYO_TZ);
    const tenDaysAgo = now.subtract({ days: 10 });
    const ft = `${String(tenDaysAgo.year).padStart(4, '0')}${String(tenDaysAgo.month).padStart(2, '0')}${String(tenDaysAgo.day).padStart(2, '0')}${String(tenDaysAgo.hour).padStart(2, '0')}0000`;

    const oldProgram = makeProgram({
      id: `radiko:TBS:${ft}`,
      ft,
      title: '10日前の番組',
      expiresAt: computeExpiresAtIso(ft, 30),
    });

    await repo.upsertPrograms([oldProgram]);
    await repo.upsertUserEntry({
      programId: oldProgram.id,
      status: 'unheard',
      isStarred: false,
      memo: '',
      userTags: [],
    });

    const under7Days = await repo.listWatchlist({ includeExpired: false, retentionDays: 7 });
    expect(under7Days).toHaveLength(0);

    const under30Days = await repo.listWatchlist({ includeExpired: false, retentionDays: 30 });
    expect(under30Days).toHaveLength(1);

    const stats = await repo.getDbStats();
    expect(stats.programs).toBe(1);
    expect(stats.entries).toBe(1);
    expect(stats.linkedAudioCount).toBe(0);
  });

  it('enriches 11 fields, links audioFilePath, and regenerates programInfoString', async () => {
    await repo.upsertStations([
      {
        key: 'radiko:BAYFM78',
        provider: 'radiko',
        stationId: 'BAYFM78',
        name: 'BAYFM78',
        areaId: 'JP12',
        areaName: '千葉県',
        logoUrl: '',
        homepageUrl: '',
        isFavorite: false,
      },
    ]);

    const p = makeProgram({
      id: 'radiko:BAYFM78:20261128010000',
      stationId: 'BAYFM78',
      stationName: 'BAYFM78',
      ft: '20261128010000',
      to: '20261128013000',
      durationSec: 1800,
      title: '南條愛乃とおしゃべりな夜',
    });

    await repo.upsertPrograms([p]);
    await repo.updateAudioFilePath(p.id, 'D:\\Radio\\南條愛乃.m4a');

    const loaded = await repo.getProgramWithEntry(p.id);
    expect(loaded?.areaId).toBe('JP12');
    expect(loaded?.areaName).toBe('千葉県');
    expect(loaded?.programInfoString).toBe('南條愛乃とおしゃべりな夜(BAYFM78)(20261128-0100)');
    expect(loaded?.entry?.audioFilePath).toBe('D:\\Radio\\南條愛乃.m4a');

    const stats = await repo.getDbStats();
    expect(stats.linkedAudioCount).toBe(1);

    const regenCount = await repo.regenerateProgramInfoStrings({
      template: '{station}_{title}',
      sanitizeForFilename: false,
    });
    expect(regenCount).toBe(1);
    const afterRegen = await repo.getProgramWithEntry(p.id);
    expect(afterRegen?.programInfoString).toBe('BAYFM78_南條愛乃とおしゃべりな夜');
  });

  it('tracks favorite series, auto-saves matching episodes, and includes series in backup', async () => {
    await repo.upsertStations([
      {
        key: 'radiko:BAYFM78',
        provider: 'radiko',
        stationId: 'BAYFM78',
        name: 'BAYFM78',
        areaId: 'JP12',
        areaName: '千葉県',
        logoUrl: '',
        homepageUrl: '',
        isFavorite: false,
      },
    ]);

    const T = globalThis.Temporal;
    const now = T.Now.zonedDateTimeISO(TOKYO_TZ);
    const ep1Ft = formatZonedToIsoOffset(now.subtract({ days: 3 }));
    const ft1 = `${ep1Ft.slice(0, 4)}${ep1Ft.slice(5, 7)}${ep1Ft.slice(8, 10)}${ep1Ft.slice(11, 13)}0000`;
    const ep2Ft = formatZonedToIsoOffset(now.subtract({ days: 2 }));
    const ft2 = `${ep2Ft.slice(0, 4)}${ep2Ft.slice(5, 7)}${ep2Ft.slice(8, 10)}${ep2Ft.slice(11, 13)}0000`;

    await repo.upsertPrograms([
      makeProgram({
        id: `radiko:BAYFM78:${ft1}`,
        stationId: 'BAYFM78',
        stationName: 'BAYFM78',
        ft: ft1,
        title: '南條愛乃とおしゃべりな夜',
      }),
      makeProgram({
        id: `radiko:BAYFM78:${ft2}`,
        stationId: 'BAYFM78',
        stationName: 'BAYFM78',
        ft: ft2,
        title: '南條愛乃とおしゃべりな夜 SP',
      }),
      makeProgram({
        id: `radiko:TBS:${ft2}`,
        stationId: 'TBS',
        stationName: 'TBSラジオ',
        ft: ft2,
        title: '南條愛乃とおしゃべりな夜', // different station -> should not match
      }),
    ]);

    const added = await repo.upsertFavoriteSeries({
      stationId: 'BAYFM78',
      title: '南條愛乃とおしゃべりな夜',
      matchMode: 'contains',
      autoTrack: true,
    });
    expect(added.autoAddedCount).toBe(2);
    expect(added.series.areaName).toBe('千葉県');

    // Auto-tracked episodes must not be marked as 神回 (isStarred) automatically
    const initialWatchlist = await repo.listWatchlist({ statusFilter: 'active' });
    expect(initialWatchlist.every((w) => w.entry?.isStarred === false)).toBe(true);
    expect(await repo.listWatchlist({ statusFilter: 'starred' })).toHaveLength(0);

    // Mark one episode as 神回 and verify starred filters
    await repo.upsertUserEntry({
      programId: initialWatchlist[0].id,
      status: 'listened',
      isStarred: true,
      memo: '神回メモ',
      userTags: [],
    });
    const starredWatchlist = await repo.listWatchlist({ statusFilter: 'starred' });
    expect(starredWatchlist).toHaveLength(1);
    expect(starredWatchlist[0].id).toBe(initialWatchlist[0].id);

    const starredSearch = await repo.searchPrograms({ onlyStarred: true });
    expect(starredSearch).toHaveLength(1);
    expect(starredSearch[0].id).toBe(initialWatchlist[0].id);

    const counts = await repo.countEpisodesForSeries([added.series]);
    expect(counts[added.series.key]).toBe(2);

    const updatedList = await repo.updateFavoriteSeries(added.series.key, {
      matchMode: 'exact',
      autoTrack: false,
    });
    expect(updatedList[0].matchMode).toBe('exact');
    expect(updatedList[0].autoTrack).toBe(false);

    const exactCounts = await repo.countEpisodesForSeries(updatedList);
    expect(exactCounts[added.series.key]).toBe(1);

    const stats = await repo.getDbStats();
    expect(stats.favoriteSeries).toBe(1);

    const backup = await repo.exportBackup();
    expect(backup.favoriteSeries).toHaveLength(1);

    const freshDb = await openRadioDb('radio-companion-fav-restore', new IDBFactory());
    const freshRepo = new ExtensionRepository(freshDb);
    try {
      const imported = await freshRepo.importBackup(backup);
      expect(imported.favoriteSeries).toBe(1);
      expect(await freshRepo.listFavoriteSeries()).toHaveLength(1);
    } finally {
      freshRepo.close();
    }

    await repo.deleteFavoriteSeries(added.series.key);
    expect(await repo.listFavoriteSeries()).toHaveLength(0);
  });

  it('uses independent series keys, strips Part suffixes, learns slots, allows renaming, and detects slot_only changes', async () => {
    await repo.upsertStations([
      {
        key: 'radiko:NACK5',
        provider: 'radiko',
        stationId: 'NACK5',
        name: 'NACK5',
        areaId: 'JP11',
        areaName: '埼玉県',
        logoUrl: '',
        homepageUrl: '',
        isFavorite: false,
      },
    ]);

    const T = globalThis.Temporal;
    const now = T.Now.zonedDateTimeISO(TOKYO_TZ);
    const daysSinceFri = ((now.dayOfWeek - 5 + 7) % 7) || 7;
    const baseFri = now.subtract({ days: daysSinceFri });
    const ymd = `${String(baseFri.year).padStart(4, '0')}${String(baseFri.month).padStart(2, '0')}${String(baseFri.day).padStart(2, '0')}`;
    const ft1 = `${ymd}090000`;
    const ft2 = `${ymd}120000`;
    const ft3 = `${ymd}150000`;

    await repo.upsertPrograms([
      makeProgram({
        id: `radiko:NACK5:${ft1}`,
        stationId: 'NACK5',
        stationName: 'NACK5',
        ft: ft1,
        to: `${ymd}120000`,
        title: 'FUNKY FRIDAY Part1',
      }),
      makeProgram({
        id: `radiko:NACK5:${ft2}`,
        stationId: 'NACK5',
        stationName: 'NACK5',
        ft: ft2,
        to: `${ymd}150000`,
        title: 'FUNKY FRIDAY Part2',
      }),
      makeProgram({
        id: `radiko:NACK5:${ft3}`,
        stationId: 'NACK5',
        stationName: 'NACK5',
        ft: ft3,
        to: `${ymd}175500`,
        title: 'FUNKY FRIDAY Part3',
      }),
    ]);

    const added = await repo.upsertFavoriteSeries({
      stationId: 'NACK5',
      title: 'FUNKY FRIDAY Part1',
      matchMode: 'contains',
      autoTrack: true,
    });

    expect(added.series.key.startsWith('series:')).toBe(true);
    expect(added.series.title).toBe('FUNKY FRIDAY');
    expect(added.autoAddedCount).toBe(3);
    expect(added.series.slots).toEqual([
      { weekday: 5, startTime: '09:00' },
      { weekday: 5, startTime: '12:00' },
      { weekday: 5, startTime: '15:00' },
    ]);

    // Renaming title preserves the independent key
    const renamed = await repo.updateFavoriteSeries(added.series.key, {
      title: '新スポンサー FUNKY FRIDAY',
    });
    expect(renamed[0].key).toBe(added.series.key);
    expect(renamed[0].title).toBe('新スポンサー FUNKY FRIDAY');

    // Enable slot tracking and verify a special program in the same slot gets tagged distinctly
    await repo.updateFavoriteSeries(added.series.key, { trackBySlot: true });
    const nextFri = baseFri.add({ days: 7 });
    const nextYmd = `${String(nextFri.year).padStart(4, '0')}${String(nextFri.month).padStart(2, '0')}${String(nextFri.day).padStart(2, '0')}`;
    const specialFt = `${nextYmd}090000`;
    await repo.upsertPrograms([
      makeProgram({
        id: `radiko:NACK5:${specialFt}`,
        stationId: 'NACK5',
        stationName: 'NACK5',
        ft: specialFt,
        to: `${nextYmd}120000`,
        title: '特別報道番組',
      }),
    ]);

    const specialLoaded = await repo.getProgramWithEntry(`radiko:NACK5:${specialFt}`);
    expect(specialLoaded?.entry?.matchedKeyword).toMatch(/^枠一致\(改題\/特番\?\): /);
  });

  it('tracks mixed bare + Part 2 interleaved shows (あなたとハッピー！) and normalizes DB search queries', async () => {
    await repo.upsertStations([
      {
        key: 'radiko:LFR',
        provider: 'radiko',
        stationId: 'LFR',
        name: 'ニッポン放送',
        areaId: 'JP13',
        areaName: '東京都',
        logoUrl: '',
        homepageUrl: '',
        isFavorite: false,
      },
      {
        key: 'radiko:NACK5',
        provider: 'radiko',
        stationId: 'NACK5',
        name: 'NACK5',
        areaId: 'JP11',
        areaName: '埼玉県',
        logoUrl: '',
        homepageUrl: '',
        isFavorite: false,
      },
    ]);

    const T = globalThis.Temporal;
    const now = T.Now.zonedDateTimeISO(TOKYO_TZ);
    const daysSinceMon = ((now.dayOfWeek - 1 + 7) % 7) || 7;
    const mon = now.subtract({ days: daysSinceMon });
    const ymd = `${String(mon.year).padStart(4, '0')}${String(mon.month).padStart(2, '0')}${String(mon.day).padStart(2, '0')}`;

    const id1 = `radiko:LFR:${ymd}080000`;
    const idMid = `radiko:LFR:${ymd}101600`;
    const id2 = `radiko:LFR:${ymd}102100`;
    const idFf = `radiko:NACK5:${ymd}090000`;

    await repo.upsertPrograms([
      makeProgram({
        id: id1,
        stationId: 'LFR',
        stationName: 'ニッポン放送',
        ft: `${ymd}080000`,
        to: `${ymd}101600`,
        title: '垣花正 あなたとハッピー！',
      }),
      makeProgram({
        id: idMid,
        stationId: 'LFR',
        stationName: 'ニッポン放送',
        ft: `${ymd}101600`,
        to: `${ymd}102100`,
        title: '榊原郁恵のハッピーダイアリー',
      }),
      makeProgram({
        id: id2,
        stationId: 'LFR',
        stationName: 'ニッポン放送',
        ft: `${ymd}102100`,
        to: `${ymd}110000`,
        title: '垣花正 あなたとハッピー！ Part 2',
      }),
      makeProgram({
        id: idFf,
        stationId: 'NACK5',
        stationName: 'NACK5',
        ft: `${ymd}090000`,
        to: `${ymd}120000`,
        title: 'FUNKY FRIDAY  Part1',
      }),
    ]);

    const added = await repo.upsertFavoriteSeries({
      stationId: 'LFR',
      title: '垣花正 あなたとハッピー！ Part 2',
      matchMode: 'exact',
      autoTrack: true,
    });
    expect(added.series.title).toBe('垣花正 あなたとハッピー！');
    expect(added.autoAddedCount).toBe(2);
    expect(added.series.slots).toEqual([
      { weekday: 1, startTime: '08:00' },
      { weekday: 1, startTime: '10:21' },
    ]);

    const ep1 = await repo.getProgramWithEntry(id1);
    const epMid = await repo.getProgramWithEntry(idMid);
    const ep2 = await repo.getProgramWithEntry(id2);
    expect(ep1?.entry).not.toBeNull();
    expect(epMid?.entry).toBeNull();
    expect(ep2?.entry).not.toBeNull();
    expect(ep1?.sameDayPart?.label).toBe('同日パート 1/2');
    expect(epMid?.sameDayPart).toBeUndefined();
    expect(ep2?.sameDayPart?.label).toBe('同日パート 2/2');

    const watchlist = await repo.listWatchlist({ statusFilter: 'active' });
    expect(watchlist.find((w) => w.id === id1)?.sameDayPart?.label).toBe('同日パート 1/2');
    expect(watchlist.find((w) => w.id === id2)?.sameDayPart?.label).toBe('同日パート 2/2');

    // Full-width space & exclamation mark normalization + double space absorption in DB search
    const happySearch = await repo.searchPrograms({ query: '垣花正　あなたとハッピー!' });
    expect(happySearch.map((p) => p.id).sort()).toEqual([id1, id2].sort());
    expect(happySearch.every((p) => p.sameDayPart?.totalParts === 2)).toBe(true);

    const ffSearch = await repo.searchPrograms({ query: 'FUNKY FRIDAY Part1' });
    expect(ffSearch.map((p) => p.id)).toEqual([idFf]);
  });
});
