import { useId, useMemo, useState } from 'react';
import { formatRadikoAreaLabel } from '../../providers/radiko/areas';
import { formatBroadcastSlotJa } from '../../shared/seriesMatcher';
import type {
  AddFavoriteSeriesInput,
  BulkImportProgress,
  FavoriteSeriesMatchMode,
  FavoriteSeriesRecord,
  StationRecord,
} from '../../shared/types';

interface FavoriteSeriesPanelProps {
  seriesList: FavoriteSeriesRecord[];
  stations: StationRecord[];
  retentionDays: 7 | 30;
  bulkProgress: BulkImportProgress | null;
  episodeCountsBySeriesKey: Record<string, number>;
  onAddSeries: (input: AddFavoriteSeriesInput) => Promise<number>;
  onUpdateSeries: (
    key: string,
    patch: {
      title?: string;
      autoTrack?: boolean;
      matchMode?: FavoriteSeriesMatchMode;
      trackBySlot?: boolean;
    },
  ) => Promise<void>;
  onDeleteSeries: (key: string) => Promise<void>;
  onFetchFavoritesAll: () => void;
  onFetchSingleStation: (stationId: string) => void;
  onCancelBulk: () => void;
  onViewEpisodes: (series: FavoriteSeriesRecord) => void;
}

