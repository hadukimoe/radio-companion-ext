import { getRadikoBroadcastDateYmd, parseRadikoFtToZoned } from './temporal';
import type {
  BroadcastSlot,
  FavoriteSeriesRecord,
  ProgramRecord,
  SameDayPartSummary,
} from './types';

const WEEKDAYS_JA = ['月', '火', '水', '木', '金', '土', '日'];

const PART_SUFFIX_PATTERNS: readonly RegExp[] = [
  /[\s　]*[（(【\[]?\s*(?:Part|PART|part|Ｐａｒｔ|パート)\s*\.?\s*[0-9０-９]+\s*[）)】\]]?$/u,
  /[\s　]*第[0-9０-９一二三四五]+(?:部|パート)$/u,
  /[\s　]*[（(【\[]\s*(?:前半|後半|前編|後編|[0-9０-９]{1,2})\s*[）)】\]]$/u,
  /[\s　]*[①②③④⑤⑥⑦⑧⑨]$/u,
];

const KANJI_PART_NUMBERS: Readonly<Record<string, number>> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
};

const CIRCLED_PART_NUMBERS: Readonly<Record<string, number>> = {
  '①': 1,
  '②': 2,
  '③': 3,
  '④': 4,
  '⑤': 5,
  '⑥': 6,
  '⑦': 7,
  '⑧': 8,
  '⑨': 9,
};

export interface PartInfo {
  baseTitle: string;
  partNumber: number | null;
  hasExplicitPart: boolean;
}

function parseExplicitTrailingPartNumber(title: string): number | null {
  const trimmed = title.trim();
  if (!trimmed) return null;

  const partMatch = trimmed.match(
    /[\s　]*[（(【\[]?\s*(?:Part|PART|part|Ｐａｒｔ|パート)\s*\.?\s*([0-9０-９]{1,2})\s*[）)】\]]?$/u,
  );
  if (partMatch) {
    const n = Number(partMatch[1].normalize('NFKC'));
    return Number.isInteger(n) && n >= 1 ? n : null;
  }

  const daiMatch = trimmed.match(/[\s　]*第([0-9０-９一二三四五]+)(?:部|パート)$/u);
  if (daiMatch) {
    const raw = daiMatch[1];
    const n = raw in KANJI_PART_NUMBERS ? KANJI_PART_NUMBERS[raw] : Number(raw.normalize('NFKC'));
    return Number.isInteger(n) && n >= 1 ? n : null;
  }

  const bracketNumMatch = trimmed.match(/[\s　]*[（(【\[]\s*([0-9０-９]{1,2})\s*[）)】\]]$/u);
  if (bracketNumMatch) {
    const n = Number(bracketNumMatch[1].normalize('NFKC'));
    return Number.isInteger(n) && n >= 1 ? n : null;
  }

  const halfMatch = trimmed.match(/[\s　]*[（(【\[]\s*(前半|後半|前編|後編)\s*[）)】\]]$/u);
  if (halfMatch) {
    return halfMatch[1] === '前半' || halfMatch[1] === '前編' ? 1 : 2;
  }

  const circledMatch = trimmed.match(/[\s　]*([①②③④⑤⑥⑦⑧⑨])$/u);
  if (circledMatch) {
    return CIRCLED_PART_NUMBERS[circledMatch[1]] ?? null;
  }

  return null;
}

export function extractPartInfo(title: string): PartInfo {
  const baseTitle = stripPartSuffix(title);
  const partNumber = baseTitle !== title.trim() ? parseExplicitTrailingPartNumber(title) : null;
  return {
    baseTitle,
    partNumber,
    hasExplicitPart: partNumber !== null,
  };
}

/**
 * 番組名末尾の分割表記（「Part1」「Part 2」「第1部」「(1)」「（前半）」など）を取り除く。
 * 取り除いた結果が空になる場合は元の文字列を返す。
 */
export function stripPartSuffix(title: string): string {
  let current = title.trim();
  if (!current) return '';

  let changed = true;
  while (changed) {
    changed = false;
    for (const pattern of PART_SUFFIX_PATTERNS) {
      const next = current.replace(pattern, '').trim();
      if (next && next !== current) {
        current = next;
        changed = true;
      }
    }
  }
  return current;
}

