import { describe, expect, it } from 'vitest';
import {
  buildRadikoLiveUrl,
  buildRadikoTimefreeUrl,
  parseRadikoUrl,
} from '../src/providers/radiko/urlParser';

describe('radiko URL parser', () => {
  it('parses timefree URLs', () => {
    expect(parseRadikoUrl('https://radiko.jp/#!/ts/TBS/20261125010000')).toEqual({
      kind: 'timefree',
      stationId: 'TBS',
      ft: '20261125010000',
    });
  });

  it('parses live URLs', () => {
    expect(parseRadikoUrl('https://radiko.jp/#!/live/FMT')).toEqual({
      kind: 'live',
      stationId: 'FMT',
    });
  });

  it('falls back to other for top/search pages', () => {
    expect(parseRadikoUrl('https://radiko.jp/#!/top')).toEqual({
      kind: 'other',
      url: 'https://radiko.jp/#!/top',
    });
  });

  it('builds canonical radiko URLs', () => {
    expect(buildRadikoTimefreeUrl('LFR', '20261129010000')).toBe(
      'https://radiko.jp/#!/ts/LFR/20261129010000',
    );
    expect(buildRadikoLiveUrl('QRR')).toBe('https://radiko.jp/#!/live/QRR');
  });
});
