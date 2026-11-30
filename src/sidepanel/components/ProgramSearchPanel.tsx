import { useEffect, useId, useMemo, useState } from 'react';
import { isDirectFavoriteSeriesMatch } from '../../db/repository';
import {
  compareRadikoAreaIds,
  formatRadikoAreaLabel,
  matchesRadikoAreaFilter,
  RADIKO_REGIONS,
} from '../../providers/radiko/areas';
import { formatDurationJaLabel, formatProgramCopyText } from '../../shared/programFormatter';
import type { AppSettings } from '../../shared/settings';
import { formatBroadcastRangeJa, getProgramRemainingTimeInfo } from '../../shared/temporal';
import type {
  FavoriteSeriesRecord,
  ProgramSearchFilter,
  ProgramWithEntry,
  StationRecord,
  UpsertEntryInput,
} from '../../shared/types';

export interface ExternalSearchTrigger {
  query: string;
  stationId: string;
  nonce: number;
}

interface ProgramSearchPanelProps {
  stations: StationRecord[];
  favoriteSeries: FavoriteSeriesRecord[];
  totalProgramsInDb: number;
  results: ProgramWithEntry[];
  currentFilter: ProgramSearchFilter;
  searchHistory: string[];
  retentionDays: 7 | 30;
  copySettings: Pick<AppSettings, 'copyTemplate' | 'sanitizeForFilename'>;
  externalSearchTrigger?: ExternalSearchTrigger | null;
  onConsumeExternalTrigger: () => void;
  onSearch: (filter: ProgramSearchFilter) => void;
  onOpenProgram: (program: ProgramWithEntry) => void;
  onQuickSaveEntry: (input: UpsertEntryInput) => Promise<void>;
  onToggleFavoriteSeries: (program: ProgramWithEntry) => Promise<void>;
  onOpenBulkImport: () => void;
}

