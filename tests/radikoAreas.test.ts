import { describe, expect, it } from 'vitest';
import {
  compareRadikoAreaIds,
  formatRadikoAreaLabel,
  getRadikoAreaName,
  matchesRadikoAreaFilter,
  RADIKO_AREA_NAMES,
} from '../src/providers/radiko/areas';

describe('radiko area mapping and sorting', () => {
  it('covers all 47 prefectures (JP1..JP47)', () => {
    expect(Object.keys(RADIKO_AREA_NAMES)).toHaveLength(47);
    expect(getRadikoAreaName('JP1')).toBe('北海道');
    expect(getRadikoAreaName('JP01')).toBe('北海道');
    expect(getRadikoAreaName('JP13')).toBe('東京都');
    expect(getRadikoAreaName('JP41')).toBe('佐賀県');
    expect(getRadikoAreaName('JP47')).toBe('沖縄県');
  });

  it('formats area labels as 地域名 (JPxx)', () => {
    expect(formatRadikoAreaLabel('JP1', 'JP1')).toBe('北海道 (JP1)');
    expect(formatRadikoAreaLabel('JP13')).toBe('東京都 (JP13)');
    expect(formatRadikoAreaLabel('JP41')).toBe('佐賀県 (JP41)');
  });

  it('sorts area IDs numerically rather than lexicographically', () => {
    const input = ['JP10', 'JP2', 'JP1', 'JP47', 'JP13', 'JP41'];
    expect([...input].sort(compareRadikoAreaIds)).toEqual([
      'JP1',
      'JP2',
      'JP10',
      'JP13',
      'JP41',
      'JP47',
    ]);
  });

  it('matches both prefecture codes and regional blocks', () => {
    expect(matchesRadikoAreaFilter('JP13', '')).toBe(true);
    expect(matchesRadikoAreaFilter('JP13', 'JP13')).toBe(true);
    expect(matchesRadikoAreaFilter('JP13', 'JP14')).toBe(false);
    expect(matchesRadikoAreaFilter('JP13', 'region:2')).toBe(true); // Kanto
    expect(matchesRadikoAreaFilter('JP14', 'region:2')).toBe(true);
    expect(matchesRadikoAreaFilter('JP27', 'region:2')).toBe(false); // Osaka
    expect(matchesRadikoAreaFilter('JP27', 'region:5')).toBe(true); // Kinki
  });
});
