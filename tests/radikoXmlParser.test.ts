import { beforeAll, describe, expect, it } from 'vitest';
import {
  parseProgramXml,
  parseStationsXml,
  resolveRadikoBroadcastDateCandidates,
} from '../src/providers/radiko/xmlParser';
import { ensureTemporal } from '../src/shared/temporal';

const SAMPLE_REGION_XML = `<?xml version="1.0" encoding="UTF-8" ?>
<region>
  <stations area_id="JP13" area_name="東京都">
    <station>
      <id>TBS</id>
      <name>TBSラジオ</name>
      <href>https://www.tbsradio.jp/</href>
      <logo>https://radiko.jp/v2/static/station/logo/TBS/224x100.png</logo>
    </station>
    <station>
      <id>FMT</id>
      <name>TOKYO FM</name>
      <href>https://www.tfm.co.jp/</href>
      <logo>https://radiko.jp/v2/static/station/logo/FMT/224x100.png</logo>
    </station>
  </stations>
</region>`;

const SAMPLE_PROGRAM_XML = `<?xml version="1.0" encoding="UTF-8"?>
<radiko>
  <stations>
    <station id="TBS">
      <name>TBSラジオ</name>
      <progs>
        <date>20261124</date>
        <prog id="101" master_id="M-101" ft="20261125010000" to="20261125030000" dur="7200">
          <title>JUNK 爆笑問題カーボーイ</title>
          <url>https://www.tbsradio.jp/bakusho/</url>
          <desc>&lt;p&gt;火曜深夜のトーク番組&lt;/p&gt;</desc>
          <info>メール募集中</info>
          <pfm>爆笑問題</pfm>
          <img>https://program-static.cf.radiko.jp/sample.jpg</img>
          <tag>
            <item><name>お笑い</name></item>
            <item><name>トーク</name></item>
          </tag>
        </prog>
      </progs>
    </station>
  </stations>
</radiko>`;

describe('radiko XML parser', () => {
  beforeAll(async () => {
    await ensureTemporal();
  });

  it('parses region station list XML', () => {
    const stations = parseStationsXml(SAMPLE_REGION_XML);
    expect(stations).toHaveLength(2);
    expect(stations[0]).toMatchObject({
      key: 'radiko:TBS',
      provider: 'radiko',
      stationId: 'TBS',
      name: 'TBSラジオ',
      areaId: 'JP13',
      areaName: '東京都',
    });
  });

  it('maps areaName from JP code even when area_name attribute is absent in XML', () => {
    const xmlWithoutAreaName = `<?xml version="1.0" encoding="UTF-8" ?>
      <region>
        <stations area_id="JP41">
          <station>
            <id>FMS</id>
            <name>エフエム佐賀</name>
          </station>
        </stations>
      </region>`;
    const stations = parseStationsXml(xmlWithoutAreaName);
    expect(stations).toHaveLength(1);
    expect(stations[0].areaId).toBe('JP41');
    expect(stations[0].areaName).toBe('佐賀県');
  });

  it('parses program schedule XML and preserves 14-digit ft/to strings', () => {
    const programs = parseProgramXml(SAMPLE_PROGRAM_XML);
    expect(programs).toHaveLength(1);
    expect(programs[0]).toMatchObject({
      id: 'radiko:TBS:20261125010000',
      stationId: 'TBS',
      stationName: 'TBSラジオ',
      radikoProgramId: '101',
      radikoMasterId: 'M-101',
      ft: '20261125010000',
      to: '20261125030000',
      durationSec: 7200,
      title: 'JUNK 爆笑問題カーボーイ',
      performer: '爆笑問題',
      description: '火曜深夜のトーク番組',
      info: 'メール募集中',
      tags: ['お笑い', 'トーク'],
      startAt: '2026-11-25T01:00:00+09:00',
      expiresAt: '2026-12-25T01:00:00+09:00',
    });
  });

  it('resolves broadcast date candidates across 05:00 boundary', () => {
    expect(resolveRadikoBroadcastDateCandidates('20261125010000')).toEqual([
      '20261124',
      '20261125',
    ]);
    expect(resolveRadikoBroadcastDateCandidates('20261125050000')).toEqual(['20261125']);
  });
});
