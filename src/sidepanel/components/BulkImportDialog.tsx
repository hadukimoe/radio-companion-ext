import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  compareRadikoAreaIds,
  formatRadikoAreaLabel,
  matchesRadikoAreaFilter,
  RADIKO_REGIONS,
} from '../../providers/radiko/areas';
import type { BulkImportProgress, StationRecord } from '../../shared/types';

interface BulkImportDialogProps {
  open: boolean;
  stations: StationRecord[];
  retentionDays: 7 | 30;
  progress: BulkImportProgress | null;
  onClose: () => void;
  onRefreshStations: () => Promise<void>;
  onToggleFavoriteStation: (station: StationRecord) => Promise<void>;
  onStartImport: (stationIds: string[], mode: 'weekly' | 'days', days: number) => Promise<void>;
  onCancelImport: () => void;
}

export function BulkImportDialog({
  open,
  stations,
  retentionDays,
  progress,
  onClose,
  onRefreshStations,
  onToggleFavoriteStation,
  onStartImport,
  onCancelImport,
}: BulkImportDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const areaFilterId = useId();
  const modeId = useId();
  const daysId = useId();

  const [areaFilter, setAreaFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [mode, setMode] = useState<'weekly' | 'days'>('weekly');
  const [days, setDays] = useState<number>(retentionDays);
  const [refreshing, setRefreshing] = useState(false);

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
    if (!areaFilter) return stations;
    return stations.filter((s) => matchesRadikoAreaFilter(s.areaId, areaFilter));
  }, [stations, areaFilter]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setDays(retentionDays);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, retentionDays]);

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

  const isRunning = progress?.phase === 'running';

  const toggleStation = (stationId: string) => {
    setSelectedIds((prev) =>
      prev.includes(stationId) ? prev.filter((id) => id !== stationId) : [...prev, stationId],
    );
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshStations();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: isRunning ? 'none' : 'any' } as Record<string, string>)}
    >
      <div className="dialog-header">
        <h1 id={titleId}>番組表の一括取得</h1>
        <button
          type="button"
          className="btn btn-sm"
          disabled={isRunning}
          onClick={() => dialogRef.current?.close('close')}
        >
          閉じる
        </button>
      </div>

      <div className="dialog-body">
        <div className="form-row" style={{ justifyContent: 'space-between' }}>
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor={areaFilterId}>エリアで絞り込み</label>
            <select
              id={areaFilterId}
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
            >
              <option value="">全国（{stations.length}局）</option>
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
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void handleRefresh()}
            disabled={refreshing || isRunning}
          >
            {refreshing ? '更新中...' : '局一覧を更新'}
          </button>
        </div>

        <div className="form-row" style={{ justifyContent: 'space-between' }}>
          <span className="meta-line">選択中: {selectedIds.length} 局</span>
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setSelectedIds(stations.filter((s) => s.isFavorite).map((s) => s.stationId))}
            >
              ★お気に入り
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setSelectedIds(filteredStations.map((s) => s.stationId))}
            >
              表示中全選択
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setSelectedIds([])}>
              解除
            </button>
          </div>
        </div>

        <div className="station-grid scroller">
          {filteredStations.map((st) => {
            const checked = selectedIds.includes(st.stationId);
            return (
              <div key={st.key} className="station-item">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={isRunning}
                  onChange={() => toggleStation(st.stationId)}
                  aria-label={st.name}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ padding: '1px 4px', border: 'none', background: 'transparent' }}
                  onClick={() => void onToggleFavoriteStation(st)}
                  title="お気に入り局を切り替え"
                >
                  {st.isFavorite ? '★' : '☆'}
                </button>
                <span
                  style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  onClick={() => !isRunning && toggleStation(st.stationId)}
                >
                  {st.name}
                </span>
              </div>
            );
          })}
        </div>

        <div className="form-row">
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor={modeId}>取得範囲</label>
            <select
              id={modeId}
              value={mode}
              disabled={isRunning}
              onChange={(e) => setMode(e.target.value as 'weekly' | 'days')}
            >
              <option value="weekly">週間番組表（直近〜今週分）</option>
              <option value="days">過去 N 日分（最大30日遡り）</option>
            </select>
          </div>

          {mode === 'days' && (
            <div className="field" style={{ width: 100 }}>
              <label htmlFor={daysId}>日数（1〜30）</label>
              <input
                id={daysId}
                type="number"
                min={1}
                max={30}
                value={days}
                disabled={isRunning}
                onChange={(e) => setDays(Math.max(1, Math.min(30, Number(e.target.value) || 1)))}
              />
            </div>
          )}
        </div>

        {progress && (
          <div className="status-banner">
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
              <strong>{progress.currentLabel}</strong>
              <span>
                {progress.completedSteps} / {progress.totalSteps}
              </span>
            </div>
            <progress
              className="progress-bar"
              max={Math.max(1, progress.totalSteps)}
              value={progress.completedSteps}
            />
            <div className="meta-line" style={{ marginTop: 5 }}>
              保存: {progress.importedPrograms} 件 / キーワード自動追加: {progress.autoAddedEntries} 件
            </div>
            {progress.errorMessage && (
              <div style={{ color: 'var(--danger)', marginTop: 4 }}>{progress.errorMessage}</div>
            )}
          </div>
        )}
      </div>

      <div className="dialog-footer">
        {isRunning ? (
          <button type="button" className="btn btn-danger" onClick={onCancelImport}>
            キャンセル
          </button>
        ) : (
          <>
            <button
              type="button"
              className="btn"
              onClick={() => dialogRef.current?.close('cancel')}
            >
              閉じる
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={selectedIds.length === 0}
              onClick={() => void onStartImport(selectedIds, mode, days)}
            >
              一括取得を開始
            </button>
          </>
        )}
      </div>
    </dialog>
  );
}
