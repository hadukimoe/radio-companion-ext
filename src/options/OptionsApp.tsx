import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { openRadioDb } from '../db/indexedDb';
import { ExtensionRepository } from '../db/repository';
import {
  isLocalhostOrLoopbackUrl,
  searchEverythingForProgram,
  testEverythingConnection,
} from '../integrations/everything';
import {
  checkRadikoLoginStatus,
  type RadikoLoginState,
  resolveEffectiveRetentionDays,
  type RetentionMode,
} from '../providers/radiko/loginStatus';
import { buildCsvFromPrograms } from '../shared/programFormatter';
import {
  type AppSettings,
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  saveAppSettings,
  subscribeAppSettingsChanged,
} from '../shared/settings';
import type { BackupPayload, DbStats } from '../shared/types';

const INITIAL_LOGIN: RadikoLoginState = {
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

function downloadTextFile(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function OptionsApp() {
  const repoRef = useRef<ExtensionRepository | null>(null);

  const retentionId = useId();
  const evEnabledId = useId();
  const evUrlId = useId();
  const evExtsId = useId();
  const evFoldersId = useId();
  const importFileId = useId();

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [extText, setExtText] = useState(DEFAULT_APP_SETTINGS.everything.extensions.join(', '));
  const [foldersText, setFoldersText] = useState('');
  const [loginState, setLoginState] = useState<RadikoLoginState>(INITIAL_LOGIN);
  const [stats, setStats] = useState<DbStats>(INITIAL_STATS);

  const [checkingLogin, setCheckingLogin] = useState(false);
  const [evStatusMsg, setEvStatusMsg] = useState('');
  const [evBusy, setEvBusy] = useState(false);
  const [dbStatusMsg, setDbStatusMsg] = useState('');

  const refreshStats = useCallback(async () => {
    const repo = repoRef.current;
    if (!repo) return;
    setStats(await repo.getDbStats());
  }, []);

  useEffect(() => {
    let cancelled = false;
    let db: IDBDatabase | null = null;

    const init = async () => {
      const [loaded, login, openedDb] = await Promise.all([
        loadAppSettings(),
        checkRadikoLoginStatus(),
        openRadioDb(),
      ]);
      db = openedDb;
      if (cancelled) {
        db.close();
        return;
      }

      const repo = new ExtensionRepository(db);
      repoRef.current = repo;
      setSettings(loaded);
      setExtText(loaded.everything.extensions.join(', '));
      setFoldersText(loaded.everything.priorityFolders.join('\n'));
      setLoginState(login);
      await refreshStats();
    };

    void init();

    const unsub = subscribeAppSettingsChanged((next) => {
      setSettings(next);
      setExtText(next.everything.extensions.join(', '));
      setFoldersText(next.everything.priorityFolders.join('\n'));
    });

    return () => {
      cancelled = true;
      unsub();
      repoRef.current = null;
      db?.close();
    };
  }, [refreshStats]);

  const effectiveDays = resolveEffectiveRetentionDays(loginState, settings.retentionMode);

  const buildUpdatedSettings = (): AppSettings => {
    const extensions = extText
      .split(',')
      .map((s) => s.trim().replace(/^\./, '').toLowerCase())
      .filter(Boolean);
    const priorityFolders = foldersText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    return {
      ...settings,
      everything: {
        ...settings.everything,
        extensions: extensions.length > 0 ? extensions : DEFAULT_APP_SETTINGS.everything.extensions,
        priorityFolders,
      },
    };
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = buildUpdatedSettings();
    await saveAppSettings(next);
    setSettings(next);
    setEvStatusMsg('設定を保存しました。');
  };

  const handleTestEverything = () => {
    const current = buildUpdatedSettings();
    const serverUrl = current.everything.serverUrl;
    if (!isLocalhostOrLoopbackUrl(serverUrl)) {
      setEvStatusMsg('安全のため、Everything HTTP サーバーは http://127.0.0.1 または http://localhost のみ指定できます。');
      return;
    }

    void (async () => {
      setEvBusy(true);
      setEvStatusMsg('接続テスト中...');
      try {
        const res = await testEverythingConnection(serverUrl);
        if (res.ok) {
          setEvStatusMsg(
            `接続成功: Everything インデックス件数 ${res.totalResults?.toLocaleString() ?? 0} 件`,
          );
        } else {
          setEvStatusMsg(`接続失敗: ${res.error ?? 'サーバー応答なし'}`);
        }
      } catch (err) {
        setEvStatusMsg(`接続失敗: ${(err as Error).message}`);
      } finally {
        setEvBusy(false);
      }
    })();
  };

  const handleBulkMatchEverything = () => {
    const current = buildUpdatedSettings();
    const serverUrl = current.everything.serverUrl;
    if (!isLocalhostOrLoopbackUrl(serverUrl)) {
      setEvStatusMsg('Everything URL は http://127.0.0.1 または http://localhost を指定してください。');
      return;
    }

    void (async () => {
      const repo = repoRef.current;
      if (!repo) return;
      setEvBusy(true);
      setEvStatusMsg('音楽ファイルパスを一括照合中...');
      try {
        await saveAppSettings(current);
        const list = await repo.listWatchlist(
          { statusFilter: 'all', includeExpired: true, retentionDays: effectiveDays },
          { template: current.copyTemplate, sanitizeForFilename: current.sanitizeForFilename },
        );

        let checked = 0;
        let matched = 0;
        for (const item of list) {
          checked += 1;
          const infoStr = item.programInfoString ?? '';
          if (!infoStr) continue;
          const foundPath = await searchEverythingForProgram(infoStr, current.everything);
          if (foundPath && foundPath !== (item.entry?.audioFilePath ?? '')) {
            await repo.updateAudioFilePath(item.id, foundPath);
            matched += 1;
          }
        }
        await refreshStats();
        setEvStatusMsg(`照合完了: 保存した放送回 ${checked} 件を確認し、${matched} 件の音楽ファイルパスを更新しました。`);
      } catch (err) {
        setEvStatusMsg(`照合エラー: ${(err as Error).message}`);
      } finally {
        setEvBusy(false);
      }
    })();
  };

  const handleRegenerateStrings = async () => {
    const repo = repoRef.current;
    if (!repo) return;
    const count = await repo.regenerateProgramInfoStrings({
      template: settings.copyTemplate,
      sanitizeForFilename: settings.sanitizeForFilename,
    });
    await refreshStats();
    setDbStatusMsg(`番組表DB内の ${count} 件の「番組情報文字列」を再生成しました。`);
  };

  const handleExportJson = async () => {
    const repo = repoRef.current;
    if (!repo) return;
    const payload = await repo.exportBackup();
    const dateStamp = payload.exportedAt.slice(0, 10);
    downloadTextFile(
      JSON.stringify(payload, null, 2),
      `radio-companion-backup-${dateStamp}.json`,
      'application/json',
    );
    setDbStatusMsg(
      `JSONエクスポート完了: お気に入り番組 ${payload.favoriteSeries?.length ?? 0} 件 / 保存した放送回 ${payload.entries.length} 件 / 番組表DB ${payload.programs.length} 件`,
    );
  };

  const handleExportCsv = async () => {
    const repo = repoRef.current;
    if (!repo) return;
    const all = await repo.searchPrograms(
      { includeExpired: true, retentionDays: effectiveDays, limit: 500 },
      { template: settings.copyTemplate, sanitizeForFilename: settings.sanitizeForFilename },
    );
    const csv = buildCsvFromPrograms(all, {
      template: settings.copyTemplate,
      sanitizeForFilename: settings.sanitizeForFilename,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(csv, `radio-companion-programs-${stamp}.csv`, 'text/csv;charset=utf-8');
    setDbStatusMsg(`CSVエクスポート完了（${all.length} 件、11項目＋ステータス・メモ）`);
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const repo = repoRef.current;
    if (!file || !repo) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupPayload;
      const counts = await repo.importBackup(parsed);
      await refreshStats();
      setDbStatusMsg(
        `復元完了: 局 ${counts.stations} 件 / お気に入り番組 ${counts.favoriteSeries} 件 / 保存した放送回 ${counts.entries} 件 / 番組表DB ${counts.programs} 件`,
      );
    } catch (err) {
      setDbStatusMsg(`インポート失敗: ${(err as Error).message}`);
    } finally {
      e.target.value = '';
    }
  };

  const loginLabel = loginState.loggedIn
    ? loginState.hasTimefree30 === false
      ? 'ログイン中（タイムフリー30未契約判定 → 7日）'
      : 'ログイン中（タイムフリー30有効 → 30日）'
    : '未ログイン（通常タイムフリー → 7日）';

  return (
    <div className="options-page scroller">
      <div className="options-container">
        <header className="card">
          <h1 style={{ margin: 0, fontSize: 18 }}>Radio Companion — 拡張機能オプション</h1>
          <p className="meta-line" style={{ margin: 0 }}>
            聴取期限判定、Everything によるローカル音楽ファイルパスの関連付け、およびデータベースのバックアップ・CSV出力を管理します。番組情報文字列の書式設定はサイドパネル上部の「書式設定」からいつでも変更できます。
          </p>
        </header>

        <form onSubmit={handleSave} className="list-stack">
          <section className="card">
            <h2 style={{ margin: 0, fontSize: 15 }}>1. タイムフリー聴取期限の設定</h2>
            <div className="status-banner" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div>
                <div>検出状態: {loginLabel}</div>
                <div className="meta-line">現在の適用期限: {effectiveDays} 日間</div>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                disabled={checkingLogin}
                onClick={() => {
                  void (async () => {
                    setCheckingLogin(true);
                    try {
                      setLoginState(await checkRadikoLoginStatus());
                    } finally {
                      setCheckingLogin(false);
                    }
                  })();
                }}
              >
                {checkingLogin ? '確認中...' : 'ログイン状態を再確認'}
              </button>
            </div>

            <div className="field">
              <label htmlFor={retentionId}>期限モード</label>
              <select
                id={retentionId}
                value={settings.retentionMode}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    retentionMode: e.target.value as RetentionMode,
                  }))
                }
              >
                <option value="auto">自動判定（ログイン中かつTF30可=30日 / 未ログイン=7日）</option>
                <option value="force30">常に30日（タイムフリー30固定）</option>
                <option value="force7">常に7日（無料プラン固定）</option>
              </select>
            </div>
          </section>

          <section id="everything" className="card">
            <h2 style={{ margin: 0, fontSize: 15 }}>
              2. Everything 連携（音楽ファイルパスの自動検索・関連付け）
            </h2>
            <p className="meta-line" style={{ margin: 0 }}>
              Windows 上で起動している Everything の HTTP サーバーを使い、ダウンロードフォルダから別ドライブへ移動した後のファイルも含めて「番組情報文字列.拡張子」に一致する音楽ファイルパスを自動検索・更新します。
            </p>

            <label
              htmlFor={evEnabledId}
              style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
            >
              <input
                id={evEnabledId}
                type="checkbox"
                checked={settings.everything.enabled}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    everything: { ...prev.everything, enabled: e.target.checked },
                  }))
                }
              />
              Everything 連携を有効にする
            </label>

            <div className="form-row">
              <div className="field" style={{ flex: 1, minWidth: 220 }}>
                <label htmlFor={evUrlId}>Everything HTTP サーバー URL</label>
                <input
                  id={evUrlId}
                  type="text"
                  value={settings.everything.serverUrl}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      everything: { ...prev.everything, serverUrl: e.target.value },
                    }))
                  }
                  placeholder="http://127.0.0.1:8080"
                />
              </div>

              <div className="field" style={{ flex: 1, minWidth: 220 }}>
                <label htmlFor={evExtsId}>対象とする音楽ファイル拡張子（カンマ区切り）</label>
                <input
                  id={evExtsId}
                  type="text"
                  value={extText}
                  onChange={(e) => setExtText(e.target.value)}
                  placeholder="m4a, mp3, aac, flac, wav, ogg, opus"
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor={evFoldersId}>
                優先フォルダ（1行1パス・上から優先。移動先の整理フォルダを1行目に置くとダウンロードフォルダより優先されます。空欄なら全ドライブ対象）
              </label>
              <textarea
                id={evFoldersId}
                value={foldersText}
                onChange={(e) => setFoldersText(e.target.value)}
                placeholder={'例:\nI:\\radio\nC:\\Users\\<ユーザー名>\\Downloads'}
              />
            </div>

            <div className="help-section">
              <strong>Everything 側の推奨設定（安全のためローカル専用に限定）</strong>
              <ul>
                <li>Everything 1.5 の場合は公式プラグインページ（voidtools）から <strong>HTTP Server プラグイン</strong> を導入してから「ツール」→「オプション」→「プラグイン」→「HTTP サーバ」を開く（Everything 1.4 は標準内蔵の「HTTP サーバー」）</li>
                <li>「HTTP サーバを有効にする」にチェック</li>
                <li>「バインド(i)」に <code>127.0.0.1</code>、ポートに <code>8080</code> を設定し、「HTTP のダウンロードファイルを許可する」のチェックは外す（ローカル検索専用で安全）</li>
              </ul>
            </div>

            <div className="form-row" style={{ justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn"
                  disabled={evBusy}
                  onClick={handleTestEverything}
                >
                  接続テスト
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={evBusy}
                  onClick={handleBulkMatchEverything}
                >
                  保存した放送回の音楽ファイルパスを一括照合
                </button>
              </div>
              <button type="submit" className="btn btn-primary" disabled={evBusy}>
                オプション設定を保存
              </button>
            </div>

            {evStatusMsg && <div className="status-banner">{evStatusMsg}</div>}
          </section>
        </form>

        <section className="card">
          <h2 style={{ margin: 0, fontSize: 15 }}>3. データベース管理・出力（11項目対応）</h2>
          <div className="status-banner">
            放送局: <strong>{stats.stations}</strong> 局 / お気に入り番組:{' '}
            <strong>{stats.favoriteSeries}</strong> 件 / 保存した放送回:{' '}
            <strong>{stats.entries}</strong> 件（音楽連携: <strong>{stats.linkedAudioCount}</strong>{' '}
            件） / 番組表DB: <strong>{stats.programs}</strong> 件 / 監視キーワード:{' '}
            <strong>{stats.keywords}</strong> 件
          </div>

          <div className="copy-box">
            <span className="meta-line">現在の番組情報文字列テンプレート（サイドパネル「書式設定」と同期）</span>
            <code className="copy-preview">{settings.copyTemplate}</code>
          </div>

          <div className="form-row" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="btn" onClick={() => void handleRegenerateStrings()}>
              既存DBの「番組情報文字列」を現在の書式で再生成
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void handleExportCsv()}>
              番組表DBを CSV 出力 (11項目・Excel対応)
            </button>
            <button type="button" className="btn" onClick={() => void handleExportJson()}>
              JSON バックアップを書き出す
            </button>
          </div>

          <div className="field">
            <label htmlFor={importFileId}>JSON バックアップを復元（既存データにマージ）</label>
            <input
              id={importFileId}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleImportJson(e)}
            />
          </div>

          {dbStatusMsg && <div className="status-banner">{dbStatusMsg}</div>}
        </section>
      </div>
    </div>
  );
}
