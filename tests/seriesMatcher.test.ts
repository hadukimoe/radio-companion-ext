import { beforeAll, describe, expect, it } from 'vitest';
import {
  buildSameDayPartMap,
  evaluateFavoriteSeriesMatch,
  extractBroadcastSlotFromFt,
  extractPartInfo,
  formatBroadcastSlotJa,
  stripPartSuffix,
} from '../src/shared/seriesMatcher';
import { ensureTemporal } from '../src/shared/temporal';

describe('seriesMatcher', () => {
  beforeAll(async () => {
    await ensureTemporal();
  });

  it('strips Part / 話・部分割 suffix patterns cleanly without damaging regular titles', () => {
    expect(stripPartSuffix('FUNKY FRIDAY Part1')).toBe('FUNKY FRIDAY');
    expect(stripPartSuffix('FUNKY FRIDAY Part 2')).toBe('FUNKY FRIDAY');
    expect(stripPartSuffix('垣花正 あなたとハッピー！ Part1')).toBe('垣花正 あなたとハッピー！');
    expect(stripPartSuffix('番組名 パート3')).toBe('番組名');
    expect(stripPartSuffix('番組名 第2部')).toBe('番組名');
    expect(stripPartSuffix('番組名（前半）')).toBe('番組名');
    expect(stripPartSuffix('番組名 (1)')).toBe('番組名');
    expect(stripPartSuffix('番組名②')).toBe('番組名');

    expect(stripPartSuffix('南條愛乃とおしゃべりな夜')).toBe('南條愛乃とおしゃべりな夜');
    expect(stripPartSuffix('南條愛乃とおしゃべりな夜 SP')).toBe('南條愛乃とおしゃべりな夜 SP');
    expect(stripPartSuffix('RADIO 2026')).toBe('RADIO 2026');
  });

  it('extracts broadcast slot respecting radiko 05:00 boundary', () => {
    const lateNightSlot = extractBroadcastSlotFromFt('20261128010000'); // Sat 01:00 -> Fri 25:00
    expect(lateNightSlot).toEqual({ weekday: 5, startTime: '25:00' });
    expect(formatBroadcastSlotJa(lateNightSlot!)).toBe('金 25:00');

    const morningSlot = extractBroadcastSlotFromFt('20261127090000'); // Fri 09:00
    expect(morningSlot).toEqual({ weekday: 5, startTime: '09:00' });
    expect(formatBroadcastSlotJa(morningSlot!)).toBe('金 09:00');
  });

  it('evaluates master_id, Part-split titles (contains & exact), and optional slot_only matches', () => {
    const baseSeries = {
      provider: 'radiko' as const,
      stationId: 'NACK5',
      title: 'FUNKY FRIDAY',
      matchMode: 'contains' as const,
      radikoMasterId: 'M-FUNKY',
      slots: [{ weekday: 5, startTime: '09:00' }],
      trackBySlot: false,
    };

    expect(
      evaluateFavoriteSeriesMatch(
        {
          provider: 'radiko',
          stationId: 'NACK5',
          title: '別名スポンサー冠タイトル',
          ft: '20261127090000',
          radikoMasterId: 'M-FUNKY',
        },
        baseSeries,
      ),
    ).toEqual({ matched: true, reason: 'master_id' });

    expect(
      evaluateFavoriteSeriesMatch(
        {
          provider: 'radiko',
          stationId: 'NACK5',
          title: 'FUNKY FRIDAY Part2',
          ft: '20261127120000',
        },
        baseSeries,
      ),
    ).toEqual({ matched: true, reason: 'title' });

    expect(
      evaluateFavoriteSeriesMatch(
        {
          provider: 'radiko',
          stationId: 'NACK5',
          title: 'FUNKY FRIDAY Part3',
          ft: '20261127150000',
        },
        { ...baseSeries, matchMode: 'exact' },
      ),
    ).toEqual({ matched: true, reason: 'title' });

    expect(
      evaluateFavoriteSeriesMatch(
        {
          provider: 'radiko',
          stationId: 'NACK5',
          title: '特別報道番組',
          ft: '20261127090000',
        },
        baseSeries,
      ),
    ).toEqual({ matched: false, reason: null });

    expect(
      evaluateFavoriteSeriesMatch(
        {
          provider: 'radiko',
          stationId: 'NACK5',
          title: '特別報道番組',
          ft: '20261127090000',
        },
        { ...baseSeries, trackBySlot: true },
      ),
    ).toEqual({ matched: true, reason: 'slot_only' });
  });

  it('extracts Part numbers accurately for mixed bare and explicit Part patterns', () => {
    expect(extractPartInfo('FUNKY FRIDAY  Part1')).toEqual({
      baseTitle: 'FUNKY FRIDAY',
      partNumber: 1,
      hasExplicitPart: true,
    });
    expect(extractPartInfo('FUNKY FRIDAY Part2')).toEqual({
      baseTitle: 'FUNKY FRIDAY',
      partNumber: 2,
      hasExplicitPart: true,
    });
    expect(extractPartInfo('垣花正 あなたとハッピー！')).toEqual({
      baseTitle: '垣花正 あなたとハッピー！',
      partNumber: null,
      hasExplicitPart: false,
    });
    expect(extractPartInfo('垣花正 あなたとハッピー！ Part 2')).toEqual({
      baseTitle: '垣花正 あなたとハッピー！',
      partNumber: 2,
      hasExplicitPart: true,
    });
    expect(extractPartInfo('番組名 第3部')).toEqual({
      baseTitle: '番組名',
      partNumber: 3,
      hasExplicitPart: true,
    });
    expect(extractPartInfo('番組名（後半）')).toEqual({
      baseTitle: '番組名',
      partNumber: 2,
      hasExplicitPart: true,
    });
    expect(extractPartInfo('番組名②')).toEqual({
      baseTitle: '番組名',
      partNumber: 2,
      hasExplicitPart: true,
    });
  });

  it('builds same-day sequential part summaries for FUNKY FRIDAY, Happy (interleaved), and missing parts', () => {
    const partMap = buildSameDayPartMap([
      // FUNKY FRIDAY Fri 09:00 / 12:00 / 15:00
      {
        id: 'ff-1',
        provider: 'radiko',
        stationId: 'NACK5',
        ft: '20261127090000',
        title: 'FUNKY FRIDAY  Part1',
      },
      {
        id: 'ff-2',
        provider: 'radiko',
        stationId: 'NACK5',
        ft: '20261127120000',
        title: 'FUNKY FRIDAY Part2',
      },
      {
        id: 'ff-3',
        provider: 'radiko',
        stationId: 'NACK5',
        ft: '20261127150000',
        title: 'FUNKY FRIDAY Part3',
      },
      // 垣花正 あなたとハッピー！ Mon 08:00 (bare) -> 10:16 interleaved show -> 10:21 Part 2
      {
        id: 'happy-1',
        provider: 'radiko',
        stationId: 'LFR',
        ft: '20261130080000',
        title: '垣花正 あなたとハッピー！',
      },
      {
        id: 'ikue',
        provider: 'radiko',
        stationId: 'LFR',
        ft: '20261130101600',
        title: '榊原郁恵のハッピーダイアリー',
      },
      {
        id: 'happy-2',
        provider: 'radiko',
        stationId: 'LFR',
        ft: '20261130102100',
        title: '垣花正 あなたとハッピー！ Part 2',
      },
      // Missing Part2 case (bare + Part 3)
      {
        id: 'gap-1',
        provider: 'radiko',
        stationId: 'TBS',
        ft: '20261130080000',
        title: 'ワイド番組',
      },
      {
        id: 'gap-3',
        provider: 'radiko',
        stationId: 'TBS',
        ft: '20261130103000',
        title: 'ワイド番組 Part 3',
      },
      // Standalone regular program
      {
        id: 'solo',
        provider: 'radiko',
        stationId: 'BAYFM78',
        ft: '20261128010000',
        title: '南條愛乃とおしゃべりな夜',
      },
    ]);

    expect(partMap.get('ff-1')).toMatchObject({
      partNumber: 1,
      totalParts: 3,
      isSequential: true,
      label: '同日パート 1/3',
    });
    expect(partMap.get('ff-2')).toMatchObject({
      partNumber: 2,
      totalParts: 3,
      isSequential: true,
      label: '同日パート 2/3',
    });
    expect(partMap.get('ff-3')).toMatchObject({
      partNumber: 3,
      totalParts: 3,
      isSequential: true,
      label: '同日パート 3/3',
    });

    expect(partMap.get('happy-1')).toMatchObject({
      partNumber: 1,
      totalParts: 2,
      isSequential: true,
      label: '同日パート 1/2',
    });
    expect(partMap.get('ikue')).toBeUndefined();
    expect(partMap.get('happy-2')).toMatchObject({
      partNumber: 2,
      totalParts: 2,
      isSequential: true,
      label: '同日パート 2/2',
    });

    expect(partMap.get('gap-1')).toMatchObject({
      partNumber: 1,
      totalParts: 3,
      isSequential: false,
      missingParts: [2],
      label: '同日パート 1/3（Part2欠け）',
    });
    expect(partMap.get('gap-3')).toMatchObject({
      partNumber: 3,
      totalParts: 3,
      isSequential: false,
      missingParts: [2],
      label: '同日パート 3/3（Part2欠け）',
    });

    expect(partMap.get('solo')).toBeUndefined();
  });
});
