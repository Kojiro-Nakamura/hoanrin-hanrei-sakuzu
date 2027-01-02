import React, { useState, useEffect, useRef } from 'react';
import { Download, X, Loader2 } from 'lucide-react';
import {
  WORKSPACE_ARCHIVE_EXT,
  sanitizeCustomWorkspaceBaseName,
} from '../utils/workspaceArchive';

export function SaveWorkspaceModal({
  defaultBaseName,
  initialBaseName,
  bgImageCount = 0,
  isSaving = false,
  onSave,
  onClose,
}) {
  const [baseName, setBaseName] = useState(initialBaseName || defaultBaseName);
  const [format, setFormat] = useState('hoanrin');
  const inputRef = useRef(null);

  useEffect(() => {
    const el = inputRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, []);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !e.isComposing && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSaving, onClose]);

  const ext = format === 'json' ? '.json' : WORKSPACE_ARCHIVE_EXT;
  const sanitized = sanitizeCustomWorkspaceBaseName(baseName);
  const previewFilename = `${sanitized || defaultBaseName}${ext}`;

  const handleResetName = () => {
    setBaseName(defaultBaseName);
    const el = inputRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isSaving || !baseName.trim()) return;
    onSave(baseName, format);
  };

  const handleBackdropClick = (e) => {
    if (e.target === e.currentTarget && !isSaving) {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[100] flex items-center justify-center p-4"
      onClick={handleBackdropClick}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-workspace-modal-title"
        className="bg-white rounded-xl shadow-2xl border border-neutral-200 w-full max-w-md overflow-hidden"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200">
          <h3
            id="save-workspace-modal-title"
            className="text-lg font-bold text-neutral-800 flex items-center gap-2"
          >
            <Download className="w-5 h-5 text-indigo-600" />
            作業状況を保存
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="閉じる"
            className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-800 hover:bg-neutral-100 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="workspace-save-filename"
                className="text-sm font-bold text-neutral-700"
              >
                ファイル名
              </label>
              {baseName !== defaultBaseName && (
                <button
                  type="button"
                  onClick={handleResetName}
                  disabled={isSaving}
                  className="text-xs font-medium text-indigo-600 hover:text-indigo-800 hover:underline disabled:opacity-40"
                >
                  既定名に戻す
                </button>
              )}
            </div>
            <div className="flex items-stretch rounded-lg border border-neutral-300 bg-white overflow-hidden transition-shadow focus-within:ring-2 focus-within:ring-indigo-500 focus-within:border-indigo-500">
              <input
                id="workspace-save-filename"
                ref={inputRef}
                type="text"
                value={baseName}
                onChange={(e) => setBaseName(e.target.value)}
                placeholder={defaultBaseName}
                maxLength={120}
                disabled={isSaving}
                className="flex-1 min-w-0 px-3 py-2 text-sm text-neutral-800 bg-transparent border-0 focus:outline-none disabled:bg-neutral-100 disabled:text-neutral-500"
              />
              <span className="inline-flex items-center px-3 py-2 text-sm font-mono font-bold text-neutral-600 bg-neutral-100 border-l border-neutral-300 select-none">
                {ext}
              </span>
            </div>
            <p className="text-xs text-neutral-500 break-all">
              保存ファイル名: <span className="font-medium text-neutral-700">{previewFilename}</span>
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-bold text-neutral-700">保存形式</span>
            <label
              className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                format === 'hoanrin'
                  ? 'border-indigo-500 bg-indigo-50/70'
                  : 'border-neutral-200 bg-white hover:bg-neutral-50'
              } ${isSaving ? 'opacity-60 cursor-not-allowed' : ''}`}
            >
              <input
                type="radio"
                name="workspace-save-format"
                value="hoanrin"
                checked={format === 'hoanrin'}
                onChange={() => setFormat('hoanrin')}
                disabled={isSaving}
                className="mt-0.5 accent-indigo-600"
              />
              <div className="flex flex-col gap-0.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-bold text-neutral-800">.hoanrin（ZIP圧縮）</span>
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700">
                    既定
                  </span>
                </div>
                <span className="text-xs text-neutral-500">
                  容量を大幅に削減して保存します
                  {bgImageCount > 0 ? `（背景画像 ${bgImageCount}枚も圧縮）` : ''}
                </span>
              </div>
            </label>

            <label
              className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                format === 'json'
                  ? 'border-indigo-500 bg-indigo-50/70'
                  : 'border-neutral-200 bg-white hover:bg-neutral-50'
              } ${isSaving ? 'opacity-60 cursor-not-allowed' : ''}`}
            >
              <input
                type="radio"
                name="workspace-save-format"
                value="json"
                checked={format === 'json'}
                onChange={() => setFormat('json')}
                disabled={isSaving}
                className="mt-0.5 accent-indigo-600"
              />
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="text-sm font-bold text-neutral-800">.json（非圧縮）</span>
                <span className="text-xs text-neutral-500">旧形式互換・テキスト確認用</span>
              </div>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2 rounded-lg text-sm font-bold text-neutral-600 bg-neutral-100 hover:bg-neutral-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={isSaving || !baseName.trim()}
              className="px-4 py-2 rounded-lg text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 transition-colors flex items-center gap-1.5 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  保存中...
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  保存する
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
