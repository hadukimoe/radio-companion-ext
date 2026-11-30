import type { RadikoUrlMatch } from '../../shared/types';

const TIMEFREE_REGEX = /#!\/ts\/([A-Za-z0-9_-]+)\/(\d{14})/;
const LIVE_REGEX = /#!\/live\/([A-Za-z0-9_-]+)/;

export function parseRadikoUrl(rawUrl: string): RadikoUrlMatch {
  const tsMatch = rawUrl.match(TIMEFREE_REGEX);
  if (tsMatch) {
    return {
      kind: 'timefree',
      stationId: tsMatch[1],
      ft: tsMatch[2],
    };
  }

  const liveMatch = rawUrl.match(LIVE_REGEX);
  if (liveMatch) {
    return {
      kind: 'live',
      stationId: liveMatch[1],
    };
  }

  return {
    kind: 'other',
    url: rawUrl,
  };
}

export function buildRadikoTimefreeUrl(stationId: string, ft: string): string {
  return `https://radiko.jp/#!/ts/${encodeURIComponent(stationId)}/${encodeURIComponent(ft)}`;
}

export function buildRadikoLiveUrl(stationId: string): string {
  return `https://radiko.jp/#!/live/${encodeURIComponent(stationId)}`;
}
