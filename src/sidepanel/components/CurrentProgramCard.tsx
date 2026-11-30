import { useEffect, useId, useState } from 'react';
import {
  isLocalhostOrLoopbackUrl,
  searchEverythingForProgramDetailed,
} from '../../integrations/everything';
import { formatRadikoAreaLabel } from '../../providers/radiko/areas';
import { formatDurationJaLabel, formatProgramCopyText } from '../../shared/programFormatter';
import { stripPartSuffix } from '../../shared/seriesMatcher';
import type { AppSettings } from '../../shared/settings';
import { formatBroadcastRangeJa, getProgramRemainingTimeInfo } from '../../shared/temporal';
import type {
  EntryStatus,
  ProgramWithEntry,
  RadikoUrlMatch,
  UpsertEntryInput,
} from '../../shared/types';

interface CurrentProgramCardProps {
  parsedUrl: RadikoUrlMatch;
  program: ProgramWithEntry | null;
  loading: boolean;
  retentionDays: 7 | 30;
  settings: AppSettings;
  isFavoriteSeries: boolean;
  onToggleFavoriteSeries: (program: ProgramWithEntry) => Promise<void>;
  onRefreshCurrent: () => void;
  onOpenRadikoHome: () => void;
  onOpenFormat: () => void;
  onOpenOptions: () => void;
  onSaveEntry: (input: UpsertEntryInput) => Promise<void>;
  onDeleteEntry: (programId: string) => Promise<void>;
}

const STATUS_LABELS: Record<EntryStatus, string> = {
  unheard: '未聴',
  listening: '聴取中',
  listened: '聴取済',
  archived: 'アーカイブ',
};

