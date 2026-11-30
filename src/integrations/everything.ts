import { sanitizeForWindowsFilename } from '../shared/programFormatter';
import type { EverythingConfig } from '../shared/settings';

export function normalizeWindowsPath(p: string): string {
  return p.trim().replace(/[\\/]+$/, '').replace(/\//g, '\\');
}

export function joinWindowsPath(dir: string, name: string): string {
  const cleanDir = normalizeWindowsPath(dir);
  const cleanName = name.trim().replace(/^[\\/]+/, '');
  if (!cleanDir) return cleanName;
  return `${cleanDir}\\${cleanName}`;
}

export function splitFileName(name: string): { stem: string; ext: string } {
  const idx = name.lastIndexOf('.');
  if (idx <= 0) {
    return { stem: name, ext: '' };
  }
  return {
    stem: name.slice(0, idx),
    ext: name.slice(idx + 1).toLowerCase(),
  };
}

export function normalizeStemForMatching(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[‐‑‒–—―−－]/g, '-')
    .replace(/\s+/g, '')
    .toLowerCase();
}

export function buildEverythingFallbackQuery(query: string): string {
  return query
    .replace(/[()（）\[\]【】「」『』]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface EverythingRawItem {
  type?: string;
  name?: string;
  path?: string;
}

export interface EverythingSearchDetail {
  matchedPath: string | null;
  totalResults: number;
  inspectedFiles: string[];
  usedQuery: string;
}

function splitItemDirAndName(
  rawName: string,
  rawPath: string,
): { dirPath: string; fileName: string } {
  const fileNameTrimmed = rawName.trim();
  const dirPathTrimmed = rawPath.trim();
  if (!dirPathTrimmed && /[\\/]/.test(fileNameTrimmed)) {
    const normalized = fileNameTrimmed.replace(/\//g, '\\');
    const sepIdx = normalized.lastIndexOf('\\');
    if (sepIdx >= 0) {
      return {
        dirPath: normalized.slice(0, sepIdx),
        fileName: normalized.slice(sepIdx + 1),
      };
    }
  }
  return { dirPath: dirPathTrimmed, fileName: fileNameTrimmed };
}

export function parseEverythingSearchResponse(
  data: unknown,
  candidateStems: string[],
  allowedExts: string[],
  priorityFolders: string[],
): string | null {
  if (!data || typeof data !== 'object') return null;
  const results = (data as { results?: unknown }).results;
  if (!Array.isArray(results)) return null;

  const stemSet = new Set(
    candidateStems.map(normalizeStemForMatching).filter(Boolean),
  );
  const extSet = new Set(
    allowedExts.map((e) => e.trim().replace(/^\./, '').toLowerCase()).filter(Boolean),
  );

  const matchedPaths: string[] = [];

  for (const item of results as EverythingRawItem[]) {
    if (!item || typeof item !== 'object') continue;
    if (item.type === 'folder') continue;
    const rawName = typeof item.name === 'string' ? item.name : '';
    const rawPath = typeof item.path === 'string' ? item.path : '';
    const { dirPath, fileName } = splitItemDirAndName(rawName, rawPath);
    if (!fileName) continue;

    const { stem, ext } = splitFileName(fileName);
    if (!extSet.has(ext)) continue;
    if (!stemSet.has(normalizeStemForMatching(stem))) continue;

    matchedPaths.push(joinWindowsPath(dirPath, fileName));
  }

  if (matchedPaths.length === 0) return null;

  const normalizedFolders = priorityFolders
    .map((f) => normalizeWindowsPath(f).toLowerCase())
    .filter(Boolean);

  for (const folder of normalizedFolders) {
    const prefix = `${folder}\\`;
    const found = matchedPaths.find((fullPath) => {
      const lower = normalizeWindowsPath(fullPath).toLowerCase();
      return lower.startsWith(prefix);
    });
    if (found) return found;
  }

  return matchedPaths[0];
}

export function isLocalhostOrLoopbackUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    );
  } catch {
    return false;
  }
}

