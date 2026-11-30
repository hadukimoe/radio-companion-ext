import type { Temporal as TemporalNamespace } from 'temporal-polyfill';

export const TOKYO_TZ = 'Asia/Tokyo';

declare global {
  // eslint-disable-next-line no-var
  var Temporal: typeof TemporalNamespace;
}

export async function ensureTemporal(): Promise<typeof TemporalNamespace> {
  if (typeof globalThis.Temporal === 'undefined') {
    const polyfill = await import('temporal-polyfill');
    globalThis.Temporal = polyfill.Temporal;
  }
  return globalThis.Temporal;
}

function getTemporal(): typeof TemporalNamespace {
  if (typeof globalThis.Temporal === 'undefined') {
    throw new Error('Temporal is not initialized. Call await ensureTemporal() at startup.');
  }
  return globalThis.Temporal;
}

export function parseRadikoFtToZoned(ft: string): TemporalNamespace.ZonedDateTime {
  const T = getTemporal();
  if (!/^\d{14}$/.test(ft)) {
    throw new Error(`Invalid radiko timestamp: ${ft}`);
  }
  const year = Number(ft.slice(0, 4));
  const month = Number(ft.slice(4, 6));
  const day = Number(ft.slice(6, 8));
  const hour = Number(ft.slice(8, 10));
  const minute = Number(ft.slice(10, 12));
  const second = Number(ft.slice(12, 14));

  return T.PlainDate.from({ year, month, day })
    .toPlainDateTime({ hour, minute, second })
    .toZonedDateTime(TOKYO_TZ);
}

export function formatZonedToIsoOffset(zdt: TemporalNamespace.ZonedDateTime): string {
  return zdt.toString({ timeZoneName: 'never' });
}

export function computeExpiresAtIso(ft: string, days = 30): string {
  const start = parseRadikoFtToZoned(ft);
  return formatZonedToIsoOffset(start.add({ days }));
}

export function getRadikoBroadcastDateYmd(zdt: TemporalNamespace.ZonedDateTime): string {
  const effective = zdt.hour < 5 ? zdt.subtract({ days: 1 }) : zdt;
  return `${String(effective.year).padStart(4, '0')}${String(effective.month).padStart(2, '0')}${String(effective.day).padStart(2, '0')}`;
}

export function getPastBroadcastDatesYmd(
  days: number,
  nowOverride?: TemporalNamespace.ZonedDateTime,
): string[] {
  const T = getTemporal();
  const clamped = Math.max(1, Math.min(30, Math.floor(days)));
  const now = nowOverride ?? T.Now.zonedDateTimeISO(TOKYO_TZ);
  const todayStr = getRadikoBroadcastDateYmd(now);
  const baseDate = T.PlainDate.from({
    year: Number(todayStr.slice(0, 4)),
    month: Number(todayStr.slice(4, 6)),
    day: Number(todayStr.slice(6, 8)),
  });
  const result: string[] = [];
  for (let i = 0; i < clamped; i += 1) {
    const d = baseDate.subtract({ days: i });
    result.push(
      `${String(d.year).padStart(4, '0')}${String(d.month).padStart(2, '0')}${String(d.day).padStart(2, '0')}`,
    );
  }
  return result;
}

export type ExpiryUrgency = 'expired' | 'urgent' | 'soon' | 'normal';

export interface RemainingTimeInfo {
  isExpired: boolean;
  urgency: ExpiryUrgency;
  label: string;
  isoDuration: string;
  totalMinutes: number;
}

function formatDurationJa(duration: TemporalNamespace.Duration): string {
  const IntlWithDuration = Intl as unknown as {
    DurationFormat?: new (
      locale?: string,
      options?: { style?: 'long' | 'short' | 'narrow' | 'digital' },
    ) => { format: (d: TemporalNamespace.Duration) => string };
  };
  if (typeof IntlWithDuration.DurationFormat === 'function') {
    return new IntlWithDuration.DurationFormat('ja-JP', { style: 'short' }).format(duration);
  }
  return duration.toLocaleString('ja-JP', { style: 'short' });
}

export function getRemainingTimeInfo(
  expiresAtIso: string,
  nowOverride?: TemporalNamespace.ZonedDateTime,
): RemainingTimeInfo {
  const T = getTemporal();
  const now = nowOverride ?? T.Now.zonedDateTimeISO(TOKYO_TZ);
  const end = T.Instant.from(expiresAtIso).toZonedDateTimeISO(TOKYO_TZ);

  const diff = now.until(end, { largestUnit: 'day', smallestUnit: 'minute' });
  const totalDiff = now.until(end, { largestUnit: 'minute', smallestUnit: 'minute' });
  const totalMinutes = totalDiff.minutes;

  if (diff.sign <= 0) {
    return {
      isExpired: true,
      urgency: 'expired',
      label: '期限切れ',
      isoDuration: 'PT0M',
      totalMinutes,
    };
  }

  let urgency: ExpiryUrgency = 'normal';
  if (diff.days < 3) {
    urgency = 'urgent';
  } else if (diff.days < 7) {
    urgency = 'soon';
  }

  const displayDuration =
    diff.days >= 1
      ? T.Duration.from({ days: diff.days, hours: diff.hours })
      : T.Duration.from({ hours: diff.hours, minutes: diff.minutes });

  return {
    isExpired: false,
    urgency,
    label: `残り ${formatDurationJa(displayDuration)}`,
    isoDuration: diff.toString(),
    totalMinutes,
  };
}

export function getProgramRemainingTimeInfo(
  ft: string,
  retentionDays: 7 | 30,
  nowOverride?: TemporalNamespace.ZonedDateTime,
): RemainingTimeInfo {
  const expiresAtIso = computeExpiresAtIso(ft, retentionDays);
  return getRemainingTimeInfo(expiresAtIso, nowOverride);
}

export function formatBroadcastRangeJa(startAtIso: string, endAtIso: string): string {
  const T = getTemporal();
  const start = T.Instant.from(startAtIso).toZonedDateTimeISO(TOKYO_TZ);
  const end = T.Instant.from(endAtIso).toZonedDateTimeISO(TOKYO_TZ);
  const weekdays = ['月', '火', '水', '木', '金', '土', '日'];
  const wd = weekdays[start.dayOfWeek - 1] ?? '';
  const mm = String(start.month).padStart(2, '0');
  const dd = String(start.day).padStart(2, '0');
  const sh = String(start.hour).padStart(2, '0');
  const sm = String(start.minute).padStart(2, '0');
  const eh = String(end.hour).padStart(2, '0');
  const em = String(end.minute).padStart(2, '0');
  return `${start.year}/${mm}/${dd}(${wd}) ${sh}:${sm}–${eh}:${em}`;
}
