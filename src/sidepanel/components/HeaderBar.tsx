import type { DbStats, RadikoUrlMatch } from '../../shared/types';

interface HeaderBarProps {
  parsedUrl: RadikoUrlMatch;
  stats: DbStats;
  onOpenRadikoHome: () => void;
  onOpenBulkImport: () => void;
  onOpenKeywords: () => void;
  onOpenFormat: () => void;
}

export function HeaderBar({
  parsedUrl,
  stats,
  onOpenRadikoHome,
  onOpenBulkImport,
  onOpenKeywords,
  onOpenFormat,
}: HeaderBarProps) {
  const statusLabel =
    parsedUrl.kind === 'timefree'
      ? `TF: ${parsedUrl.stationId}`
      : parsedUrl.kind === 'live'
        ? `LIVE: ${parsedUrl.stationId}`
        : parsedUrl.url.includes('radiko.jp')
          ? 'radiko.jp'
          : 'radiko 未表示';

  return (
    <header className="header-bar">
      <div className="header-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 13.5 }}>Radio Companion</strong>
          <span className="badge">{statusLabel}</span>
        </div>
        <button type="button" className="btn btn-sm" onClick={onOpenRadikoHome}>
          radiko を開く
        </button>
      </div>

      <div className="meta-line">
        お気に入り番組: {stats.favoriteSeries} / 保存した放送回: {stats.entries} / 番組表DB:{' '}
        {stats.programs}
        {stats.linkedAudioCount > 0 ? `（音楽連携: ${stats.linkedAudioCount}）` : ''}
      </div>

      <div className="header-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={onOpenBulkImport}>
          番組表を一括取得
        </button>
        <button type="button" className="btn btn-sm" onClick={onOpenKeywords}>
          キーワード監視
        </button>
        <button type="button" className="btn btn-sm" onClick={onOpenFormat}>
          書式設定
        </button>
      </div>
    </header>
  );
}
