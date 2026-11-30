import { describe, expect, it } from 'vitest';
import {
  parseLoginCheckPayload,
  type RadikoLoginState,
  resolveEffectiveRetentionDays,
} from '../src/providers/radiko/loginStatus';

function makeLogin(overrides: Partial<RadikoLoginState> = {}): RadikoLoginState {
  return {
    loggedIn: false,
    hasTimefree30: null,
    areafree: false,
    checkedAt: '2026-11-30T21:00:00+09:00',
    source: 'v4',
    ...overrides,
  };
}

describe('radiko login status and retention resolution', () => {
  it('parses logged-out and HTTP error payloads safely', () => {
    expect(parseLoginCheckPayload(null)).toEqual({
      loggedIn: false,
      hasTimefree30: null,
      areafree: false,
    });
    expect(parseLoginCheckPayload({ status: '400' })).toEqual({
      loggedIn: false,
      hasTimefree30: false,
      areafree: false,
    });
  });

  it('parses logged-in payloads with areafree and timefree30 flags', () => {
    expect(
      parseLoginCheckPayload({
        status: '200',
        user_id: 'member123',
        areafree: '1',
        timefree30: '1',
      }),
    ).toEqual({
      loggedIn: true,
      hasTimefree30: true,
      areafree: true,
    });

    expect(
      parseLoginCheckPayload({
        status: '200',
        radiko_session: 'abc',
        areafree: '1',
        timefree30: '0',
      }),
    ).toEqual({
      loggedIn: true,
      hasTimefree30: false,
      areafree: true,
    });
  });

  it('resolves 7 or 30 days according to login status and override mode', () => {
    expect(resolveEffectiveRetentionDays(makeLogin({ loggedIn: false }), 'auto')).toBe(7);
    expect(
      resolveEffectiveRetentionDays(makeLogin({ loggedIn: true, hasTimefree30: false }), 'auto'),
    ).toBe(7);
    expect(
      resolveEffectiveRetentionDays(makeLogin({ loggedIn: true, hasTimefree30: true }), 'auto'),
    ).toBe(30);
    expect(
      resolveEffectiveRetentionDays(makeLogin({ loggedIn: true, hasTimefree30: null }), 'auto'),
    ).toBe(30);

    expect(resolveEffectiveRetentionDays(makeLogin({ loggedIn: false }), 'force30')).toBe(30);
    expect(
      resolveEffectiveRetentionDays(makeLogin({ loggedIn: true, hasTimefree30: true }), 'force7'),
    ).toBe(7);
  });
});