export function FavoriteSeriesPanel({
  seriesList,
  stations,
  retentionDays,
  bulkProgress,
  episodeCountsBySeriesKey,
  onAddSeries,
  onUpdateSeries,
  onDeleteSeries,
  onFetchFavoritesAll,
  onFetchSingleStation,
  onCancelBulk,
  onViewEpisodes,
}: FavoriteSeriesPanelProps) {
  const titleInputId = useId();
  const stationSelectId = useId();
  const matchModeId = useId();

  const [title, setTitle] = useState('');
  const [stationId, setStationId] = useState('');
  const [matchMode, setMatchMode] = useState<FavoriteSeriesMatchMode>('contains');
  const [feedback, setFeedback] = useState('');
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  const isRunning = bulkProgress?.phase === 'running';

  const uniqueStationCount = useMemo(() => {
    return new Set(seriesList.map((s) => s.stationId)).size;
  }, [seriesList]);

  const handleManualAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || !stationId) return;
    const autoAdded = await onAddSeries({
      stationId,
      title: trimmed,
      matchMode,
      autoTrack: true,
    });
    setTitle('');
    setFeedback(`「${trimmed}」をお気に入り番組に追加しました（既存番組表から ${autoAdded} 件を自動保存）`);
  };

  return (
    <div className="list-stack" style={{ flex: 1, minHeight: 0 }}>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
          <strong style={{ fontSize: 12.5 }}>お気に入り番組の放送回を一括取得</strong>
          <span className="badge">{uniqueStationCount} 局 / 過去{retentionDays}日</span>
        </div>
        <p className="meta-line" style={{ margin: 0 }}>
          登録したお気に入り番組の放送局を対象に、現在有効な最大日数（{retentionDays}日分）の番組表を取得し、一致した放送回を自動で「保存した放送回」へ追加します。
        </p>

        <div className="form-row" style={{ justifyContent: 'space-between' }}>
          {isRunning ? (
            <button type="button" className="btn btn-danger btn-sm" onClick={onCancelBulk}>
              取得をキャンセル
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%' }}
              disabled={seriesList.length === 0}
              onClick={onFetchFavoritesAll}
            >
              お気に入り番組の放送回を一括取得（過去{retentionDays}日分）
            </button>
          )}
        </div>

        {bulkProgress && (
          <div className="status-banner">
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
              <strong>{bulkProgress.currentLabel}</strong>
              <span>
                {bulkProgress.completedSteps} / {bulkProgress.totalSteps}
              </span>
            </div>
            <progress
              className="progress-bar"
              max={Math.max(1, bulkProgress.totalSteps)}
              value={bulkProgress.completedSteps}
            />
            <div className="meta-line" style={{ marginTop: 4 }}>
              番組表保存: {bulkProgress.importedPrograms}件 / 自動追加された放送回:{' '}
              {bulkProgress.autoAddedEntries}件
            </div>
            {bulkProgress.errorMessage && (
              <div style={{ color: 'var(--danger)', marginTop: 4 }}>{bulkProgress.errorMessage}</div>
            )}
          </div>
        )}
      </div>

      <details className="card">
        <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>
          ＋ 手動でお気に入り番組を追加
        </summary>
        <form onSubmit={handleManualAdd} className="list-stack" style={{ marginTop: 8 }}>
          <div className="field">
            <label htmlFor={titleInputId}>番組名（シリーズ名）</label>
            <input
              id={titleInputId}
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例: 南條愛乃とおしゃべりな夜 / FUNKY FRIDAY"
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
            <span className="meta-line">
              「Part1」「(1)」「第1部」等の分割表記は自動で除いて登録されます。
            </span>
          </div>

          <div className="form-row">
            <div className="field" style={{ flex: 1, minWidth: 140 }}>
              <label htmlFor={stationSelectId}>放送局</label>
              <select
                id={stationSelectId}
                value={stationId}
                onChange={(e) => setStationId(e.target.value)}
              >
                <option value="">放送局を選択...</option>
                {stations.map((s) => (
                  <option key={s.key} value={s.stationId}>
                    {s.isFavorite ? '★ ' : ''}
                    {s.name} - {formatRadikoAreaLabel(s.areaId, s.areaName)}
                  </option>
                ))}
              </select>
            </div>

            <div className="field" style={{ width: 115 }}>
              <label htmlFor={matchModeId}>一致条件</label>
              <select
                id={matchModeId}
                value={matchMode}
                onChange={(e) => setMatchMode(e.target.value as FavoriteSeriesMatchMode)}
              >
                <option value="contains">部分一致</option>
                <option value="exact">完全一致</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={!title.trim() || !stationId}
          >
            お気に入り番組に登録
          </button>
        </form>
      </details>

      {feedback && <div className="status-banner">{feedback}</div>}

      <div className="list-stack scroller" style={{ flex: 1 }}>
        {seriesList.length === 0 ? (
          <div className="empty-state">
            お気に入り番組がまだ登録されていません。
            <br />
            「今の放送回」や「番組表DB」から <strong>「☆ お気に入り番組」</strong> を押すか、上のフォームから追加してください。
          </div>
        ) : (
          seriesList.map((series) => {
            const areaLabel = series.areaId
              ? formatRadikoAreaLabel(series.areaId, series.areaName)
              : series.areaName || '';
            const count = episodeCountsBySeriesKey[series.key] ?? 0;
            const slots = series.slots ?? [];
            const visibleSlots = slots.slice(0, 4);
            const extraSlotCount = Math.max(0, slots.length - visibleSlots.length);
            const isEditing = editingKey === series.key;

            return (
              <div key={series.key} className="card">
                <div className="badge-row">
                  <span className="badge">{series.stationName}</span>
                  {areaLabel && <span className="badge">{areaLabel}</span>}
                  <span className="badge">DB一致: {count}回</span>
                  {series.radikoMasterId && (
                    <span className="badge">ID: {series.radikoMasterId}</span>
                  )}
                  {visibleSlots.map((slot) => (
                    <span key={`${slot.weekday}-${slot.startTime}`} className="badge">
                      {formatBroadcastSlotJa(slot)}
                    </span>
                  ))}
                  {extraSlotCount > 0 && <span className="badge">+{extraSlotCount}枠</span>}
                </div>

                {isEditing ? (
                  <div className="form-row" style={{ alignItems: 'center', gap: 5 }}>
                    <input
                      type="text"
                      style={{ flex: 1 }}
                      value={editingTitle}
                      onChange={(e) => setEditingTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                          const next = editingTitle.trim();
                          if (next) {
                            void onUpdateSeries(series.key, { title: next }).then(() => {
                              setEditingKey(null);
                            });
                          }
                        } else if (e.key === 'Escape') {
                          setEditingKey(null);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={!editingTitle.trim()}
                      onClick={() => {
                        const next = editingTitle.trim();
                        if (!next) return;
                        void onUpdateSeries(series.key, { title: next }).then(() => {
                          setEditingKey(null);
                        });
                      }}
                    >
                      保存
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setEditingKey(null)}
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <strong style={{ fontSize: 13 }}>{series.title}</strong>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setEditingKey(series.key);
                        setEditingTitle(series.title);
                      }}
                    >
                      タイトル編集
                    </button>
                  </div>
                )}

                <div className="form-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={series.autoTrack}
                        onChange={(e) =>
                          void onUpdateSeries(series.key, { autoTrack: e.target.checked })
                        }
                      />
                      新着放送回を自動保存
                    </label>
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 5,
                        fontSize: 11,
                        cursor: slots.length > 0 ? 'pointer' : 'not-allowed',
                        opacity: slots.length > 0 ? 1 : 0.6,
                      }}
                      title={
                        slots.length > 0
                          ? '放送枠（曜日・開始時刻）が一致し番組名が異なる回（改題・特番等）を「枠一致(改題/特番?)」として保存'
                          : '放送枠が1件以上記録されると有効にできます'
                      }
                    >
                      <input
                        type="checkbox"
                        disabled={slots.length === 0}
                        checked={Boolean(series.trackBySlot)}
                        onChange={(e) =>
                          void onUpdateSeries(series.key, { trackBySlot: e.target.checked })
                        }
                      />
                      同じ放送枠も検知（改題/特番チェック）
                    </label>
                  </div>

                  <select
                    aria-label="番組名の一致条件"
                    style={{ width: 'auto', padding: '3px 6px', fontSize: 11 }}
                    value={series.matchMode}
                    onChange={(e) =>
                      void onUpdateSeries(series.key, {
                        matchMode: e.target.value as FavoriteSeriesMatchMode,
                      })
                    }
                  >
                    <option value="contains">番組名: 部分一致</option>
                    <option value="exact">番組名: 完全一致</option>
                  </select>
                </div>

                <div className="form-row" style={{ justifyContent: 'space-between', marginTop: 2 }}>
                  <div style={{ display: 'flex', gap: 5 }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => onViewEpisodes(series)}
                    >
                      放送回を見る
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={isRunning}
                      onClick={() => onFetchSingleStation(series.stationId)}
                    >
                      この局を取得
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => void onDeleteSeries(series.key)}
                  >
                    削除
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
