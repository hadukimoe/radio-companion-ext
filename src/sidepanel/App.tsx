import { useCallback, useEffect, useRef, useState } from 'react';
import { openRadioDb } from '../db/indexedDb';
import {
  ExtensionRepository,
  extractBroadcastSlotFromFt,
  isDirectFavoriteSeriesMatch,
  stripPartSuffix,
} from '../db/repository';
import {
  isLocalhostOrLoopbackUrl,
  searchEverythingForProgram,
} from '../integrations/everything';
import { RadikoProvider, sleep } from '../providers/radiko';
import {
  checkRadikoLoginStatus,
  type RadikoLoginState,
  resolveEffectiveRetentionDays,
} from '../providers/radiko/loginStatus';
import { buildRadikoTimefreeUrl, parseRadikoUrl } from '../providers/radiko/urlParser';
import {
  type AppSettings,
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  saveAppSettings,
  subscribeAppSettingsChanged,
} from '../shared/settings';
import { getPastBroadcastDatesYmd, TOKYO_TZ } from '../shared/temporal';
import type {
  BulkImportProgress,
  DbStats,
  FavoriteSeriesRecord,
  ProgramSearchFilter,
  ProgramWithEntry,
  RadikoUrlMatch,
  StationRecord,
  UpsertEntryInput,
  WatchKeywordRecord,
  WatchlistFilter,
} from '../shared/types';
import { BulkImportDialog } from './components/BulkImportDialog';
import { CurrentProgramCard } from './components/CurrentProgramCard';
import { FavoriteSeriesPanel } from './components/FavoriteSeriesPanel';
import { FormatDialog } from './components/FormatDialog';
import { HeaderBar } from './components/HeaderBar';
import { HelpDialog } from './components/HelpDialog';
import { KeywordDialog } from './components/KeywordDialog';
import { type ExternalSearchTrigger, ProgramSearchPanel } from './components/ProgramSearchPanel';
import { WatchlistPanel } from './components/WatchlistPanel';

type SidebarTab = 'current' | 'watchlist' | 'favorites' | 'search';

const provider = new RadikoProvider();

const INITIAL_LOGIN_STATE: RadikoLoginState = {
  loggedIn: false,
  hasTimefree30: null,
  areafree: false,
  checkedAt: '',
  source: 'fallback',
};

const INITIAL_STATS: DbStats = {
  stations: 0,
  programs: 0,
  entries: 0,
  keywords: 0,
  favoriteSeries: 0,
  linkedAudioCount: 0,
};

const SEARCH_HISTORY_KEY = 'radioCompanionSearchHistory';
const MAX_SEARCH_HISTORY = 8;

function loadSearchHistory(): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(SEARCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean)
      .slice(0, MAX_SEARCH_HISTORY);
  } catch {
    return [];
  }
}

function saveSearchHistory(list: string[]): void {
  try {
    globalThis.localStorage?.setItem(SEARCH_HISTORY_KEY, JSON.stringify(list.slice(0, MAX_SEARCH_HISTORY)));
  } catch {
    // Ignore storage quota / restricted context errors
  }
}

async function getActiveTab(): Promise<chrome.tabs.Tab | null> {
  if (typeof chrome === 'undefined' || !chrome.tabs) return null;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab ?? null;
}

async function openOrNavigateRadikoUrl(url: string): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.tabs) return;
  const activeTab = await getActiveTab();
  if (activeTab?.id != null && activeTab.url?.includes('radiko.jp')) {
    await chrome.tabs.update(activeTab.id, { url });
  } else {
    await chrome.tabs.create({ url });
  }
}

