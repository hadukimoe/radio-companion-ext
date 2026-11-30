import { XMLParser } from 'fast-xml-parser';
import {
  computeExpiresAtIso,
  formatZonedToIsoOffset,
  getRadikoBroadcastDateYmd,
  parseRadikoFtToZoned,
} from '../../shared/temporal';
import type { ProgramRecord, StationRecord } from '../../shared/types';
import { getRadikoAreaName } from './areas';

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  trimValues: true,
});

function toArray<T>(value: T | T[] | undefined | null): T[] {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function asText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  if (value && typeof value === 'object' && '#text' in value) {
    return String((value as { '#text': unknown })['#text'] ?? '').trim();
  }
  return '';
}

function stripHtmlTags(html: string): string {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function parseStationsXml(xml: string): StationRecord[] {
  const doc = xmlParser.parse(xml) as {
    region?: {
      stations?:
        | {
            '@_area_id'?: string;
            '@_area_name'?: string;
            station?: unknown;
          }
        | Array<{
            '@_area_id'?: string;
            '@_area_name'?: string;
            station?: unknown;
          }>;
    };
  };

  const stationsBlocks = toArray(doc?.region?.stations);
  const seen = new Map<string, StationRecord>();

  for (const block of stationsBlocks) {
    const blockAreaId = asText(block?.['@_area_id']);
    const blockAreaName = asText(block?.['@_area_name']);
    const stationList = toArray(block?.station) as Array<Record<string, unknown>>;

    for (const st of stationList) {
      const stationId = asText(st.id);
      if (!stationId) continue;

      const logos = toArray(st.logo as Record<string, unknown> | Array<Record<string, unknown>>);
      const firstLogo = logos.length > 0 ? asText(logos[0]) : '';

      const areaId = asText(st.area_id) || blockAreaId;
      const rawAreaName = asText(st.area_name) || blockAreaName;
      const areaName = getRadikoAreaName(areaId, rawAreaName);

      if (!seen.has(stationId)) {
        seen.set(stationId, {
          key: `radiko:${stationId}`,
          provider: 'radiko',
          stationId,
          name: asText(st.name) || stationId,
          areaId,
          areaName,
          logoUrl: firstLogo,
          homepageUrl: asText(st.href),
          isFavorite: false,
        });
      }
    }
  }

  return Array.from(seen.values());
}

export function parseProgramXml(xml: string, fallbackStationName = ''): ProgramRecord[] {
  const doc = xmlParser.parse(xml) as {
    radiko?: {
      stations?: {
        station?: Record<string, unknown> | Array<Record<string, unknown>>;
      };
    };
  };

  const fetchedAt = formatZonedToIsoOffset(globalThis.Temporal.Now.zonedDateTimeISO('Asia/Tokyo'));
  const stationNodes = toArray(doc?.radiko?.stations?.station);
  const programs: ProgramRecord[] = [];

  for (const stNode of stationNodes) {
    const stationId = asText(stNode['@_id']);
    if (!stationId) continue;
    const stationName = asText(stNode.name) || fallbackStationName || stationId;

    const progsList = toArray(stNode.progs as Record<string, unknown> | Array<Record<string, unknown>>);
    for (const progsNode of progsList) {
      const progItems = toArray(progsNode.prog as Record<string, unknown> | Array<Record<string, unknown>>);
      for (const prog of progItems) {
        const ft = asText(prog['@_ft']);
        const to = asText(prog['@_to']);
        if (!/^\d{14}$/.test(ft) || !/^\d{14}$/.test(to)) continue;

        const dur = Number(asText(prog['@_dur'])) || 0;
        const radikoProgramId = asText(prog['@_id']) || undefined;
        const radikoMasterId = asText(prog['@_master_id']) || undefined;
        const startZdt = parseRadikoFtToZoned(ft);
        const endZdt = parseRadikoFtToZoned(to);

        const tagContainer = prog.tag as { item?: unknown } | undefined;
        const tagItems = toArray(tagContainer?.item) as Array<Record<string, unknown>>;
        const tags = tagItems.map((item) => asText(item.name)).filter(Boolean);

        programs.push({
          id: `radiko:${stationId}:${ft}`,
          provider: 'radiko',
          stationId,
          stationName,
          radikoProgramId,
          radikoMasterId,
          ft,
          to,
          durationSec: dur,
          title: asText(prog.title) || '(タイトル未設定)',
          performer: asText(prog.pfm),
          description: stripHtmlTags(asText(prog.desc)),
          info: stripHtmlTags(asText(prog.info)),
          imageUrl: asText(prog.img),
          programUrl: asText(prog.url),
          tags,
          startAt: formatZonedToIsoOffset(startZdt),
          endAt: formatZonedToIsoOffset(endZdt),
          expiresAt: computeExpiresAtIso(ft, 30),
          fetchedAt,
        });
      }
    }
  }

  return programs;
}

export function resolveRadikoBroadcastDateCandidates(ft: string): string[] {
  const zdt = parseRadikoFtToZoned(ft);
  const primary = getRadikoBroadcastDateYmd(zdt);
  const calendarDate = `${String(zdt.year).padStart(4, '0')}${String(zdt.month).padStart(2, '0')}${String(zdt.day).padStart(2, '0')}`;
  return primary === calendarDate ? [primary] : [primary, calendarDate];
}
