import { useId, useState } from 'react';
import { formatRadikoAreaLabel } from '../../providers/radiko/areas';
import { formatDurationJaLabel, formatProgramCopyText } from '../../shared/programFormatter';
import type { AppSettings } from '../../shared/settings';
import { formatBroadcastRangeJa, getProgramRemainingTimeInfo } from '../../shared/temporal';
import type { EntryStatus, ProgramWithEntry, UpsertEntryInput, WatchlistFilter } from '../../shared/types';

interface WatchlistPanelProps {
  items: ProgramWithEntry[];
  filter: WatchlistFilter;
  retentionDays: 7 | 30;
  settings: AppSettings;
  matchingAudio: boolean;
  matchStatusMsg: string;
  onChangeFilter: (next: WatchlistFilter) => void;
  onOpenProgram: (program: ProgramWithEntry) => void;
  onQuickSaveEntry: (input: UpsertEntryInput) => Promise<void>;
  onMatchEverythingAll: () => void;
}

const STATUS_LABELS: Record<EntryStatus, string> = {
  unheard: '未聴',
  listening: '聴取中',
  listened: '聴取済',
  archived: 'アーカイブ',
};

export function WatchlistPanel({
  items,
  filter,
  retentionDays,
  settings,
  matchingAudio,
  matchStatusMsg,
  onChangeFilter,
  onOpenProgram,
  onQuickSaveEntry,
  onMatchEverythingAll,
}: WatchlistPanelProps) {
  const filterId = useId();
  const expiredCheckId = useId();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedPathId, setCopiedPathId] = useState<string | null>(null);

  const handleCopy = async (item: ProgramWithEntry) => {
    const text = formatProgramCopyText(item, {
      template: settings.copyTemplate,
      sanitizeForFilename: settings.sanitizeForFilename,
    });
    await navigator.clipboard.writeText(text);
    setCopiedId(item.id);
    setTimeout(() => {
      setCopiedId((cur) => (cur === item.id ? null : cur));
    }, 2000);
  };

  const handleCopyPath = async (item: ProgramWithEntry) => {
    const p = item.entry?.audioFilePath?.trim();
    if (!p) return;
    await navigator.clipboard.writeText(p);
    setCopiedPathId(item.id);
    setTimeout(() => {
      setCopiedPathId((cur) => (cur === item.id ? null : cur));
    }, 2000);
  };

  return (
    <div className="list-stack" style={{ flex: 1, minHeight: 0 }}>
      <div className="form-row" style={{ justifyContent: 'space-between' }}>
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor={filterId}>表示対象</label>
          <select
            id={filterId}
            value={filter.statusFilter ?? 'active'}
            onChange={(e) =>
              onChangeFilter({
                ...filter,
                statusFilter: e.target.value as WatchlistFilter['statusFilter'],
              })
            }
          >
            <option value="active">未聴・聴取中（聴き忘れ防止）</option>
            <option value="starred">★ 神回のみ</option>
            <option value="all">すべて</option>
            <option value="listened">聴取済のみ</option>
            <option value="archived">アーカイブのみ</option>
          </select>
        </div>
        <label
          htmlFor={expiredCheckId}
          style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, paddingBottom: 6, cursor: 'pointer' }}
        >
          <input
            id={expiredCheckId}
            type="checkbox"
            checked={Boolean(filter.includeExpired)}
            onChange={(e) => onChangeFilter({ ...filter, includeExpired: e.target.checked })}
          />
          期限切れ含む
        </label>
      </div>

      <div className="form-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="meta-line">期限が近い順に表示（現在: {retentionDays}日基準）</span>
        <button
          type="button"
          className="btn btn-sm"
          disabled={matchingAudio || items.length === 0}
          onClick={onMatchEverythingAll}
          title={
            settings.everything.enabled
              ? 'Everything で保存した放送回の音楽ファイルパスを一括照合'
              : '設定画面で Everything 連携を有効にして照合'
          }
        >
          {matchingAudio ? '照合中...' : '音楽ファイル一括照合'}
        </button>
      </div>

      {matchStatusMsg && <div className="status-banner">{matchStatusMsg}</div>}

      <div className="list-stack scroller" style={{ flex: 1 }}>
        {items.length === 0 ? (
          <div className="empty-state">
            該当する「保存した放送回」がありません。
            <br />
            「今の放送回」や「番組表DB」から放送回を保存するか、「お気に入り番組」タブで一括取得できます。
          </div>
        ) : (
          items.map((item) => {
            const rem = getProgramRemainingTimeInfo(item.ft, retentionDays);
            const currentStatus = item.entry?.status ?? 'unheard';
            const areaLabel = item.areaId
              ? formatRadikoAreaLabel(item.areaId, item.areaName)
              : item.areaName || '';
            const audioPath = item.entry?.audioFilePath?.trim() ?? '';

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
                  <span className="badge">{STATUS_LABELS[currentStatus]}</span>
                  {item.entry?.isStarred && <span className="badge kamikai">★ 神回</span>}
                  {item.entry?.matchedKeyword && (
                    <span
                      className={
                        item.entry.matchedKeyword.startsWith('枠一致')
                          ? 'badge soon'
                          : 'badge'
                      }
                    >
                      {item.entry.matchedKeyword.startsWith('★') ||
                      item.entry.matchedKeyword.startsWith('枠一致')
                        ? item.entry.matchedKeyword
                        : `KW: ${item.entry.matchedKeyword}`}
                    </span>
                  )}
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
                {audioPath && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span className="path-pill" style={{ flex: 1 }} title={audioPath}>
                      {audioPath}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void handleCopyPath(item)}
                      title="この音楽ファイルパスをクリップボードにコピー"
                    >
                      {copiedPathId === item.id ? '済 ✓' : 'パスコピー'}
                    </button>
                  </div>
                )}

                <div className="form-row" style={{ justifyContent: 'space-between', marginTop: 2 }}>
                  <div style={{ display: 'flex', gap: 5 }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => onOpenProgram(item)}
                      disabled={rem.isExpired}
                      title={rem.isExpired ? `タイムフリー（${retentionDays}日）の聴取期限を過ぎています` : 'ブラウザで番組ページを開く'}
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
                  <div style={{ display: 'flex', gap: 5 }}>
                    {currentStatus !== 'listened' && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          void onQuickSaveEntry({
                            programId: item.id,
                            status: 'listened',
                            isStarred: item.entry?.isStarred ?? false,
                            memo: item.entry?.memo ?? '',
                            userTags: item.entry?.userTags ?? [],
                            audioFilePath: item.entry?.audioFilePath ?? '',
                            matchedKeyword: item.entry?.matchedKeyword ?? null,
                          })
                        }
                      >
                        聴取済
                      </button>
                    )}
                    <button
                      type="button"
                      className={`btn btn-sm ${item.entry?.isStarred ? 'btn-kamikai' : ''}`}
                      title="この放送回を神回としてマーク"
                      onClick={() =>
                        void onQuickSaveEntry({
                          programId: item.id,
                          status: currentStatus,
                          isStarred: !(item.entry?.isStarred ?? false),
                          memo: item.entry?.memo ?? '',
                          userTags: item.entry?.userTags ?? [],
                          audioFilePath: item.entry?.audioFilePath ?? '',
                          matchedKeyword: item.entry?.matchedKeyword ?? null,
                        })
                      }
                    >
                      {item.entry?.isStarred ? '★ 神回' : '☆ 神回'}
                    </button>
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