export function App() {
  const repoRef = useRef<ExtensionRepository | null>(null);
  const importAbortRef = useRef<AbortController | null>(null);
  const lastLoginCheckMsRef = useRef<number>(0);

  const [dbReady, setDbReady] = useState(false);
  const [activeTab, setActiveTab] = useState<SidebarTab>('current');
  const [parsedUrl, setParsedUrl] = useState<RadikoUrlMatch>({ kind: 'other', url: '' });

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [loginState, setLoginState] = useState<RadikoLoginState>(INITIAL_LOGIN_STATE);
  const effectiveDays = resolveEffectiveRetentionDays(loginState, settings.retentionMode);

  const [dbStats, setDbStats] = useState<DbStats>(INITIAL_STATS);
  const [currentProgram, setCurrentProgram] = useState<ProgramWithEntry | null>(null);
  const [loadingCurrent, setLoadingCurrent] = useState(false);

  const [stations, setStations] = useState<StationRecord[]>([]);
  const [favoriteSeries, setFavoriteSeries] = useState<FavoriteSeriesRecord[]>([]);
  const [episodeCounts, setEpisodeCounts] = useState<Record<string, number>>({});

  const [watchlist, setWatchlist] = useState<ProgramWithEntry[]>([]);
  const [watchlistFilter, setWatchlistFilter] = useState<WatchlistFilter>({
    statusFilter: 'active',
    includeExpired: false,
  });

  const [searchResults, setSearchResults] = useState<ProgramWithEntry[]>([]);
  const [lastSearchFilter, setLastSearchFilter] = useState<ProgramSearchFilter>({
    includeExpired: true,
    limit: 150,
  });
  const [searchHistory, setSearchHistory] = useState<string[]>(() => loadSearchHistory());
  const [externalSearchTrigger, setExternalSearchTrigger] =
    useState<ExternalSearchTrigger | null>(null);

  const recordSearchHistory = useCallback((rawQuery?: string) => {
    const trimmed = rawQuery?.trim() ?? '';
    if (!trimmed) return;
    setSearchHistory((prev) => {
      const lower = trimmed.toLowerCase();
      const next = [trimmed, ...prev.filter((item) => item.toLowerCase() !== lower)].slice(
        0,
        MAX_SEARCH_HISTORY,
      );
      saveSearchHistory(next);
      return next;
    });
  }, []);

  const [keywords, setKeywords] = useState<WatchKeywordRecord[]>([]);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [keywordOpen, setKeywordOpen] = useState(false);
  const [formatOpen, setFormatOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<BulkImportProgress | null>(null);

  const [matchingAudio, setMatchingAudio] = useState(false);
  const [matchStatusMsg, setMatchStatusMsg] = useState('');

  const formatOptions = {
    template: settings.copyTemplate,
    sanitizeForFilename: settings.sanitizeForFilename,
  };

  const refreshStats = useCallback(async () => {
    const repo = repoRef.current;
    if (!repo) return;
    setDbStats(await repo.getDbStats());
  }, []);

  const refreshFavorites = useCallback(async () => {
    const repo = repoRef.current;
    if (!repo) return;
    const list = await repo.listFavoriteSeries();
    setFavoriteSeries(list);
    setEpisodeCounts(await repo.countEpisodesForSeries(list));
  }, []);

  const refreshWatchlist = useCallback(
    async (filter: WatchlistFilter, days: 7 | 30, fmt: typeof formatOptions) => {
      const repo = repoRef.current;
      if (!repo) return;
      setWatchlist(await repo.listWatchlist({ ...filter, retentionDays: days }, fmt));
    },
    [],
  );

  const refreshSearch = useCallback(
    async (filter: ProgramSearchFilter, days: 7 | 30, fmt: typeof formatOptions) => {
      const repo = repoRef.current;
      if (!repo) return;
      setSearchResults(await repo.searchPrograms({ ...filter, retentionDays: days }, fmt));
    },
    [],
  );

  const refreshLoginStatus = useCallback(async (force = false) => {
    const nowMs = Date.now();
    if (!force && nowMs - lastLoginCheckMsRef.current < 4000) {
      return;
    }
    lastLoginCheckMsRef.current = nowMs;
    const state = await checkRadikoLoginStatus();
    setLoginState(state);
  }, []);

  const resolveUrlProgram = useCallback(
    async (rawUrl: string, days: 7 | 30, fmt: typeof formatOptions) => {
      const repo = repoRef.current;
      const parsed = parseRadikoUrl(rawUrl);
      setParsedUrl(parsed);

      if (!repo || parsed.kind === 'other') {
        setCurrentProgram(null);
        return;
      }

      setLoadingCurrent(true);
      try {
        if (parsed.kind === 'timefree') {
          const id = `radiko:${parsed.stationId}:${parsed.ft}`;
          const cached = await repo.getProgramWithEntry(id, fmt);
          if (cached) {
            setCurrentProgram(cached);
            return;
          }
          const fetched = await provider.findProgramByFt(parsed.stationId, parsed.ft);
          if (fetched) {
            await repo.upsertPrograms([fetched], days, fmt);
            setCurrentProgram(await repo.getProgramWithEntry(fetched.id, fmt));
            await Promise.all([refreshStats(), refreshFavorites()]);
          } else {
            setCurrentProgram(null);
          }
        } else if (parsed.kind === 'live') {
          const live = await provider.findCurrentLiveProgram(parsed.stationId);
          if (live) {
            await repo.upsertPrograms([live], days, fmt);
            setCurrentProgram(await repo.getProgramWithEntry(live.id, fmt));
            await Promise.all([refreshStats(), refreshFavorites()]);
          } else {
            setCurrentProgram(null);
          }
        }
      } finally {
        setLoadingCurrent(false);
      }
    },
    [refreshFavorites, refreshStats],
  );

  useEffect(() => {
    let cancelled = false;
    let db: IDBDatabase | null = null;

    const init = async () => {
      const [loadedSettings, initialLogin, openedDb] = await Promise.all([
        loadAppSettings(),
        checkRadikoLoginStatus(),
        openRadioDb(),
      ]);
      db = openedDb;
      if (cancelled) {
        db.close();
        return;
      }

      lastLoginCheckMsRef.current = Date.now();
      setSettings(loadedSettings);
      setLoginState(initialLogin);

      const initialDays = resolveEffectiveRetentionDays(initialLogin, loadedSettings.retentionMode);
      const initialFmt = {
        template: loadedSettings.copyTemplate,
        sanitizeForFilename: loadedSettings.sanitizeForFilename,
      };
      const repo = new ExtensionRepository(db);
      repoRef.current = repo;
      setDbReady(true);

      let stList = await repo.listStations();
      if (stList.length === 0) {
        try {
          const fetched = await provider.fetchStations();
          await repo.upsertStations(fetched);
          stList = await repo.listStations();
        } catch {
          // Allow offline startup without crashing
        }
      }

      if (cancelled) return;
      setStations(stList);
      setKeywords(await repo.listKeywords());
      await Promise.all([
        refreshStats(),
        refreshFavorites(),
        refreshWatchlist(watchlistFilter, initialDays, initialFmt),
        refreshSearch(lastSearchFilter, initialDays, initialFmt),
      ]);

      const tab = await getActiveTab();
      if (tab?.url && !cancelled) {
        await resolveUrlProgram(tab.url, initialDays, initialFmt);
      }
    };

    void init();

    const unsubSettings = subscribeAppSettingsChanged((next) => {
      setSettings(next);
    });

    return () => {
      cancelled = true;
      unsubSettings();
      repoRef.current = null;
      db?.close();
    };
  }, [refreshFavorites, refreshSearch, refreshStats, refreshWatchlist, resolveUrlProgram]);

  useEffect(() => {
    if (!dbReady) return;
    const fmt = {
      template: settings.copyTemplate,
      sanitizeForFilename: settings.sanitizeForFilename,
    };
    void Promise.all([
      refreshWatchlist(watchlistFilter, effectiveDays, fmt),
      refreshSearch(lastSearchFilter, effectiveDays, fmt),
      refreshStats(),
    ]);
  }, [
    dbReady,
    effectiveDays,
    lastSearchFilter,
    refreshSearch,
    refreshStats,
    refreshWatchlist,
    settings.copyTemplate,
    settings.sanitizeForFilename,
    watchlistFilter,
  ]);

  useEffect(() => {
    if (!dbReady || typeof chrome === 'undefined' || !chrome.tabs) return;
    const fmt = {
      template: settings.copyTemplate,
      sanitizeForFilename: settings.sanitizeForFilename,
    };

    const handleActivated = () => {
      void (async () => {
        const tab = await getActiveTab();
        if (tab?.url) {
          if (tab.url.includes('radiko.jp')) {
            void refreshLoginStatus(false);
          }
          await resolveUrlProgram(tab.url, effectiveDays, fmt);
        }
      })();
    };

    const handleUpdated = (
      _tabId: number,
      changeInfo: chrome.tabs.TabChangeInfo,
      tab: chrome.tabs.Tab,
    ) => {
      if (!tab.active) return;
      if (changeInfo.url || changeInfo.status === 'complete') {
        if (tab.url) {
          if (changeInfo.status === 'complete' && tab.url.includes('radiko.jp')) {
            void refreshLoginStatus(false);
          }
          void resolveUrlProgram(tab.url, effectiveDays, fmt);
        }
      }
    };

    chrome.tabs.onActivated.addListener(handleActivated);
    chrome.tabs.onUpdated.addListener(handleUpdated);
    return () => {
      chrome.tabs.onActivated.removeListener(handleActivated);
      chrome.tabs.onUpdated.removeListener(handleUpdated);
    };
  }, [
    dbReady,
    effectiveDays,
    refreshLoginStatus,
    resolveUrlProgram,
    settings.copyTemplate,
    settings.sanitizeForFilename,
  ]);

  const handleOpenOptions = (sectionHash?: string) => {
    void (async () => {
      const optionsUrl =
        typeof chrome !== 'undefined' ? chrome.runtime?.getURL?.('options.html') : undefined;
      const targetUrl =
        optionsUrl && sectionHash ? `${optionsUrl}#${sectionHash}` : optionsUrl;

      if (optionsUrl && targetUrl && typeof chrome !== 'undefined' && chrome.tabs) {
        try {
          const allTabs = await chrome.tabs.query({});
          const existing = allTabs.find((t) => t.url?.startsWith(optionsUrl));
          if (existing?.id != null) {
            await chrome.tabs.update(existing.id, {
              active: true,
              ...(sectionHash && existing.url !== targetUrl ? { url: targetUrl } : {}),
            });
            if (existing.windowId != null && chrome.windows?.update) {
              await chrome.windows.update(existing.windowId, { focused: true });
            }
            return;
          }

          const activeTab = await getActiveTab();
          await chrome.tabs.create({
            url: targetUrl,
            active: true,
            index: activeTab?.index != null ? activeTab.index + 1 : undefined,
          });
          return;
        } catch {
          // Fall back to openOptionsPage below
        }
      }

      if (typeof chrome !== 'undefined' && chrome.runtime?.openOptionsPage) {
        void chrome.runtime.openOptionsPage();
      }
    })();
  };

  const handleSaveEntry = async (input: UpsertEntryInput) => {
    const repo = repoRef.current;
    if (!repo) return;
    await repo.upsertUserEntry(input);
    const updated = await repo.getProgramWithEntry(input.programId, formatOptions);
    if (updated && currentProgram?.id === updated.id) {
      setCurrentProgram(updated);
    }
    await Promise.all([
      refreshStats(),
      refreshWatchlist(watchlistFilter, effectiveDays, formatOptions),
      refreshSearch(lastSearchFilter, effectiveDays, formatOptions),
    ]);
  };

  const handleDeleteEntry = async (programId: string) => {
    const repo = repoRef.current;
    if (!repo) return;
    await repo.deleteUserEntry(programId);
    if (currentProgram?.id === programId) {
      setCurrentProgram(await repo.getProgramWithEntry(programId, formatOptions));
    }
    await Promise.all([
      refreshStats(),
      refreshWatchlist(watchlistFilter, effectiveDays, formatOptions),
      refreshSearch(lastSearchFilter, effectiveDays, formatOptions),
    ]);
  };

  const handleToggleFavoriteSeriesFromProgram = async (program: ProgramWithEntry) => {
    const repo = repoRef.current;
    if (!repo) return;
    const existing = favoriteSeries.find((s) => isDirectFavoriteSeriesMatch(program, s));
    if (existing) {
      await repo.deleteFavoriteSeries(existing.key);
    } else {
      const slot = extractBroadcastSlotFromFt(program.ft);
      await repo.upsertFavoriteSeries(
        {
          provider: program.provider,
          stationId: program.stationId,
          stationName: program.stationName,
          areaId: program.areaId,
          areaName: program.areaName,
          title: stripPartSuffix(program.title),
          matchMode: 'contains',
          autoTrack: true,
          radikoMasterId: program.radikoMasterId,
          slots: slot ? [slot] : [],
        },
        effectiveDays,
      );
    }
    await Promise.all([
      refreshStats(),
      refreshFavorites(),
      refreshWatchlist(watchlistFilter, effectiveDays, formatOptions),
      refreshSearch(lastSearchFilter, effectiveDays, formatOptions),
    ]);
  };

  const handleOpenProgram = (program: ProgramWithEntry) => {
    const url = buildRadikoTimefreeUrl(program.stationId, program.ft);
    void openOrNavigateRadikoUrl(url);
  };

  const handleMatchEverythingAll = () => {
    if (!settings.everything.enabled) {
      handleOpenOptions('everything');
      return;
    }
    if (!isLocalhostOrLoopbackUrl(settings.everything.serverUrl)) {
      setMatchStatusMsg('設定画面で Everything URL に http://127.0.0.1 または http://localhost を指定してください');
      return;
    }

    void (async () => {
      const repo = repoRef.current;
      if (!repo) return;
      setMatchingAudio(true);
      setMatchStatusMsg('');
      try {
        let updatedCount = 0;
        for (const item of watchlist) {
          const infoStr = item.programInfoString ?? '';
          if (!infoStr) continue;
          const found = await searchEverythingForProgram(infoStr, settings.everything);
          if (found && found !== (item.entry?.audioFilePath ?? '')) {
            await repo.updateAudioFilePath(item.id, found);
            updatedCount += 1;
          }
        }
        await Promise.all([
          refreshStats(),
          refreshWatchlist(watchlistFilter, effectiveDays, formatOptions),
          refreshSearch(lastSearchFilter, effectiveDays, formatOptions),
        ]);
        if (currentProgram) {
          setCurrentProgram(await repo.getProgramWithEntry(currentProgram.id, formatOptions));
        }
        setMatchStatusMsg(
          `照合完了: ${watchlist.length}件を確認し、${updatedCount}件の音楽ファイルパスを更新しました`,
        );
      } catch (err) {
        setMatchStatusMsg(`照合エラー: ${(err as Error).message}`);
      } finally {
        setMatchingAudio(false);
      }
    })();
  };

  const handleStartBulkImport = async (
    stationIds: string[],
    mode: 'weekly' | 'days',
    days: number,
  ) => {
    const repo = repoRef.current;
    if (!repo) return;

    importAbortRef.current?.abort();
    const controller = new AbortController();
    importAbortRef.current = controller;

    const uniqueIds = Array.from(new Set(stationIds)).filter(Boolean);
    const dates =
      mode === 'days'
        ? getPastBroadcastDatesYmd(days, globalThis.Temporal.Now.zonedDateTimeISO(TOKYO_TZ))
        : [];
    const totalSteps = mode === 'weekly' ? uniqueIds.length : uniqueIds.length * dates.length;
    let completedSteps = 0;
    let importedPrograms = 0;
    let autoAddedEntries = 0;

    try {
      for (const stationId of uniqueIds) {
        if (controller.signal.aborted) break;

        if (mode === 'weekly') {
          setBulkProgress({
            phase: 'running',
            totalSteps,
            completedSteps,
            currentLabel: `${stationId} (週間番組表)`,
            importedPrograms,
            autoAddedEntries,
          });
          const programs = await provider.fetchWeeklyPrograms(stationId, controller.signal);
          const res = await repo.upsertPrograms(programs, effectiveDays, formatOptions);
          importedPrograms += res.savedCount;
          autoAddedEntries += res.autoAddedCount;
          completedSteps += 1;
          await sleep(280, controller.signal);
        } else {
          for (const dateYmd of dates) {
            if (controller.signal.aborted) break;
            setBulkProgress({
              phase: 'running',
              totalSteps,
              completedSteps,
              currentLabel: `${stationId} (${dateYmd})`,
              importedPrograms,
              autoAddedEntries,
            });
            try {
              const programs = await provider.fetchDatePrograms(
                stationId,
                dateYmd,
                controller.signal,
              );
              const res = await repo.upsertPrograms(programs, effectiveDays, formatOptions);
              importedPrograms += res.savedCount;
              autoAddedEntries += res.autoAddedCount;
            } catch (err) {
              if ((err as Error).name === 'AbortError') throw err;
            }
            completedSteps += 1;
            await sleep(280, controller.signal);
          }
        }
      }

      setBulkProgress({
        phase: controller.signal.aborted ? 'cancelled' : 'completed',
        totalSteps,
        completedSteps,
        currentLabel: controller.signal.aborted ? 'キャンセルされました' : '完了しました',
        importedPrograms,
        autoAddedEntries,
      });
    } catch (err) {
      const isAbort = (err as Error).name === 'AbortError' || controller.signal.aborted;
      setBulkProgress({
        phase: isAbort ? 'cancelled' : 'error',
        totalSteps,
        completedSteps,
        currentLabel: isAbort ? 'キャンセルされました' : 'エラーが発生しました',
        importedPrograms,
        autoAddedEntries,
        errorMessage: isAbort ? undefined : (err as Error).message,
      });
    } finally {
      await Promise.all([
        refreshStats(),
        refreshFavorites(),
        refreshWatchlist(watchlistFilter, effectiveDays, formatOptions),
        refreshSearch(lastSearchFilter, effectiveDays, formatOptions),
      ]);
    }
  };

  const loginBadgeText =
    settings.retentionMode === 'auto'
      ? loginState.loggedIn
        ? `ログイン中 · ${effectiveDays}日`
        : `未ログイン · ${effectiveDays}日`
      : `手動固定 · ${effectiveDays}日`;

  const loginBadgeClass = effectiveDays === 30 ? 'badge normal' : 'badge soon';

  const currentIsFavoriteSeries = currentProgram
    ? favoriteSeries.some((s) => isDirectFavoriteSeriesMatch(currentProgram, s))
    : false;

  return (
    <div className="panel-shell">
      <HeaderBar
        parsedUrl={parsedUrl}
        stats={dbStats}
        onOpenRadikoHome={() => void openOrNavigateRadikoUrl('https://radiko.jp/')}
        onOpenBulkImport={() => setBulkOpen(true)}
        onOpenKeywords={() => setKeywordOpen(true)}
        onOpenFormat={() => setFormatOpen(true)}
      />

      <div className="tabs" role="tablist" aria-label="番組管理パネル">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'current'}
          className={`tab-btn ${activeTab === 'current' ? 'active' : ''}`}
          onClick={() => setActiveTab('current')}
        >
          今の放送回
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'watchlist'}
          className={`tab-btn ${activeTab === 'watchlist' ? 'active' : ''}`}
          onClick={() => setActiveTab('watchlist')}
        >
          保存した放送回 ({watchlist.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'favorites'}
          className={`tab-btn ${activeTab === 'favorites' ? 'active' : ''}`}
          onClick={() => setActiveTab('favorites')}
        >
          お気に入り ({favoriteSeries.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'search'}
          className={`tab-btn ${activeTab === 'search' ? 'active' : ''}`}
          onClick={() => setActiveTab('search')}
        >
          番組表DB ({dbStats.programs})
        </button>
      </div>

      <main className="panel-body">
        {activeTab === 'current' && (
          <CurrentProgramCard
            parsedUrl={parsedUrl}
            program={currentProgram}
            loading={loadingCurrent}
            retentionDays={effectiveDays}
            settings={settings}
            isFavoriteSeries={currentIsFavoriteSeries}
            onToggleFavoriteSeries={handleToggleFavoriteSeriesFromProgram}
            onRefreshCurrent={() => {
              void (async () => {
                const tab = await getActiveTab();
                if (tab?.url) await resolveUrlProgram(tab.url, effectiveDays, formatOptions);
              })();
            }}
            onOpenRadikoHome={() => void openOrNavigateRadikoUrl('https://radiko.jp/')}
            onOpenFormat={() => setFormatOpen(true)}
            onOpenOptions={() => handleOpenOptions('everything')}
            onSaveEntry={handleSaveEntry}
            onDeleteEntry={handleDeleteEntry}
          />
        )}

        {activeTab === 'watchlist' && (
          <WatchlistPanel
            items={watchlist}
            filter={watchlistFilter}
            retentionDays={effectiveDays}
            settings={settings}
            matchingAudio={matchingAudio}
            matchStatusMsg={matchStatusMsg}
            onChangeFilter={(next) => {
              setWatchlistFilter(next);
              void refreshWatchlist(next, effectiveDays, formatOptions);
            }}
            onOpenProgram={handleOpenProgram}
            onQuickSaveEntry={handleSaveEntry}
            onMatchEverythingAll={handleMatchEverythingAll}
          />
        )}

        {activeTab === 'favorites' && (
          <FavoriteSeriesPanel
            seriesList={favoriteSeries}
            stations={stations}
            retentionDays={effectiveDays}
            bulkProgress={bulkProgress}
            episodeCountsBySeriesKey={episodeCounts}
            onAddSeries={async (input) => {
              const repo = repoRef.current;
              if (!repo) return 0;
              const res = await repo.upsertFavoriteSeries(input, effectiveDays);
              await Promise.all([
                refreshStats(),
                refreshFavorites(),
                refreshWatchlist(watchlistFilter, effectiveDays, formatOptions),
              ]);
              return res.autoAddedCount;
            }}
            onUpdateSeries={async (key, patch) => {
              const repo = repoRef.current;
              if (!repo) return;
              await repo.updateFavoriteSeries(key, patch, effectiveDays);
              await Promise.all([
                refreshStats(),
                refreshFavorites(),
                refreshWatchlist(watchlistFilter, effectiveDays, formatOptions),
              ]);
            }}
            onDeleteSeries={async (key) => {
              const repo = repoRef.current;
              if (!repo) return;
              await repo.deleteFavoriteSeries(key);
              await Promise.all([refreshStats(), refreshFavorites()]);
            }}
            onFetchFavoritesAll={() => {
              const stationIds = Array.from(new Set(favoriteSeries.map((s) => s.stationId)));
              if (stationIds.length > 0) {
                void handleStartBulkImport(stationIds, 'days', effectiveDays);
              }
            }}
            onFetchSingleStation={(stationId) => {
              void handleStartBulkImport([stationId], 'days', effectiveDays);
            }}
            onCancelBulk={() => importAbortRef.current?.abort()}
            onViewEpisodes={(series) => {
              setExternalSearchTrigger({
                query: series.title,
                stationId: series.stationId,
                nonce: Date.now(),
              });
              setActiveTab('search');
            }}
          />
        )}

        {activeTab === 'search' && (
          <ProgramSearchPanel
            stations={stations}
            favoriteSeries={favoriteSeries}
            totalProgramsInDb={dbStats.programs}
            results={searchResults}
            currentFilter={lastSearchFilter}
            searchHistory={searchHistory}
            retentionDays={effectiveDays}
            copySettings={settings}
            externalSearchTrigger={externalSearchTrigger}
            onConsumeExternalTrigger={() => setExternalSearchTrigger(null)}
            onSearch={(next) => {
              recordSearchHistory(next.query);
              setLastSearchFilter(next);
              void refreshSearch(next, effectiveDays, formatOptions);
            }}
            onOpenProgram={handleOpenProgram}
            onQuickSaveEntry={handleSaveEntry}
            onToggleFavoriteSeries={handleToggleFavoriteSeriesFromProgram}
            onOpenBulkImport={() => setBulkOpen(true)}
          />
        )}
      </main>

      <footer className="panel-footer">
        <button
          type="button"
          className={loginBadgeClass}
          style={{ cursor: 'pointer' }}
          onClick={() => void refreshLoginStatus(true)}
          title="クリックして radiko のログイン状態を再確認"
        >
          {loginBadgeText}
        </button>

        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" className="btn btn-sm" onClick={() => setHelpOpen(true)}>
            使い方
          </button>
          <button type="button" className="btn btn-sm" onClick={() => handleOpenOptions()}>
            ⚙ 設定
          </button>
        </div>
      </footer>

      <BulkImportDialog
        open={bulkOpen}
        stations={stations}
        retentionDays={effectiveDays}
        progress={bulkProgress}
        onClose={() => setBulkOpen(false)}
        onRefreshStations={async () => {
          const repo = repoRef.current;
          if (!repo) return;
          const fetched = await provider.fetchStations();
          await repo.upsertStations(fetched);
          setStations(await repo.listStations());
          await refreshStats();
        }}
        onToggleFavoriteStation={async (st) => {
          const repo = repoRef.current;
          if (!repo) return;
          setStations(await repo.toggleFavoriteStation(st.provider, st.stationId));
        }}
        onStartImport={handleStartBulkImport}
        onCancelImport={() => importAbortRef.current?.abort()}
      />

      <KeywordDialog
        open={keywordOpen}
        keywords={keywords}
        stations={stations}
        onClose={() => setKeywordOpen(false)}
        onAddKeyword={async (kw, stId) => {
          const repo = repoRef.current;
          if (!repo) return 0;
          const res = await repo.addKeyword({ keyword: kw, stationId: stId }, effectiveDays);
          setKeywords(await repo.listKeywords());
          await Promise.all([
            refreshStats(),
            refreshWatchlist(watchlistFilter, effectiveDays, formatOptions),
          ]);
          return res.autoAddedCount;
        }}
        onDeleteKeyword={async (id) => {
          const repo = repoRef.current;
          if (!repo) return;
          await repo.deleteKeyword(id);
          setKeywords(await repo.listKeywords());
          await refreshStats();
        }}
        onApplyNow={async () => {
          const repo = repoRef.current;
          if (!repo) return 0;
          const count = await repo.applyKeywordsToExistingPrograms(effectiveDays);
          await Promise.all([
            refreshStats(),
            refreshWatchlist(watchlistFilter, effectiveDays, formatOptions),
          ]);
          return count;
        }}
      />

      <FormatDialog
        open={formatOpen}
        settings={settings}
        onClose={() => setFormatOpen(false)}
        onSaveFormat={async (copyTemplate, sanitizeForFilename, regenerateExisting) => {
          const next: AppSettings = {
            ...settings,
            copyTemplate,
            sanitizeForFilename,
          };
          await saveAppSettings(next);
          setSettings(next);
          if (regenerateExisting && repoRef.current) {
            await repoRef.current.regenerateProgramInfoStrings({
              template: copyTemplate,
              sanitizeForFilename,
            });
          }
        }}
      />

      <HelpDialog
        open={helpOpen}
        stats={dbStats}
        onClose={() => setHelpOpen(false)}
        onOpenBulkImport={() => setBulkOpen(true)}
        onOpenOptions={handleOpenOptions}
      />
    </div>
  );
}