export function normalizeTitleForSeries(text: string): string {
  return text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function extractBroadcastSlotFromFt(ft: string): BroadcastSlot | null {
  if (!/^\d{14}$/.test(ft)) return null;
  try {
    const start = parseRadikoFtToZoned(ft);
    const isBefore5am = start.hour < 5;
    const radikoDay = isBefore5am ? start.subtract({ days: 1 }) : start;
    const radikoHour = isBefore5am ? start.hour + 24 : start.hour;
    const hh = String(radikoHour).padStart(2, '0');
    const mm = String(start.minute).padStart(2, '0');
    return {
      weekday: radikoDay.dayOfWeek,
      startTime: `${hh}:${mm}`,
    };
  } catch {
    return null;
  }
}

export function formatBroadcastSlotJa(slot: BroadcastSlot): string {
  const wd = WEEKDAYS_JA[slot.weekday - 1] ?? '';
  return `${wd} ${slot.startTime}`.trim();
}

export function mergeBroadcastSlots(
  existing?: BroadcastSlot[],
  incoming?: BroadcastSlot[],
): BroadcastSlot[] {
  const map = new Map<string, BroadcastSlot>();
  for (const list of [existing, incoming]) {
    if (!list) continue;
    for (const slot of list) {
      if (!slot || typeof slot.weekday !== 'number' || !slot.startTime) continue;
      const key = `${slot.weekday}:${slot.startTime}`;
      if (!map.has(key)) {
        map.set(key, { weekday: slot.weekday, startTime: slot.startTime });
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    if (a.weekday !== b.weekday) return a.weekday - b.weekday;
    return a.startTime.localeCompare(b.startTime);
  });
}

export type FavoriteSeriesMatchReason = 'master_id' | 'title' | 'slot_only';

export interface FavoriteSeriesMatchResult {
  matched: boolean;
  reason: FavoriteSeriesMatchReason | null;
}

export function evaluateFavoriteSeriesMatch(
  program: Pick<ProgramRecord, 'provider' | 'stationId' | 'title' | 'ft' | 'radikoMasterId'>,
  series: Pick<
    FavoriteSeriesRecord,
    'provider' | 'stationId' | 'title' | 'matchMode' | 'radikoMasterId' | 'slots' | 'trackBySlot'
  >,
): FavoriteSeriesMatchResult {
  if (program.provider !== series.provider || program.stationId !== series.stationId) {
    return { matched: false, reason: null };
  }

  const seriesMasterId = series.radikoMasterId?.trim();
  const progMasterId = program.radikoMasterId?.trim();
  if (seriesMasterId && progMasterId && seriesMasterId === progMasterId) {
    return { matched: true, reason: 'master_id' };
  }

  const seriesNorm = normalizeTitleForSeries(series.title);
  const seriesBase = normalizeTitleForSeries(stripPartSuffix(series.title));
  const progNorm = normalizeTitleForSeries(program.title);
  const progBase = normalizeTitleForSeries(stripPartSuffix(program.title));

  if (seriesNorm) {
    const titleMatched =
      series.matchMode === 'exact'
        ? progNorm === seriesNorm || (seriesBase.length > 0 && progBase === seriesBase)
        : progNorm.includes(seriesNorm) || (seriesBase.length > 0 && progNorm.includes(seriesBase));

    if (titleMatched) {
      return { matched: true, reason: 'title' };
    }
  }

  if (series.trackBySlot && series.slots && series.slots.length > 0) {
    const progSlot = extractBroadcastSlotFromFt(program.ft);
    if (
      progSlot &&
      series.slots.some(
        (s) => s.weekday === progSlot.weekday && s.startTime === progSlot.startTime,
      )
    ) {
      return { matched: true, reason: 'slot_only' };
    }
  }

  return { matched: false, reason: null };
}

export function matchesFavoriteSeries(
  program: Pick<ProgramRecord, 'provider' | 'stationId' | 'title' | 'ft' | 'radikoMasterId'>,
  series: Pick<
    FavoriteSeriesRecord,
    'provider' | 'stationId' | 'title' | 'matchMode' | 'radikoMasterId' | 'slots' | 'trackBySlot'
  >,
): boolean {
  return evaluateFavoriteSeriesMatch(program, series).matched;
}

export function isDirectFavoriteSeriesMatch(
  program: Pick<ProgramRecord, 'provider' | 'stationId' | 'title' | 'ft' | 'radikoMasterId'>,
  series: Pick<
    FavoriteSeriesRecord,
    'provider' | 'stationId' | 'title' | 'matchMode' | 'radikoMasterId' | 'slots' | 'trackBySlot'
  >,
): boolean {
  const { reason } = evaluateFavoriteSeriesMatch(program, series);
  return reason === 'master_id' || reason === 'title';
}

export function buildSameDayPartMap(
  programs: Array<Pick<ProgramRecord, 'id' | 'provider' | 'stationId' | 'ft' | 'title'>>,
): Map<string, SameDayPartSummary> {
  interface PartCandidate {
    id: string;
    ft: string;
    broadcastDate: string;
    baseTitle: string;
    partNumber: number | null;
    hasExplicitPart: boolean;
  }

  const groups = new Map<string, PartCandidate[]>();

  for (const p of programs) {
    if (!/^\d{14}$/.test(p.ft)) continue;
    let broadcastDate: string;
    try {
      broadcastDate = getRadikoBroadcastDateYmd(parseRadikoFtToZoned(p.ft));
    } catch {
      continue;
    }

    const info = extractPartInfo(p.title);
    const normBase = normalizeTitleForSeries(info.baseTitle);
    if (!normBase) continue;

    const groupKey = `${p.provider}:${p.stationId}:${broadcastDate}:${normBase}`;
    const list = groups.get(groupKey);
    const candidate: PartCandidate = {
      id: p.id,
      ft: p.ft,
      broadcastDate,
      baseTitle: info.baseTitle,
      partNumber: info.partNumber,
      hasExplicitPart: info.hasExplicitPart,
    };
    if (list) {
      list.push(candidate);
    } else {
      groups.set(groupKey, [candidate]);
    }
  }

  const result = new Map<string, SameDayPartSummary>();

  for (const group of groups.values()) {
    if (!group.some((item) => item.hasExplicitPart)) continue;

    group.sort((a, b) => a.ft.localeCompare(b.ft));

    if (group.length === 1) {
      const only = group[0];
      const partNumber = only.partNumber!;
      if (partNumber === 1) {
        result.set(only.id, {
          broadcastDate: only.broadcastDate,
          baseTitle: only.baseTitle,
          partNumber: 1,
          totalParts: 1,
          isSequential: true,
          missingParts: [],
          label: 'Part 1（同日他パート未取得）',
        });
      } else {
        const missingParts: number[] = [];
        for (let n = 1; n < partNumber; n += 1) {
          missingParts.push(n);
        }
        result.set(only.id, {
          broadcastDate: only.broadcastDate,
          baseTitle: only.baseTitle,
          partNumber,
          totalParts: partNumber,
          isSequential: false,
          missingParts,
          label: `Part ${partNumber}（Part${missingParts.join(',')}未取得）`,
        });
      }
      continue;
    }

    const hasExplicitOne = group.some((item) => item.partNumber === 1);
    const twoPlusFts = group
      .filter((item) => item.partNumber !== null && item.partNumber >= 2)
      .map((item) => item.ft);
    const earliestTwoPlusFt = twoPlusFts.length > 0 ? twoPlusFts[0] : null;

    const assigned: Array<PartCandidate & { effectivePartNumber: number }> = [];
    for (const item of group) {
      if (item.partNumber !== null) {
        assigned.push({ ...item, effectivePartNumber: item.partNumber });
      } else if (!hasExplicitOne && earliestTwoPlusFt && item.ft < earliestTwoPlusFt) {
        // 1部が無印で後ろにPart2以降があるパターン（例: 「あなたとハッピー！」→ 別番組 → 「Part 2」）
        assigned.push({ ...item, effectivePartNumber: 1 });
      }
    }

    if (assigned.length === 0) continue;

    const present = new Set(assigned.map((a) => a.effectivePartNumber));
    const maxPart = Math.max(...present);
    const missingParts: number[] = [];
    for (let n = 1; n <= maxPart; n += 1) {
      if (!present.has(n)) {
        missingParts.push(n);
      }
    }
    const isSequential = missingParts.length === 0;

    for (const item of assigned) {
      const partNumber = item.effectivePartNumber;
      const label = isSequential
        ? `同日パート ${partNumber}/${maxPart}`
        : `同日パート ${partNumber}/${maxPart}（Part${missingParts.join(',')}欠け）`;

      result.set(item.id, {
        broadcastDate: item.broadcastDate,
        baseTitle: item.baseTitle,
        partNumber,
        totalParts: maxPart,
        isSequential,
        missingParts,
        label,
      });
    }
  }

  return result;
}
