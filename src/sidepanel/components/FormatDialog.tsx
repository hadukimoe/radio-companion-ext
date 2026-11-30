import { useEffect, useId, useState } from 'react';
import {
  COPY_TEMPLATE_PRESETS,
  formatProgramCopyText,
  TEMPLATE_TOKENS,
} from '../../shared/programFormatter';
import type { AppSettings } from '../../shared/settings';
import type { ProgramRecord } from '../../shared/types';
import { useNativeDialog } from './useNativeDialog';

interface FormatDialogProps {
  open: boolean;
  settings: AppSettings;
  onClose: () => void;
  onSaveFormat: (
    copyTemplate: string,
    sanitizeForFilename: boolean,
    regenerateExisting: boolean,
  ) => Promise<void>;
}

const SAMPLE_PROGRAM: ProgramRecord = {
  id: 'radiko:BAYFM78:20261128010000',
  provider: 'radiko',
  stationId: 'BAYFM78',
  stationName: 'BAYFM78',
  areaId: 'JP12',
  areaName: '千葉県',
  ft: '20261128010000',
  to: '20261128013000',
  durationSec: 1800,
  title: '南條愛乃とおしゃべりな夜',
  performer: '南條 愛乃',
  description: '',
  info: '',
  imageUrl: '',
  programUrl: 'https://radiko.jp/',
  tags: [],
  startAt: '2026-11-28T01:00:00+09:00',
  endAt: '2026-11-28T01:30:00+09:00',
  expiresAt: '2026-12-28T01:00:00+09:00',
  fetchedAt: '2026-11-28T01:00:00+09:00',
};

export function FormatDialog({
  open,
  settings,
  onClose,
  onSaveFormat,
}: FormatDialogProps) {
  const dialogRef = useNativeDialog(open, onClose);
  const titleId = useId();
  const templateId = useId();
  const sanitizeId = useId();
  const regenerateId = useId();

  const [copyTemplate, setCopyTemplate] = useState(settings.copyTemplate);
  const [sanitizeForFilename, setSanitizeForFilename] = useState(settings.sanitizeForFilename);
  const [regenerateExisting, setRegenerateExisting] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setCopyTemplate(settings.copyTemplate);
      setSanitizeForFilename(settings.sanitizeForFilename);
      setRegenerateExisting(true);
    }
  }, [open, settings.copyTemplate, settings.sanitizeForFilename]);

  const previewText = formatProgramCopyText(SAMPLE_PROGRAM, {
    template: copyTemplate,
    sanitizeForFilename,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveFormat(
        copyTemplate.trim() || settings.copyTemplate,
        sanitizeForFilename,
        regenerateExisting,
      );
      dialogRef.current?.close('saved');
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="dialog-header">
        <h1 id={titleId}>番組情報文字列の書式設定</h1>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => dialogRef.current?.close('close')}
        >
          閉じる
        </button>
      </div>

      <form onSubmit={handleSubmit} className="dialog-body">
        <div className="field">
          <label htmlFor={templateId}>出力テンプレート</label>
          <input
            id={templateId}
            type="text"
            autoFocus
            value={copyTemplate}
            onChange={(e) => setCopyTemplate(e.target.value)}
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

        <div className="field">
          <span className="meta-line">プリセット</span>
          <div className="token-chips">
            {COPY_TEMPLATE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="btn btn-sm"
                onClick={() => setCopyTemplate(preset.template)}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span className="meta-line">変数クリックで末尾に追加</span>
          <div className="token-chips">
            {TEMPLATE_TOKENS.map((t) => (
              <button
                key={t.token}
                type="button"
                className="chip-btn"
                title={t.desc}
                onClick={() => setCopyTemplate((prev) => `${prev}${t.token}`)}
              >
                {t.token}
              </button>
            ))}
          </div>
        </div>

        <label
          htmlFor={sanitizeId}
          style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}
        >
          <input
            id={sanitizeId}
            type="checkbox"
            checked={sanitizeForFilename}
            onChange={(e) => setSanitizeForFilename(e.target.checked)}
          />
          Windows ファイル名禁止文字（\ / : * ? &quot; &lt; &gt; |）を全角に置換
        </label>

        <label
          htmlFor={regenerateId}
          style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}
        >
          <input
            id={regenerateId}
            type="checkbox"
            checked={regenerateExisting}
            onChange={(e) => setRegenerateExisting(e.target.checked)}
          />
          番組DBに保存済みの「番組情報文字列」もこの書式で更新する
        </label>

        <div className="copy-box">
          <span className="meta-line">プレビュー（例: 2026/11/28 01:00〜）</span>
          <code className="copy-preview">{previewText}</code>
        </div>

        <div className="dialog-footer" style={{ padding: '8px 0 0' }}>
          <button
            type="button"
            className="btn"
            onClick={() => dialogRef.current?.close('cancel')}
          >
            キャンセル
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            書式を保存
          </button>
        </div>
      </form>
    </dialog>
  );
}