export async function testEverythingConnection(
  serverUrl: string,
  signal?: AbortSignal,
): Promise<{ ok: boolean; totalResults?: number; error?: string }> {
  const baseUrl = serverUrl.trim().replace(/\/+$/, '');
  try {
    const res = await fetch(`${baseUrl}/?s=&j=1&count=1`, {
      cache: 'no-store',
      signal,
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const json = (await res.json()) as { totalResults?: number };
    return {
      ok: true,
      totalResults: typeof json.totalResults === 'number' ? json.totalResults : 0,
    };
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    return { ok: false, error: (err as Error).message };
  }
}

async function queryEverythingJson(
  baseUrl: string,
  query: string,
  signal?: AbortSignal,
): Promise<{ totalResults: number; inspectedFiles: string[]; json: unknown }> {
  const url = `${baseUrl}/?s=${encodeURIComponent(query)}&j=1&path_column=1&count=50`;
  const res = await fetch(url, { cache: 'no-store', signal });
  if (!res.ok) {
    throw new Error(`Everything HTTP ${res.status}`);
  }
  const json: unknown = await res.json();
  const rawResults =
    json && typeof json === 'object' && Array.isArray((json as { results?: unknown }).results)
      ? ((json as { results: EverythingRawItem[] }).results ?? [])
      : [];
  const totalResults =
    json && typeof json === 'object' && typeof (json as { totalResults?: unknown }).totalResults === 'number'
      ? (json as { totalResults: number }).totalResults
      : rawResults.length;
  const inspectedFiles = rawResults
    .filter((item) => item && typeof item === 'object' && item.type !== 'folder' && typeof item.name === 'string')
    .slice(0, 3)
    .map((item) => splitItemDirAndName(item.name ?? '', item.path ?? '').fileName)
    .filter(Boolean);

  return { totalResults, inspectedFiles, json };
}

export async function searchEverythingForProgramDetailed(
  programInfoString: string,
  config: EverythingConfig,
  signal?: AbortSignal,
): Promise<EverythingSearchDetail> {
  const trimmed = programInfoString.trim();
  if (!trimmed) {
    return { matchedPath: null, totalResults: 0, inspectedFiles: [], usedQuery: '' };
  }

  const baseUrl = config.serverUrl.trim().replace(/\/+$/, '');
  const sanitized = sanitizeForWindowsFilename(trimmed);
  const primaryQuery = sanitized || trimmed;
  const candidateStems = Array.from(new Set([trimmed, sanitized]));

  const primaryRes = await queryEverythingJson(baseUrl, primaryQuery, signal);
  const primaryMatched = parseEverythingSearchResponse(
    primaryRes.json,
    candidateStems,
    config.extensions,
    config.priorityFolders,
  );
  if (primaryMatched) {
    return {
      matchedPath: primaryMatched,
      totalResults: primaryRes.totalResults,
      inspectedFiles: primaryRes.inspectedFiles,
      usedQuery: primaryQuery,
    };
  }

  const fallbackQuery = buildEverythingFallbackQuery(primaryQuery);
  if (fallbackQuery && fallbackQuery !== primaryQuery) {
    const fallbackRes = await queryEverythingJson(baseUrl, fallbackQuery, signal);
    const fallbackMatched = parseEverythingSearchResponse(
      fallbackRes.json,
      candidateStems,
      config.extensions,
      config.priorityFolders,
    );
    if (fallbackMatched || primaryRes.totalResults === 0) {
      return {
        matchedPath: fallbackMatched,
        totalResults: fallbackRes.totalResults,
        inspectedFiles: fallbackRes.inspectedFiles,
        usedQuery: fallbackQuery,
      };
    }
  }

  return {
    matchedPath: null,
    totalResults: primaryRes.totalResults,
    inspectedFiles: primaryRes.inspectedFiles,
    usedQuery: primaryQuery,
  };
}

export async function searchEverythingForProgram(
  programInfoString: string,
  config: EverythingConfig,
  signal?: AbortSignal,
): Promise<string | null> {
  const detail = await searchEverythingForProgramDetailed(programInfoString, config, signal);
  return detail.matchedPath;
}
