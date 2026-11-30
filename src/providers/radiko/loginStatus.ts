import { ensureTemporal, formatZonedToIsoOffset, TOKYO_TZ } from '../../shared/temporal';

export type RetentionMode = 'auto' | 'force30' | 'force7';

export interface RadikoLoginState {
  loggedIn: boolean;
  hasTimefree30: boolean | null;
  areafree: boolean;
  checkedAt: string;
  source: 'v4' | 'ap' | 'fallback';
}

function isTruthyFlag(val: unknown): boolean {
  return val === '1' || val === 1 || val === true || val === 'true';
}

function isFalsyFlag(val: unknown): boolean {
  return val === '0' || val === 0 || val === false || val === 'false';
}

function hasNonEmptyString(val: unknown): boolean {
  return typeof val === 'string' && val.trim().length > 0;
}

export function parseLoginCheckPayload(data: unknown): {
  loggedIn: boolean;
  hasTimefree30: boolean | null;
  areafree: boolean;
} {
  if (!data || typeof data !== 'object') {
    return { loggedIn: false, hasTimefree30: null, areafree: false };
  }

  const obj = data as Record<string, unknown>;
  const statusStr = obj.status != null ? String(obj.status) : '';
  if (statusStr === '400' || statusStr === '401' || statusStr === '403') {
    return { loggedIn: false, hasTimefree30: false, areafree: false };
  }

  const hasIdentity =
    hasNonEmptyString(obj.radiko_session) ||
    hasNonEmptyString(obj.user_id) ||
    hasNonEmptyString(obj.member_id) ||
    hasNonEmptyString(obj.id);

  const loggedIn = statusStr === '200' || hasIdentity;
  if (!loggedIn) {
    return { loggedIn: false, hasTimefree30: false, areafree: false };
  }

  const areafree = isTruthyFlag(obj.areafree);

  const tf30Raw =
    obj.timefree30 !== undefined
      ? obj.timefree30
      : obj.time_free_30 !== undefined
        ? obj.time_free_30
        : obj.timefree_30;

  let hasTimefree30: boolean | null = null;
  if (isTruthyFlag(tf30Raw)) {
    hasTimefree30 = true;
  } else if (isFalsyFlag(tf30Raw)) {
    hasTimefree30 = false;
  }

  return { loggedIn, hasTimefree30, areafree };
}

async function queryLoginEndpoint(
  url: string,
  source: 'v4' | 'ap',
  signal?: AbortSignal,
): Promise<RadikoLoginState | null> {
  try {
    const res = await fetch(url, {
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json, text/plain, */*' },
      signal,
    });

    const checkedAt = formatZonedToIsoOffset(globalThis.Temporal.Now.zonedDateTimeISO(TOKYO_TZ));

    if (res.status === 400 || res.status === 401 || res.status === 403) {
      return {
        loggedIn: false,
        hasTimefree30: false,
        areafree: false,
        checkedAt,
        source,
      };
    }

    if (!res.ok) {
      return null;
    }

    const text = await res.text();
    if (!text.trim()) {
      return null;
    }

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return null;
    }

    const parsed = parseLoginCheckPayload(json);
    return {
      loggedIn: parsed.loggedIn,
      hasTimefree30: parsed.hasTimefree30,
      areafree: parsed.areafree,
      checkedAt,
      source,
    };
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    return null;
  }
}

export async function checkRadikoLoginStatus(signal?: AbortSignal): Promise<RadikoLoginState> {
  await ensureTemporal();

  const v4 = await queryLoginEndpoint(
    'https://radiko.jp/v4/api/member/login/check',
    'v4',
    signal,
  );
  if (v4) return v4;

  const ap = await queryLoginEndpoint(
    'https://radiko.jp/ap/member/webapi/member/login/check',
    'ap',
    signal,
  );
  if (ap) return ap;

  return {
    loggedIn: false,
    hasTimefree30: null,
    areafree: false,
    checkedAt: formatZonedToIsoOffset(globalThis.Temporal.Now.zonedDateTimeISO(TOKYO_TZ)),
    source: 'fallback',
  };
}

export function resolveEffectiveRetentionDays(
  login: RadikoLoginState,
  mode: RetentionMode,
): 7 | 30 {
  if (mode === 'force30') return 30;
  if (mode === 'force7') return 7;
  if (!login.loggedIn) return 7;
  if (login.hasTimefree30 === false) return 7;
  return 30;
}
