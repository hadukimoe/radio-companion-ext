import { ensureTemporal, getRadikoBroadcastDateYmd, TOKYO_TZ } from '../../shared/temporal';
import type { ProgramRecord, StationRecord } from '../../shared/types';
import type { RadioProvider } from '../types';
import {
  parseProgramXml,
  parseStationsXml,
  resolveRadikoBroadcastDateCandidates,
} from './xmlParser';

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchXmlText(url: string, signal?: AbortSignal): Promise<string> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      Accept: 'application/xml, text/xml, */*',
    },
    signal,
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return await res.text();
}

export class RadikoProvider implements RadioProvider {
  readonly id = 'radiko' as const;
  readonly displayName = 'radiko';

  async fetchStations(signal?: AbortSignal): Promise<StationRecord[]> {
    await ensureTemporal();
    const xml = await fetchXmlText('https://radiko.jp/v3/station/region/full.xml', signal);
    return parseStationsXml(xml);
  }

  async fetchWeeklyPrograms(stationId: string, signal?: AbortSignal): Promise<ProgramRecord[]> {
    await ensureTemporal();
    const url = `https://radiko.jp/v3/program/station/weekly/${encodeURIComponent(stationId)}.xml`;
    const xml = await fetchXmlText(url, signal);
    return parseProgramXml(xml);
  }

  async fetchDatePrograms(
    stationId: string,
    dateYmd: string,
    signal?: AbortSignal,
  ): Promise<ProgramRecord[]> {
    await ensureTemporal();
    const url = `https://radiko.jp/v3/program/station/date/${encodeURIComponent(dateYmd)}/${encodeURIComponent(stationId)}.xml`;
    const xml = await fetchXmlText(url, signal);
    return parseProgramXml(xml);
  }

  async findProgramByFt(
    stationId: string,
    ft: string,
    signal?: AbortSignal,
  ): Promise<ProgramRecord | null> {
    await ensureTemporal();
    const candidates = resolveRadikoBroadcastDateCandidates(ft);
    for (const dateYmd of candidates) {
      try {
        const list = await this.fetchDatePrograms(stationId, dateYmd, signal);
        const found = list.find((p) => p.ft === ft);
        if (found) return found;
      } catch (err) {
        if ((err as Error).name === 'AbortError') throw err;
      }
    }

    try {
      const weekly = await this.fetchWeeklyPrograms(stationId, signal);
      return weekly.find((p) => p.ft === ft) ?? null;
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      return null;
    }
  }

  async findCurrentLiveProgram(
    stationId: string,
    signal?: AbortSignal,
  ): Promise<ProgramRecord | null> {
    const T = await ensureTemporal();
    const now = T.Now.zonedDateTimeISO(TOKYO_TZ);
    const todayYmd = getRadikoBroadcastDateYmd(now);

    try {
      const list = await this.fetchDatePrograms(stationId, todayYmd, signal);
      const nowEpoch = now.epochMilliseconds;
      const match = list.find((p) => {
        const startMs = T.Instant.from(p.startAt).epochMilliseconds;
        const endMs = T.Instant.from(p.endAt).epochMilliseconds;
        return startMs <= nowEpoch && nowEpoch < endMs;
      });
      return match ?? null;
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      return null;
    }
  }
}
