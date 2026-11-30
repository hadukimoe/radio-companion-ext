import { beforeAll, describe, expect, it } from 'vitest';
import {
  computeExpiresAtIso,
  ensureTemporal,
  getPastBroadcastDatesYmd,
  getRadikoBroadcastDateYmd,
  getRemainingTimeInfo,
  parseRadikoFtToZoned,
  TOKYO_TZ,
} from '../src/shared/temporal';

describe('temporal utilities', () => {
  beforeAll(async () => {
    await ensureTemporal();
  });

  it('parses radiko ft into Asia/Tokyo ZonedDateTime and computes +30 days expiry', () => {
    const start = parseRadikoFtToZoned('20261101050000');
    expect(start.year).toBe(2026);
    expect(start.month).toBe(11);
    expect(start.day).toBe(1);
    expect(start.hour).toBe(5);
    expect(start.timeZoneId).toBe(TOKYO_TZ);

    const expires = computeExpiresAtIso('20261101050000', 30);
    expect(expires).toBe('2026-12-01T05:00:00+09:00');
  });

  it('handles radiko 05:00 JST day boundary correctly', () => {
    const T = globalThis.Temporal;
    const lateNight = T.PlainDateTime.from('2026-11-10T01:30:00').toZonedDateTime(TOKYO_TZ);
    const earlyMorning = T.PlainDateTime.from('2026-11-10T05:00:00').toZonedDateTime(TOKYO_TZ);

    expect(getRadikoBroadcastDateYmd(lateNight)).toBe('20261109');
    expect(getRadikoBroadcastDateYmd(earlyMorning)).toBe('20261110');

    const past3 = getPastBroadcastDatesYmd(3, lateNight);
    expect(past3).toEqual(['20261109', '20261108', '20261107']);
  });

  it('computes urgency levels and Japanese formatted remaining time', () => {
    const T = globalThis.Temporal;
    const now = T.PlainDateTime.from('2026-11-28T12:00:00').toZonedDateTime(TOKYO_TZ);

    const urgent = getRemainingTimeInfo('2026-11-30T12:00:00+09:00', now);
    expect(urgent.isExpired).toBe(false);
    expect(urgent.urgency).toBe('urgent');
    expect(urgent.label).toContain('残り');

    const soon = getRemainingTimeInfo('2026-12-03T12:00:00+09:00', now);
    expect(soon.urgency).toBe('soon');

    const normal = getRemainingTimeInfo('2026-12-15T12:00:00+09:00', now);
    expect(normal.urgency).toBe('normal');

    const expired = getRemainingTimeInfo('2026-11-28T11:59:00+09:00', now);
    expect(expired.isExpired).toBe(true);
    expect(expired.urgency).toBe('expired');
    expect(expired.label).toBe('期限切れ');
  });
});
