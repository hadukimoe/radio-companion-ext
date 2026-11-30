/**
 * radiko area IDs (JP1..JP47) follow JIS X 0401 prefecture codes (1=Hokkaido .. 47=Okinawa).
 */
export const RADIKO_AREA_NAMES: Readonly<Record<number, string>> = {
  1: '北海道',
  2: '青森県',
  3: '岩手県',
  4: '宮城県',
  5: '秋田県',
  6: '山形県',
  7: '福島県',
  8: '茨城県',
  9: '栃木県',
  10: '群馬県',
  11: '埼玉県',
  12: '千葉県',
  13: '東京都',
  14: '神奈川県',
  15: '新潟県',
  16: '富山県',
  17: '石川県',
  18: '福井県',
  19: '山梨県',
  20: '長野県',
  21: '岐阜県',
  22: '静岡県',
  23: '愛知県',
  24: '三重県',
  25: '滋賀県',
  26: '京都府',
  27: '大阪府',
  28: '兵庫県',
  29: '奈良県',
  30: '和歌山県',
  31: '鳥取県',
  32: '島根県',
  33: '岡山県',
  34: '広島県',
  35: '山口県',
  36: '徳島県',
  37: '香川県',
  38: '愛媛県',
  39: '高知県',
  40: '福岡県',
  41: '佐賀県',
  42: '長崎県',
  43: '熊本県',
  44: '大分県',
  45: '宮崎県',
  46: '鹿児島県',
  47: '沖縄県',
};

const JP_AREA_REGEX = /^JP(\d+)$/i;

export function parseRadikoAreaNumber(areaId: string): number | null {
  const match = areaId.trim().match(JP_AREA_REGEX);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isInteger(num) ? num : null;
}

export function getRadikoAreaName(areaId: string, fallback?: string): string {
  const num = parseRadikoAreaNumber(areaId);
  if (num != null && RADIKO_AREA_NAMES[num]) {
    return RADIKO_AREA_NAMES[num];
  }
  const trimmedFallback = fallback?.trim();
  if (trimmedFallback && trimmedFallback !== areaId) {
    return trimmedFallback;
  }
  return areaId;
}

export function formatRadikoAreaLabel(areaId: string, areaName?: string): string {
  const resolved = getRadikoAreaName(areaId, areaName);
  if (!areaId) return resolved;
  return resolved !== areaId ? `${resolved} (${areaId})` : areaId;
}

export interface RadikoRegion {
  id: string;
  name: string;
  rangeLabel: string;
  areaNumbers: readonly number[];
}

export const RADIKO_REGIONS: readonly RadikoRegion[] = [
  { id: 'region:1', name: '北海道・東北', rangeLabel: 'JP1–JP7', areaNumbers: [1, 2, 3, 4, 5, 6, 7] },
  { id: 'region:2', name: '関東', rangeLabel: 'JP8–JP14', areaNumbers: [8, 9, 10, 11, 12, 13, 14] },
  { id: 'region:3', name: '北陸・甲信越', rangeLabel: 'JP15–JP20', areaNumbers: [15, 16, 17, 18, 19, 20] },
  { id: 'region:4', name: '中部', rangeLabel: 'JP21–JP24', areaNumbers: [21, 22, 23, 24] },
  { id: 'region:5', name: '近畿', rangeLabel: 'JP25–JP30', areaNumbers: [25, 26, 27, 28, 29, 30] },
  { id: 'region:6', name: '中国・四国', rangeLabel: 'JP31–JP39', areaNumbers: [31, 32, 33, 34, 35, 36, 37, 38, 39] },
  { id: 'region:7', name: '九州・沖縄', rangeLabel: 'JP40–JP47', areaNumbers: [40, 41, 42, 43, 44, 45, 46, 47] },
];

export function matchesRadikoAreaFilter(stationAreaId: string, areaFilter?: string): boolean {
  if (!areaFilter) return true;

  if (areaFilter.startsWith('region:')) {
    const region = RADIKO_REGIONS.find((r) => r.id === areaFilter);
    if (!region) return false;
    const num = parseRadikoAreaNumber(stationAreaId);
    return num != null && region.areaNumbers.includes(num);
  }

  const stationNum = parseRadikoAreaNumber(stationAreaId);
  const filterNum = parseRadikoAreaNumber(areaFilter);
  if (stationNum != null && filterNum != null) {
    return stationNum === filterNum;
  }
  return stationAreaId === areaFilter;
}

export function compareRadikoAreaIds(a: string, b: string): number {
  const numA = parseRadikoAreaNumber(a);
  const numB = parseRadikoAreaNumber(b);
  if (numA != null && numB != null) {
    if (numA !== numB) return numA - numB;
    return a.localeCompare(b);
  }
  if (numA != null) return -1;
  if (numB != null) return 1;
  return a.localeCompare(b);
}
