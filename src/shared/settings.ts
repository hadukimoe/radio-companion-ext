import type { RetentionMode } from '../providers/radiko/loginStatus';
import { DEFAULT_COPY_TEMPLATE } from './programFormatter';

export interface EverythingConfig {
  enabled: boolean;
  serverUrl: string;
  extensions: string[];
  priorityFolders: string[];
}

export interface AppSettings {
  copyTemplate: string;
  sanitizeForFilename: boolean;
  retentionMode: RetentionMode;
  everything: EverythingConfig;
}

export const DEFAULT_EVERYTHING_EXTENSIONS = [
  'm4a',
  'mp3',
  'aac',
  'flac',
  'wav',
  'ogg',
  'opus',
  'wma',
];

export const DEFAULT_EVERYTHING_CONFIG: EverythingConfig = {
  enabled: false,
  serverUrl: 'http://127.0.0.1:8080',
  extensions: [...DEFAULT_EVERYTHING_EXTENSIONS],
  priorityFolders: [],
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  copyTemplate: DEFAULT_COPY_TEMPLATE,
  sanitizeForFilename: false,
  retentionMode: 'auto',
  everything: { ...DEFAULT_EVERYTHING_CONFIG },
};

const STORAGE_KEY = 'radioCompanionSettings';

export function normalizeAppSettings(raw: unknown): AppSettings {
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Partial<AppSettings>;
  const ev = (
    saved.everything && typeof saved.everything === 'object' ? saved.everything : {}
  ) as Partial<EverythingConfig>;

  const extensions = Array.isArray(ev.extensions)
    ? ev.extensions.map((s) => String(s).trim().replace(/^\./, '').toLowerCase()).filter(Boolean)
    : [...DEFAULT_EVERYTHING_EXTENSIONS];

  const priorityFolders = Array.isArray(ev.priorityFolders)
    ? ev.priorityFolders.map((s) => String(s).trim()).filter(Boolean)
    : [];

  return {
    copyTemplate:
      typeof saved.copyTemplate === 'string' && saved.copyTemplate.trim()
        ? saved.copyTemplate
        : DEFAULT_APP_SETTINGS.copyTemplate,
    sanitizeForFilename: Boolean(saved.sanitizeForFilename),
    retentionMode:
      saved.retentionMode === 'auto' ||
      saved.retentionMode === 'force30' ||
      saved.retentionMode === 'force7'
        ? saved.retentionMode
        : 'auto',
    everything: {
      enabled: Boolean(ev.enabled),
      serverUrl:
        typeof ev.serverUrl === 'string' && ev.serverUrl.trim()
          ? ev.serverUrl.trim().replace(/\/+$/, '')
          : DEFAULT_EVERYTHING_CONFIG.serverUrl,
      extensions: extensions.length > 0 ? extensions : [...DEFAULT_EVERYTHING_EXTENSIONS],
      priorityFolders,
    },
  };
}

export async function loadAppSettings(): Promise<AppSettings> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    const res = await chrome.storage.local.get(STORAGE_KEY);
    return normalizeAppSettings(res[STORAGE_KEY]);
  }
  return normalizeAppSettings(null);
}

export async function saveAppSettings(next: AppSettings): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [STORAGE_KEY]: normalizeAppSettings(next) });
  }
}

export function subscribeAppSettingsChanged(cb: (next: AppSettings) => void): () => void {
  if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
    return () => {};
  }
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName !== 'local' || !(STORAGE_KEY in changes)) return;
    cb(normalizeAppSettings(changes[STORAGE_KEY].newValue));
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
