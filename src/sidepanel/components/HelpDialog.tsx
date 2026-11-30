import { useId } from 'react';
import type { DbStats } from '../../shared/types';
import { useNativeDialog } from './useNativeDialog';

interface HelpDialogProps {
  open: boolean;
  stats: DbStats;
  onClose: () => void;
  onOpenBulkImport: () => void;
  onOpenOptions: () => void;
}

export function HelpDialog({
  open,
  stats,
  onClose,
  onOpenBulkImport,
  onOpenOptions,
}: HelpDialogProps) {
  const dialogRef = useNativeDialog(open, onClose);
  const titleId = useId();

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="dialog-header">
        <h1 id={titleId}>使い方（お気に入り番組・保存した放送回・番組表DB）</h1>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => dialogRef.current?.close('close')}
        >
          閉じる
        </button>
      </div>

      <div className="dialog-body">
        <div className="status-banner">
          お気に入り番組: <strong>{stats.favoriteSeries}</strong>件 / 保存した放送回:{' '}
          <strong>{stats.entries}</strong>件（音楽連携 <strong>{stats.linkedAudioCount}</strong>件）
          / 番組表DB: <strong>{stats.programs}</strong>件
        </div>

        <section className="help-section">
          <h2>1. 「お気に入り番組」と「保存した放送回」の違い</h2>
          <ul>
            <li>
              <strong>お気に入り番組（シリーズ）:</strong> 毎週追いかけたい番組枠（例: <code>南條愛乃とおしゃべりな夜 / BAYFM78</code>）。登録すると「お気に入り番組」タブから<strong>可能な最大日数分の放送回を一括取得</strong>できます。
            </li>
            <li>
              <strong>保存した放送回（1回分）:</strong> 特定日時の1回分の放送（例: <code>2026/11/28 01:00〜</code>）。聴取期限カウントダウン、メモ、音楽ファイルパスの関連付けを行います。
            </li>
            <li>
              <strong>番組表DB:</strong> 個別・一括で取り込んだすべての放送回データ（期限切れの過去アーカイブ含む）を横断検索できます。
            </li>
          </ul>
        </section>

        <section className="help-section">
          <h2>2. 番組表の取り込み方法</h2>
          <ul>
            <li>
              <strong>自動で個別取り込み:</strong> radiko で放送回ページ（<code>#!/ts/...</code>）やライブページを開くと、その放送回が自動で <strong>番組表DB</strong> に保存されます。
            </li>
            <li>
              <strong>お気に入り番組から一括取得:</strong> 「お気に入り番組」タブの上部ボタンから、お気に入り番組の放送局の過去放送回（7日または30日）をまとめて取得できます。
            </li>
          </ul>
        </section>

        <section className="help-section">
          <h2>3. 文字列コピー ＆ Everything 連携</h2>
          <ul>
            <li>
              <strong>「コピー」</strong> で <code>タイトル(放送局)(YYYYMMDD-HHMM)</code> をコピーできます（上部 <strong>「書式設定」</strong> で変更可能）。
            </li>
            <li>
              右下の <strong>「⚙ 設定」</strong> から <strong>Everything HTTP サーバー</strong> を有効にすると、別ドライブへ移動した音楽ファイルも自動検索して関連付けられます。
            </li>
          </ul>
        </section>
      </div>

      <div className="dialog-footer">
        <button
          type="button"
          className="btn"
          onClick={() => {
            dialogRef.current?.close('open-options');
            onOpenOptions();
          }}
        >
          ⚙ 設定を開く
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            dialogRef.current?.close('open-bulk');
            onOpenBulkImport();
          }}
        >
          番組表を一括取得
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => dialogRef.current?.close('done')}
        >
          閉じる
        </button>
      </div>
    </dialog>
  );
}
