import { beforeAll, describe, expect, it } from 'vitest';
import {
  buildCsvFromPrograms,
  DEFAULT_COPY_TEMPLATE,
  formatDurationJaLabel,
  formatProgramCopyText,
  sanitizeForWindowsFilename,
} from '../src/shared/programFormatter';
import { ensureTemporal } from '../src/shared/temporal';
import type { ProgramRecord, ProgramWithEntry } from '../src/shared/types';

function makeSampleProgram(overrides: Partial<ProgramRecord> = {}): ProgramRecord {
  return {
    id: 'radiko:BAYFM78:20261128010000',
    provider: 'radiko',
    stationId: 'BAYFM78',
    stationName: 'BAYFM78',
    ft: '20261128010000',
    to: '20261128013000',
    durationSec: 1800,
    title: '南條愛乃とおしゃべりな夜',
    performer: '南條 愛乃',
    description: '',
    info: '',
    imageUrl: '',
    programUrl: 'https://radiko.jp/',
    tags: [],
    startAt: '2026-11-28T01:00:00+09:00',
    endAt: '2026-11-28T01:30:00+09:00',
    expiresAt: '2026-12-28T01:00:00+09:00',
    fetchedAt: '2026-11-28T01:00:00+09:00',
    ...overrides,
  };
}

describe('programFormatter', () => {
  beforeAll(async () => {
    await ensureTemporal();
  });

  it('formats default template as タイトル(放送局)(YYYYMMDD-HHMM)', () => {
    const text = formatProgramCopyText(makeSampleProgram(), {
      template: DEFAULT_COPY_TEMPLATE,
      sanitizeForFilename: false,
    });
    expect(text).toBe('南條愛乃とおしゃべりな夜(BAYFM78)(20261128-0100)');
  });

  it('supports radiko 25-hour broadcast notation across midnight', () => {
    const text = formatProgramCopyText(makeSampleProgram(), {
      template: '{title}({station})({radikoYYYY}{radikoMM}{radikoDD}-{radikoHH}{mm})',
      sanitizeForFilename: false,
    });
    expect(text).toBe('南條愛乃とおしゃべりな夜(BAYFM78)(20261127-2500)');
  });

  it('sanitizes Windows-forbidden characters when enabled', () => {
    const raw = sanitizeForWindowsFilename('番組:A/B?C*"D"<E>|F\\G');
    expect(raw).toBe('番組：A／B？C＊”D”＜E＞｜F￥G');

    const formatted = formatProgramCopyText(
      makeSampleProgram({ title: 'Test: Show / Vol.1?' }),
      {
        template: DEFAULT_COPY_TEMPLATE,
        sanitizeForFilename: true,
      },
    );
    expect(formatted).toBe('Test： Show ／ Vol.1？(BAYFM78)(20261128-0100)');
  });

  it('formats duration labels and exports 11-column UTF-8 BOM CSV', () => {
    expect(formatDurationJaLabel(1800)).toBe('30分');
    expect(formatDurationJaLabel(3600)).toBe('1時間');
    expect(formatDurationJaLabel(5400)).toBe('1時間30分');

    const item: ProgramWithEntry = {
      ...makeSampleProgram({
        areaId: 'JP12',
        areaName: '千葉県',
        description: 'テスト, 内容',
      }),
      entry: {
        programId: 'radiko:BAYFM78:20261128010000',
        status: 'listened',
        isStarred: true,
        memo: 'メモテスト',
        userTags: [],
        audioFilePath: 'D:\\Radio\\sample.m4a',
        matchedKeyword: null,
        createdAt: '2026-11-28T01:00:00+09:00',
        updatedAt: '2026-11-28T01:00:00+09:00',
      },
    };

    const csv = buildCsvFromPrograms([item]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('タイトル,放送エリア,放送局,放送開始日時,放送終了日時,放送時間,出演者,番組内容,番組サイト,番組情報文字列,音楽ファイルパス,ステータス,メモ');
    expect(csv).toContain('千葉県 (JP12)');
    expect(csv).toContain('D:\\Radio\\sample.m4a');
    expect(csv).toContain('"テスト, 内容"');
  });
});
