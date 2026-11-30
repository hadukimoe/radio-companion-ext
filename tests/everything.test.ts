import { describe, expect, it } from 'vitest';
import {
  buildEverythingFallbackQuery,
  parseEverythingSearchResponse,
} from '../src/integrations/everything';

describe('Everything HTTP search parser', () => {
  const sampleResponse = {
    totalResults: 4,
    results: [
      {
        type: 'folder',
        name: '南條愛乃とおしゃべりな夜(BAYFM78)(20261128-0100)',
        path: 'D:\\RadioArchive',
      },
      {
        type: 'file',
        name: '南條愛乃とおしゃべりな夜(BAYFM78)(20261128-0100).txt',
        path: 'C:\\Users\\user\\Downloads',
      },
      {
        type: 'file',
        name: '南條愛乃とおしゃべりな夜(BAYFM78)(20261128-0100).m4a',
        path: 'C:\\Users\\user\\Downloads',
      },
      {
        type: 'file',
        name: '南條愛乃とおしゃべりな夜(BAYFM78)(20261128-0100).m4a',
        path: 'D:\\RadioArchive\\BAYFM78',
      },
    ],
  };

  it('ignores folders and non-audio extensions and picks priority folder first', () => {
    const matched = parseEverythingSearchResponse(
      sampleResponse,
      ['南條愛乃とおしゃべりな夜(BAYFM78)(20261128-0100)'],
      ['m4a', 'mp3'],
      ['D:\\RadioArchive', 'C:\\Users\\user\\Downloads'],
    );
    expect(matched).toBe(
      'D:\\RadioArchive\\BAYFM78\\南條愛乃とおしゃべりな夜(BAYFM78)(20261128-0100).m4a',
    );
  });

  it('falls back to first matching audio file when priority folders are empty', () => {
    const matched = parseEverythingSearchResponse(
      sampleResponse,
      ['南條愛乃とおしゃべりな夜(BAYFM78)(20261128-0100)'],
      ['m4a', 'mp3'],
      [],
    );
    expect(matched).toBe(
      'C:\\Users\\user\\Downloads\\南條愛乃とおしゃべりな夜(BAYFM78)(20261128-0100).m4a',
    );
  });

  it('returns null when no exact filename stem matches', () => {
    const matched = parseEverythingSearchResponse(
      sampleResponse,
      ['別の番組(BAYFM78)(20261128-0100)'],
      ['m4a', 'mp3'],
      [],
    );
    expect(matched).toBeNull();
  });

  it('matches full-width parentheses and nested priority folder recursively', () => {
    const fullWidthResponse = {
      totalResults: 1,
      results: [
        {
          type: 'file',
          name: '南條愛乃とおしゃべりな夜（BAYFM78）（20261128-0100）.aac',
          path: 'I:\\radio\\南條愛乃とおしゃべりな夜',
        },
      ],
    };
    const matched = parseEverythingSearchResponse(
      fullWidthResponse,
      ['南條愛乃とおしゃべりな夜(BAYFM78)(20261128-0100)'],
      ['m4a', 'mp3', 'aac'],
      ['I:\\radio'],
    );
    expect(matched).toBe(
      'I:\\radio\\南條愛乃とおしゃべりな夜\\南條愛乃とおしゃべりな夜（BAYFM78）（20261128-0100）.aac',
    );
  });

  it('matches when spaces appear around parentheses in filename', () => {
    const spacedResponse = {
      totalResults: 1,
      results: [
        {
          type: 'file',
          name: '南條愛乃とおしゃべりな夜 (BAYFM78) (20261128-0100).aac',
          path: 'I:\\radio\\南條愛乃とおしゃべりな夜',
        },
      ],
    };
    const matched = parseEverythingSearchResponse(
      spacedResponse,
      ['南條愛乃とおしゃべりな夜(BAYFM78)(20261128-0100)'],
      ['aac'],
      ['I:\\radio'],
    );
    expect(matched).toBe(
      'I:\\radio\\南條愛乃とおしゃべりな夜\\南條愛乃とおしゃべりな夜 (BAYFM78) (20261128-0100).aac',
    );
  });

  it('does not match a different episode date', () => {
    const otherDateResponse = {
      totalResults: 1,
      results: [
        {
          type: 'file',
          name: '南條愛乃とおしゃべりな夜（BAYFM78）（20261121-0100）.aac',
          path: 'I:\\radio\\南條愛乃とおしゃべりな夜',
        },
      ],
    };
    const matched = parseEverythingSearchResponse(
      otherDateResponse,
      ['南條愛乃とおしゃべりな夜(BAYFM78)(20261128-0100)'],
      ['aac'],
      ['I:\\radio'],
    );
    expect(matched).toBeNull();
  });

  it('builds token fallback query stripping parentheses', () => {
    expect(buildEverythingFallbackQuery('南條愛乃とおしゃべりな夜(BAYFM78)(20261128-0100)')).toBe(
      '南條愛乃とおしゃべりな夜 BAYFM78 20261128-0100',
    );
  });
});
