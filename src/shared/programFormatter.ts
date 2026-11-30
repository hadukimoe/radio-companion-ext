import { formatRadikoAreaLabel } from '../providers/radiko/areas';
import { formatBroadcastRangeJa, parseRadikoFtToZoned } from './temporal';
import type { ProgramRecord, ProgramWithEntry } from './types';

export const DEFAULT_COPY_TEMPLATE = '{title}({station})({YYYY}{MM}{DD}-{HH}{mm})';

export interface CopyTemplatePreset {
  id: string;
  label: string;
  template: string;
}

export const COPY_TEMPLATE_PRESETS: readonly CopyTemplatePreset[] = [
  {
    id: 'default',
    label: '標準: タイトル(放送局)(YYYYMMDD-HHMM)',
    template: DEFAULT_COPY_TEMPLATE,
  },
  {
    id: 'radiko25',
    label: '深夜25時表記: タイトル(放送局)(YYYYMMDD-25MM)',
    template: '{title}({station})({radikoYYYY}{radikoMM}{radikoDD}-{radikoHH}{mm})',
  },
  {
    id: 'performer',
    label: '出演者付き: タイトル - 出演者 (放送局) YYYY/MM/DD HH:MM',
    template: '{title} - {performer} ({station}) {YYYY}/{MM}/{DD} {HH}:{mm}',
  },
  {
    id: 'url',
    label: 'URL付きメモ',
    template: '{title} ({station}) {YYYY}/{MM}/{DD} {HH}:{mm} {url}',
  },
];

export const TEMPLATE_TOKENS: readonly { token: string; desc: string }[] = [
  { token: '{title}', desc: '番組タイトル' },
  { token: '{station}', desc: '放送局名' },
  { token: '{stationId}', desc: '放送局ID' },
  { token: '{performer}', desc: '出演者' },
  { token: '{YYYY}', desc: '年(4桁)' },
  { token: '{MM}', desc: '月(2桁)' },
  { token: '{DD}', desc: '日(2桁)' },
  { token: '{HH}', desc: '開始時(00-23)' },
  { token: '{mm}', desc: '開始分(00-59)' },
  { token: '{endHH}', desc: '終了時(00-23)' },
  { token: '{endmm}', desc: '終了分(00-59)' },
  { token: '{weekday}', desc: '曜日(月〜日)' },
  { token: '{radikoYYYY}', desc: '放送日年(5時切替)' },
  { token: '{radikoMM}', desc: '放送日月(5時切替)' },
  { token: '{radikoDD}', desc: '放送日(5時切替)' },
  { token: '{radikoHH}', desc: '放送時(05-28)' },
  { token: '{url}', desc: 'radiko番組URL' },
];

const WINDOWS_FORBIDDEN_MAP: Readonly<Record<string, string>> = {
  '\\': '￥',
  '/': '／',
  ':': '：',
  '*': '＊',
  '?': '？',
  '"': '”',
  '<': '＜',
  '>': '＞',
  '|': '｜',
};

export function sanitizeForWindowsFilename(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|]/g, (ch) => WINDOWS_FORBIDDEN_MAP[ch] ?? '_')
    .trim();
}

export interface FormatProgramCopyOptions {
  template: string;
  sanitizeForFilename: boolean;
}

const WEEKDAYS_JA = ['月', '火', '水', '木', '金', '土', '日'];

export function formatProgramCopyText(
  program: ProgramRecord,
  options: FormatProgramCopyOptions,
): string {
  const start = parseRadikoFtToZoned(program.ft);
  const end = parseRadikoFtToZoned(program.to);

  const isBefore5am = start.hour < 5;
  const radikoBase = isBefore5am ? start.subtract({ days: 1 }) : start;
  const radikoHour = isBefore5am ? start.hour + 24 : start.hour;

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad4 = (n: number) => String(n).padStart(4, '0');

  const vars: Record<string, string> = {
    title: program.title,
    station: program.stationName,
    stationId: program.stationId,
    performer: program.performer,
    YYYY: pad4(start.year),
    MM: pad2(start.month),
    DD: pad2(start.day),
    HH: pad2(start.hour),
    mm: pad2(start.minute),
    endHH: pad2(end.hour),
    endmm: pad2(end.minute),
    weekday: WEEKDAYS_JA[start.dayOfWeek - 1] ?? '',
    radikoYYYY: pad4(radikoBase.year),
    radikoMM: pad2(radikoBase.month),
    radikoDD: pad2(radikoBase.day),
    radikoHH: pad2(radikoHour),
    url: `https://radiko.jp/#!/ts/${encodeURIComponent(program.stationId)}/${encodeURIComponent(program.ft)}`,
  };

  const template = options.template.trim() || DEFAULT_COPY_TEMPLATE;
  const rendered = template.replace(/\{([A-Za-z0-9_]+)\}/g, (full, key: string) => {
    return key in vars ? vars[key] : full;
  });

  return options.sanitizeForFilename ? sanitizeForWindowsFilename(rendered) : rendered;
}

export function formatDurationJaLabel(durationSec: number): string {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return '0分';
  const totalMinutes = Math.round(durationSec / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${hours}時間${minutes}分`;
  if (hours > 0) return `${hours}時間`;
  return `${minutes}分`;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function buildCsvFromPrograms(
  items: ProgramWithEntry[],
  formatOptions: FormatProgramCopyOptions = {
    template: DEFAULT_COPY_TEMPLATE,
    sanitizeForFilename: false,
  },
): string {
  const headers = [
    'タイトル',
    '放送エリア',
    '放送局',
    '放送開始日時',
    '放送終了日時',
    '放送時間',
    '出演者',
    '番組内容',
    '番組サイト',
    '番組情報文字列',
    '音楽ファイルパス',
    'ステータス',
    'メモ',
    'radiko番組ID',
    'radikoシリーズID',
  ];

  const rows: string[] = [headers.map(escapeCsvCell).join(',')];

  for (const item of items) {
    const areaLabel = item.areaId
      ? formatRadikoAreaLabel(item.areaId, item.areaName)
      : item.areaName ?? '';
    const content = [item.description, item.info].filter(Boolean).join('\n');
    const infoStr =
      item.programInfoString && item.programInfoString.trim()
        ? item.programInfoString
        : formatProgramCopyText(item, formatOptions);

    const cells = [
      item.title,
      areaLabel,
      item.stationName,
      item.startAt || formatBroadcastRangeJa(item.startAt, item.endAt),
      item.endAt,
      formatDurationJaLabel(item.durationSec),
      item.performer,
      content,
      item.programUrl,
      infoStr,
      item.entry?.audioFilePath ?? '',
      item.entry?.status ?? '',
      item.entry?.memo ?? '',
      item.radikoProgramId ?? '',
      item.radikoMasterId ?? '',
    ];
    rows.push(cells.map(escapeCsvCell).join(','));
  }

  return `\uFEFF${rows.join('\r\n')}`;
}