export function CurrentProgramCard({
  parsedUrl,
  program,
  loading,
  retentionDays,
  settings,
  isFavoriteSeries,
  onToggleFavoriteSeries,
  onRefreshCurrent,
  onOpenRadikoHome,
  onOpenFormat,
  onOpenOptions,
  onSaveEntry,
  onDeleteEntry,
}: CurrentProgramCardProps) {
  const statusId = useId();
  const memoId = useId();
  const tagsId = useId();
  const audioPathId = useId();

  const [status, setStatus] = useState<EntryStatus>('unheard');
  const [isStarred, setIsStarred] = useState(false);
  const [memo, setMemo] = useState('');
  const [userTagsText, setUserTagsText] = useState('');
  const [audioFilePath, setAudioFilePath] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [evMsg, setEvMsg] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedPath, setCopiedPath] = useState(false);
  const [searchingEv, setSearchingEv] = useState(false);

  useEffect(() => {
    setEvMsg('');
  }, [program?.id]);

  useEffect(() => {
    if (program?.entry) {
      setStatus(program.entry.status);
      setIsStarred(program.entry.isStarred);
      setMemo(program.entry.memo);
      setUserTagsText(program.entry.userTags.join(', '));
      setAudioFilePath(program.entry.audioFilePath ?? '');
    } else {
      setStatus('unheard');
      setIsStarred(false);
      setMemo('');
      setUserTagsText('');
      setAudioFilePath('');
    }
    setSavedMsg('');
    setCopied(false);
    setCopiedPath(false);
  }, [program?.id, program?.entry?.updatedAt]);

  if (parsedUrl.kind === 'other') {
    return (
      <div className="empty-state">
        <p style={{ marginTop: 0 }}>
          ブラウザのタブで <strong>radiko.jp の番組ページ（タイムフリー）</strong> または{' '}
          <strong>ライブ再生ページ</strong> を開くと、ここに番組表DBへ保存された放送回の詳細と「お気に入り番組」登録・放送回保存・コピーが表示されます。
        </p>
        {!parsedUrl.url.includes('radiko.jp') && (
          <button type="button" className="btn btn-primary btn-sm" onClick={onOpenRadikoHome}>
            radiko.jp を開く
          </button>
        )}
      </div>
    );
  }

  if (loading) {
    return <div className="status-banner">番組情報を取得中...</div>;
  }

  if (!program) {
    return (
      <div className="empty-state">
        <p style={{ marginTop: 0 }}>現在のタブの番組情報を取得できませんでした。</p>
        <button type="button" className="btn btn-sm" onClick={onRefreshCurrent}>
          再取得する
        </button>
      </div>
    );
  }

  const remaining = getProgramRemainingTimeInfo(program.ft, retentionDays);
  const copyText = formatProgramCopyText(program, {
    template: settings.copyTemplate,
    sanitizeForFilename: settings.sanitizeForFilename,
  });
  const areaLabel = program.areaId
    ? formatRadikoAreaLabel(program.areaId, program.areaName)
    : program.areaName || '—';

  const handleCopy = async () => {
    await navigator.clipboard.writeText(copyText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleCopyPath = async () => {
    if (!audioFilePath.trim()) return;
    await navigator.clipboard.writeText(audioFilePath.trim());
    setCopiedPath(true);
    setTimeout(() => setCopiedPath(false), 2000);
  };

  const handleSearchEverything = () => {
    if (!settings.everything.enabled) {
      onOpenOptions();
      return;
    }
    if (!isLocalhostOrLoopbackUrl(settings.everything.serverUrl)) {
      setEvMsg('Everything URL は http://127.0.0.1 または http://localhost を設定してください');
      return;
    }

    void (async () => {
      setSearchingEv(true);
      setEvMsg('');
      try {
        const detail = await searchEverythingForProgramDetailed(copyText, settings.everything);
        if (detail.matchedPath) {
          setAudioFilePath(detail.matchedPath);
          await onSaveEntry({
            programId: program.id,
            status: program.entry?.status ?? status,
            isStarred: program.entry?.isStarred ?? isStarred,
            memo: program.entry?.memo ?? memo,
            userTags:
              program.entry?.userTags ??
              userTagsText
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
            audioFilePath: detail.matchedPath,
            matchedKeyword: program.entry?.matchedKeyword ?? null,
          });
          setEvMsg('音楽ファイルを検出して関連付けました');
        } else if (detail.totalResults === 0) {
          setEvMsg('Everything で一致する音楽ファイルが見つかりませんでした（検索結果 0 件）');
        } else {
          setEvMsg(
            `Everything から ${detail.totalResults} 件返りましたが一致しませんでした（例: ${detail.inspectedFiles[0] ?? 'ファイル名不明'}）`,
          );
        }
      } catch (err) {
        setEvMsg(`Everything 検索エラー: ${(err as Error).message}`);
      } finally {
        setSearchingEv(false);
      }
    })();
  };

  const parsedTags = userTagsText
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    try {
      await onSaveEntry({
        programId: program.id,
        status,
        isStarred,
        memo,
        userTags: parsedTags,
        audioFilePath,
        matchedKeyword: program.entry?.matchedKeyword ?? null,
      });
      setSavedMsg('この放送回を保存しました');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="list-stack scroller" style={{ flex: 1 }}>
      <div className="card">
        <div className="program-header">
          {/^https?:\/\//i.test(program.imageUrl) && (
            <img className="program-thumb" src={program.imageUrl} alt="" />
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="badge-row" style={{ marginBottom: 4 }}>
              <span className="badge">{program.stationName}</span>
              <span className={`badge ${remaining.urgency}`}>{remaining.label}</span>
              {program.sameDayPart && (
                <span className={program.sameDayPart.isSequential ? 'badge' : 'badge soon'}>
                  {program.sameDayPart.label}
                </span>
              )}
              {program.entry && (
                <span className="badge">{STATUS_LABELS[program.entry.status]}</span>
              )}
              {program.entry?.isStarred && <span className="badge kamikai">★ 神回</span>}
            </div>
            <h2 className="program-title">{program.title}</h2>
            <div className="meta-line">{formatBroadcastRangeJa(program.startAt, program.endAt)}</div>
          </div>
        </div>

        <button
          type="button"
          className={`btn btn-sm ${isFavoriteSeries ? 'btn-primary' : ''}`}
          onClick={() => void onToggleFavoriteSeries(program)}
        >
          {isFavoriteSeries
            ? '★ お気に入り番組（シリーズ）に登録済'
            : stripPartSuffix(program.title) !== program.title
              ? `☆「${stripPartSuffix(program.title)}」をお気に入り番組に登録（Part分割まとめて追跡）`
              : '☆ この番組を「お気に入り番組」に登録（シリーズ追跡）'}
        </button>

        <div className="detail-grid">
          <span className="detail-label">放送エリア</span>
          <span className="detail-value">{areaLabel}</span>

          <span className="detail-label">放送時間</span>
          <span className="detail-value">{formatDurationJaLabel(program.durationSec)}</span>

          <span className="detail-label">出演者</span>
          <span className="detail-value">{program.performer || '—'}</span>

          <span className="detail-label">番組サイト</span>
          <span className="detail-value">
            {/^https?:\/\//i.test(program.programUrl) ? (
              <a href={program.programUrl} target="_blank" rel="noreferrer">
                {program.programUrl}
              </a>
            ) : (
              '—'
            )}
          </span>
        </div>

        <div className="copy-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
            <span className="meta-line">番組情報文字列</span>
            <div style={{ display: 'flex', gap: 4 }}>
              <button type="button" className="btn btn-sm" onClick={onOpenFormat}>
                書式変更
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleCopy()}>
                {copied ? 'コピー済 ✓' : 'コピー'}
              </button>
            </div>
          </div>
          <code className="copy-preview">{copyText}</code>
        </div>

        {(program.description || program.info) && (
          <p className="program-desc scroller">
            {[program.description, program.info].filter(Boolean).join('\n\n')}
          </p>
        )}

        <form onSubmit={handleSubmit} className="list-stack">
          <div className="field">
            <label htmlFor={audioPathId}>音楽ファイルパス（この放送回の音声ファイル）</label>
            <div className="form-row" style={{ flexWrap: 'nowrap' }}>
              <input
                id={audioPathId}
                type="text"
                value={audioFilePath}
                onChange={(e) => setAudioFilePath(e.target.value)}
                placeholder="例: D:\Radio\番組名(局)(20261128-0100).m4a"
              />
              {audioFilePath.trim() && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void handleCopyPath()}
                  title="この音楽ファイルパスをクリップボードにコピー"
                >
                  {copiedPath ? '済 ✓' : 'パスコピー'}
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                disabled={searchingEv}
                onClick={handleSearchEverything}
                title={
                  settings.everything.enabled
                    ? 'Everything で一致する音楽ファイルを検索'
                    : 'クリックして設定画面で Everything 連携を有効化'
                }
              >
                {searchingEv
                  ? '検索中...'
                  : settings.everything.enabled
                    ? 'Everything検索'
                    : 'Everything設定'}
              </button>
            </div>
            {evMsg && (
              <div className="meta-line" style={{ marginTop: 4 }}>
                {evMsg}
              </div>
            )}
          </div>

          <div className="form-row">
            <div className="field" style={{ flex: 1 }}>
              <label htmlFor={statusId}>聴取ステータス</label>
              <select
                id={statusId}
                value={status}
                onChange={(e) => setStatus(e.target.value as EntryStatus)}
              >
                <option value="unheard">未聴（あとで聴く）</option>
                <option value="listening">聴取中</option>
                <option value="listened">聴取済</option>
                <option value="archived">アーカイブ（保存のみ）</option>
              </select>
            </div>
            <button
              type="button"
              className={`btn ${isStarred ? 'btn-kamikai' : ''}`}
              onClick={() => setIsStarred((prev) => !prev)}
              title="この放送回を神回としてマーク"
            >
              {isStarred ? '★ 神回' : '☆ 神回'}
            </button>
          </div>

          <div className="field">
            <label htmlFor={tagsId}>マイタグ（カンマ区切り）</label>
            <input
              id={tagsId}
              type="text"
              value={userTagsText}
              onChange={(e) => setUserTagsText(e.target.value)}
              placeholder="例: 作業用, ゲスト回, おすすめ"
            />
          </div>

          <div className="field">
            <label htmlFor={memoId}>番組メモ</label>
            <textarea
              id={memoId}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="気になった話題やタイムスタンプなど（Cmd/Ctrl+Enterで保存）"
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
            />
          </div>

          <div className="form-row" style={{ justifyContent: 'space-between' }}>
            <div>
              {program.entry && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => void onDeleteEntry(program.id)}
                >
                  保存を解除
                </button>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {savedMsg && <span className="meta-line">{savedMsg}</span>}
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {program.entry ? '保存した放送回を更新' : 'この放送回を保存'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