export function ProgramSearchPanel({
  stations,
  favoriteSeries,
  totalProgramsInDb,
  results,
  currentFilter,
  searchHistory,
  retentionDays,
  copySettings,
  externalSearchTrigger,
  onConsumeExternalTrigger,
  onSearch,
  onOpenProgram,
  onQuickSaveEntry,
  onToggleFavoriteSeries,
  onOpenBulkImport,
}: ProgramSearchPanelProps) {
  const queryId = useId();
  const areaSelectId = useId();
  const stationSelectId = useId();
  const starredOnlyId = useId();
  const expiredId = useId();

  const [query, setQuery] = useState(currentFilter.query ?? '');
  const [areaId, setAreaId] = useState(currentFilter.areaId ?? '');
  const [stationId, setStationId] = useState(currentFilter.stationId ?? '');
  const [onlyStarred, setOnlyStarred] = useState(Boolean(currentFilter.onlyStarred));
  const [includeExpired, setIncludeExpired] = useState(currentFilter.includeExpired ?? true);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!externalSearchTrigger) return;
    setQuery(externalSearchTrigger.query);
    setAreaId('');
    setStationId(externalSearchTrigger.stationId);
    setOnlyStarred(false);
    setIncludeExpired(true);
    onSearch({
      query: externalSearchTrigger.query,
      areaId: undefined,
      stationId: externalSearchTrigger.stationId || undefined,
      onlyStarred: false,
      includeExpired: true,
      retentionDays,
      limit: 150,
    });
    onConsumeExternalTrigger();
  }, [externalSearchTrigger, onConsumeExternalTrigger, onSearch, retentionDays]);

  const areas = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of stations) {
      if (s.areaId && !map.has(s.areaId)) {
        map.set(s.areaId, s.areaName || s.areaId);
      }
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => compareRadikoAreaIds(a.id, b.id));
  }, [stations]);

  const filteredStations = useMemo(() => {
    if (!areaId) return stations;
    return stations.filter((s) => matchesRadikoAreaFilter(s.areaId, areaId));
  }, [stations, areaId]);

  const runSearch = (
    nextArea: string,
    nextStation: string,
    nextExpired: boolean,
    nextStarred: boolean,
    nextQuery = query,
  ) => {
    onSearch({
      query: nextQuery.trim(),
      areaId: nextArea || undefined,
      stationId: nextStation || undefined,
      onlyStarred: nextStarred,
      includeExpired: nextExpired,
      retentionDays,
      limit: 150,
    });
  };

  const submitSearch = () => {
    runSearch(areaId, stationId, includeExpired, onlyStarred);
  };

  const handleCopy = async (item: ProgramWithEntry) => {
    const text = formatProgramCopyText(item, {
      template: copySettings.copyTemplate,
      sanitizeForFilename: copySettings.sanitizeForFilename,
    });
    await navigator.clipboard.writeText(text);
    setCopiedId(item.id);
    setTimeout(() => {
      setCopiedId((cur) => (cur === item.id ? null : cur));
    }, 2000);
  };

  return (
    <div className="list-stack" style={{ flex: 1, minHeight: 0 }}>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          submitSearch();
        }}
      >
        <div className="field">
          <label htmlFor={queryId}>番組名・出演者・内容・メモ・パスを検索</label>
          <div className="form-row" style={{ flexWrap: 'nowrap' }}>
            <div className="search-input-wrap">
              <input
                id={queryId}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="キーワードを入力"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (e.nativeEvent.isComposing || e.keyCode === 229) {
                      return;
                    }
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              {query.length > 0 && (
                <button
                  type="button"
                  className="search-clear-btn"
                  aria-label="検索キーワードをクリア"
                  title="キーワードをクリア"
                  onClick={() => {
                    setQuery('');
                    runSearch(areaId, stationId, includeExpired, onlyStarred, '');
                  }}
                >
                  ×
                </button>
              )}
            </div>
            <button type="submit" className="btn btn-primary">
              検索
            </button>
          </div>
          {searchHistory.length > 0 && (
            <div className="token-chips" style={{ alignItems: 'center', marginTop: 2 }}>
              <span className="meta-line">履歴:</span>
              {searchHistory.map((term) => (
                <button
                  key={term}
                  type="button"
                  className="chip-btn"
                  title={`「${term}」で再検索`}
                  onClick={() => {
                    setQuery(term);
                    runSearch(areaId, stationId, includeExpired, onlyStarred, term);
                  }}
                >
                  {term}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="form-row">
          <div className="field" style={{ flex: 1, minWidth: 140 }}>
            <label htmlFor={areaSelectId}>エリア</label>
            <select
              id={areaSelectId}
              value={areaId}
              onChange={(e) => {
                const nextArea = e.target.value;
                setAreaId(nextArea);
                const selectedStation = stations.find((s) => s.stationId === stationId);
                const nextStation =
                  selectedStation && matchesRadikoAreaFilter(selectedStation.areaId, nextArea)
                    ? stationId
                    : '';
                if (nextStation !== stationId) {
                  setStationId(nextStation);
                }
                runSearch(nextArea, nextStation, includeExpired, onlyStarred);
              }}
            >
              <option value="">すべてのエリア</option>
              <optgroup label="地方ブロック">
                {RADIKO_REGIONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.rangeLabel})
                  </option>
                ))}
              </optgroup>
              <optgroup label="都道府県">
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {formatRadikoAreaLabel(a.id, a.name)}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          <div className="field" style={{ flex: 1, minWidth: 140 }}>
            <label htmlFor={stationSelectId}>放送局</label>
            <select
              id={stationSelectId}
              value={stationId}
              onChange={(e) => {
                const nextStation = e.target.value;
                setStationId(nextStation);
                runSearch(areaId, nextStation, includeExpired, onlyStarred);
              }}
            >
              <option value="">すべての放送局</option>
              {filteredStations.map((s) => (
                <option key={s.key} value={s.stationId}>
                  {s.isFavorite ? '★ ' : ''}
                  {s.name} - {formatRadikoAreaLabel(s.areaId, s.areaName)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="form-row" style={{ justifyContent: 'flex-end', gap: 12 }}>
          <label
            htmlFor={starredOnlyId}
            style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, cursor: 'pointer' }}
          >
            <input
              id={starredOnlyId}
              type="checkbox"
              checked={onlyStarred}
              onChange={(e) => {
                const next = e.target.checked;
                setOnlyStarred(next);
                runSearch(areaId, stationId, includeExpired, next);
              }}
            />
            ★ 神回のみ
          </label>
          <label
            htmlFor={expiredId}
            style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, cursor: 'pointer' }}
          >
            <input
              id={expiredId}
              type="checkbox"
              checked={includeExpired}
              onChange={(e) => {
                const next = e.target.checked;
                setIncludeExpired(next);
                runSearch(areaId, stationId, next, onlyStarred);
              }}
            />
            期限切れ含む
          </label>
        </div>
      </form>

      <div className="list-stack scroller" style={{ flex: 1 }}>
        {results.length === 0 ? (
          <div className="empty-state">
            {totalProgramsInDb === 0 ? (
              <>
                <p style={{ marginTop: 0 }}>
                  まだ番組表DBに放送回が取り込まれていません。
                  <br />
                  「番組表を一括取得」または「お気に入り番組」から取り込むか、radiko の番組ページを開いてみてください。
                </p>
                <button type="button" className="btn btn-primary btn-sm" onClick={onOpenBulkImport}>
                  番組表を一括取得する
                </button>
              </>
            ) : (
              <>
                条件に一致する放送回がありません（番組表DB総数: {totalProgramsInDb}件）。
                <br />
                検索語やエリア条件を変更してみてください。
              </>
            )}
          </div>
        ) : (
          results.map((item) => {
            const rem = getProgramRemainingTimeInfo(item.ft, retentionDays);
            const areaLabel = item.areaId
              ? formatRadikoAreaLabel(item.areaId, item.areaName)
              : item.areaName || '';
            const audioPath = item.entry?.audioFilePath?.trim() ?? '';
            const isFavSeries = favoriteSeries.some((s) => isDirectFavoriteSeriesMatch(item, s));

            return (
              <div key={item.id} className="card">
                <div className="badge-row">
                  <span className="badge">{item.stationName}</span>
                  {areaLabel && <span className="badge">{areaLabel}</span>}
                  <span className={`badge ${rem.urgency}`}>{rem.label}</span>
                  {item.sameDayPart && (
                    <span className={item.sameDayPart.isSequential ? 'badge' : 'badge soon'}>
                      {item.sameDayPart.label}
                    </span>
                  )}
                  {isFavSeries && <span className="badge fav-series">★お気に入り番組</span>}
                  {item.entry && <span className="badge">保存済</span>}
                  {item.entry?.isStarred && <span className="badge kamikai">★ 神回</span>}
                  {audioPath && <span className="badge normal">音楽連携</span>}
                </div>
                <strong style={{ fontSize: 13 }}>{item.title}</strong>
                <div className="meta-line">
                  {formatBroadcastRangeJa(item.startAt, item.endAt)}（{formatDurationJaLabel(item.durationSec)}）
                </div>
                {item.performer && <div className="meta-line">出演: {item.performer}</div>}
                {item.entry?.memo && (
                  <div className="meta-line" style={{ color: 'var(--text-primary)' }}>
                    メモ: {item.entry.memo}
                  </div>
                )}
                {audioPath && <div className="path-pill">{audioPath}</div>}

                <div className="form-row" style={{ justifyContent: 'space-between', marginTop: 2 }}>
                  <div style={{ display: 'flex', gap: 5 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onOpenProgram(item)}
                      disabled={rem.isExpired}
                    >
                      radiko で開く
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void handleCopy(item)}
                    >
                      {copiedId === item.id ? 'コピー済 ✓' : 'コピー'}
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${item.entry?.isStarred ? 'btn-kamikai' : ''}`}
                      onClick={() =>
                        void onQuickSaveEntry({
                          programId: item.id,
                          status: item.entry?.status ?? (rem.isExpired ? 'archived' : 'unheard'),
                          isStarred: !(item.entry?.isStarred ?? false),
                          memo: item.entry?.memo ?? '',
                          userTags: item.entry?.userTags ?? [],
                          audioFilePath: item.entry?.audioFilePath ?? '',
                          matchedKeyword: item.entry?.matchedKeyword ?? null,
                        })
                      }
                      title="この放送回を神回としてマーク／解除"
                    >
                      {item.entry?.isStarred ? '★ 神回' : '☆ 神回'}
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${isFavSeries ? 'btn-primary' : ''}`}
                      onClick={() => void onToggleFavoriteSeries(item)}
                      title="番組シリーズとしてお気に入り登録／解除"
                    >
                      {isFavSeries ? '★ お気に入り' : '☆ お気に入り'}
                    </button>
                    {!item.entry && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() =>
                          void onQuickSaveEntry({
                            programId: item.id,
                            status: rem.isExpired ? 'archived' : 'unheard',
                            isStarred: false,
                            memo: '',
                            userTags: [],
                            audioFilePath: '',
                            matchedKeyword: null,
                          })
                        }
                      >
                        放送回を保存
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
