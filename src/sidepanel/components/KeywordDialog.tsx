import { useEffect, useId, useRef, useState } from 'react';
import type { StationRecord, WatchKeywordRecord } from '../../shared/types';

interface KeywordDialogProps {
  open: boolean;
  keywords: WatchKeywordRecord[];
  stations: StationRecord[];
  onClose: () => void;
  onAddKeyword: (keyword: string, stationId: string | null) => Promise<number>;
  onDeleteKeyword: (id: number) => Promise<void>;
  onApplyNow: () => Promise<number>;
}

export function KeywordDialog({
  open,
  keywords,
  stations,
  onClose,
  onAddKeyword,
  onDeleteKeyword,
  onApplyNow,
}: KeywordDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const keywordInputId = useId();
  const stationSelectId = useId();

  const [keyword, setKeyword] = useState('');
  const [stationId, setStationId] = useState('');
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setFeedback('');
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) {
          dialog.close();
        }
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      return () => {
        dialog.removeEventListener('close', handleClose);
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
    };
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = keyword.trim();
    if (!trimmed) return;
    const autoAdded = await onAddKeyword(trimmed, stationId || null);
    setKeyword('');
    setFeedback(`「${trimmed}」を登録しました（既存DBから ${autoAdded} 件を自動追加）`);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="dialog-header">
        <h1 id={titleId}>聴き忘れ防止キーワード監視</h1>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => dialogRef.current?.close('close')}
        >
          閉じる
        </button>
      </div>

      <div className="dialog-body">
        <p className="meta-line" style={{ margin: 0 }}>
          番組表を取得した際、タイトル・出演者・番組説明に一致する聴取期限内の放送回を自動で「保存した放送回」へ追加します。（番組シリーズ単位の追跡は「お気に入り番組」タブから行えます）
        </p>

        <form onSubmit={handleSubmit} className="card">
          <div className="field">
            <label htmlFor={keywordInputId}>キーワード（番組名・出演者など）</label>
            <input
              id={keywordInputId}
              type="text"
              autoFocus
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="例: オールナイトニッポン / 伊集院光"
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
          </div>

          <div className="form-row">
            <div className="field" style={{ flex: 1 }}>
              <label htmlFor={stationSelectId}>対象局</label>
              <select
                id={stationSelectId}
                value={stationId}
                onChange={(e) => setStationId(e.target.value)}
              >
                <option value="">すべての局</option>
                {stations.map((s) => (
                  <option key={s.key} value={s.stationId}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="btn btn-primary" disabled={!keyword.trim()}>
              追加
            </button>
          </div>
        </form>

        {feedback && <div className="status-banner">{feedback}</div>}

        <div className="list-stack scroller" style={{ maxHeight: 220 }}>
          {keywords.length === 0 ? (
            <div className="empty-state">登録済みの監視キーワードはありません。</div>
          ) : (
            keywords.map((kw) => (
              <div
                key={kw.id}
                className="card"
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
              >
                <div>
                  <strong style={{ fontSize: 12.5 }}>{kw.keyword}</strong>
                  <div className="meta-line">対象局: {kw.stationId ?? 'すべて'}</div>
                </div>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => void onDeleteKeyword(kw.id)}
                >
                  削除
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="dialog-footer">
        <button
          type="button"
          className="btn"
          onClick={async () => {
            const count = await onApplyNow();
            setFeedback(`既存DBへ再適用しました（新規追加: ${count} 件）`);
          }}
        >
          既存DBへ今すぐ再適用
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => dialogRef.current?.close('done')}
        >
          完了
        </button>
      </div>
    </dialog>
  );
}
