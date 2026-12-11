import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import {
  ArrowUp,
  ImagePlus,
  Loader2,
  Maximize2,
  Minimize2,
  Paperclip,
  Plus,
  X,
} from 'lucide-react';
import type { ChatAttachment } from '../types/workflow';
import type { PreviewableAttachment } from '../utils/chatAttachments';
import { AttachmentFormatTag, AttachmentTypeIcon } from './AttachmentBits';

interface ChatComposerProps {
  input: string;
  onInputChange: (value: string) => void;
  ariaLabel: string;
  placeholder: string;
  disabled?: boolean;
  processingUpload?: boolean;
  quickPrompts: string[];
  pendingAttachments: ChatAttachment[];
  uploadNotice: string | null;
  expanded: boolean;
  onToggleExpanded: () => void;
  onDismissNotice: () => void;
  onRemoveAttachment: (id: string) => void;
  onPreviewAttachment: (attachment: PreviewableAttachment) => void;
  onPickImages: () => void;
  onPickFiles: () => void;
  onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => void;
  onSubmit: () => void | Promise<void>;
  onQuickPrompt: (prompt: string) => void | Promise<void>;
}

export function ChatComposer({
  input,
  onInputChange,
  ariaLabel,
  placeholder,
  disabled = false,
  processingUpload = false,
  quickPrompts,
  pendingAttachments,
  uploadNotice,
  expanded,
  onToggleExpanded,
  onDismissNotice,
  onRemoveAttachment,
  onPreviewAttachment,
  onPickImages,
  onPickFiles,
  onPaste,
  onSubmit,
  onQuickPrompt,
}: ChatComposerProps) {
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const attachMenuRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!attachMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (attachMenuRef.current && !attachMenuRef.current.contains(e.target as Node)) {
        setAttachMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAttachMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [attachMenuOpen]);

  useEffect(() => {
    if (expanded) {
      textareaRef.current?.focus();
    }
  }, [expanded]);

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void onSubmit();
  };

  const canSend =
    !disabled && !processingUpload && (input.trim().length > 0 || pendingAttachments.length > 0);

  return (
    <div
      className={
        expanded
          ? 'flex-1 min-h-0 flex flex-col px-5 pt-3 pb-4 bg-t-subtle'
          : 'px-5 pt-1.5 pb-3.5 bg-t-subtle shrink-0'
      }
    >
      <div
        className={
          expanded
            ? 'mx-auto w-full max-w-[1080px] flex-1 min-h-0 flex flex-col gap-2.5'
            : 'mx-auto w-full max-w-[1080px] space-y-2'
        }
      >
        {!expanded && quickPrompts.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {quickPrompts.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={disabled || processingUpload}
                onClick={() => void onQuickPrompt(prompt)}
                className="px-2.5 py-1 text-xs font-normal text-t-text-2 bg-t-surface hover:bg-t-accent-soft hover:text-t-accent border border-black/[0.06] dark:border-white/[0.08] shadow-2xs rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>
        )}

        <form
          onSubmit={handleFormSubmit}
          className={`relative bg-t-surface border border-black/[0.08] dark:border-white/[0.12] focus-within:border-t-accent rounded-[20px] shadow-[0_2px_10px_rgba(15,23,42,0.04)] dark:shadow-none transition-colors flex flex-col ${
            expanded ? 'flex-1 min-h-0' : ''
          }`}
        >
        {/* Top-right expand / collapse button */}
        <button
          type="button"
          data-testid="composer-expand-toggle"
          onClick={onToggleExpanded}
          aria-label={expanded ? '收起输入框' : '放大输入框'}
          aria-pressed={expanded}
          title={expanded ? '收起输入框 (Esc)' : '放大输入框'}
          className="absolute top-2.5 right-2.5 z-10 w-7 h-7 rounded-lg flex items-center justify-center text-t-muted hover:text-t-text hover:bg-t-elevated transition-colors cursor-pointer"
        >
          {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </button>



        {uploadNotice && (
          <div
            role="alert"
            aria-live="assertive"
            className="mx-3.5 mt-3 mr-11 px-2.5 py-1.5 rounded-xl bg-t-warn-soft text-xs text-t-warn flex items-center justify-between gap-2 shrink-0"
          >
            <span>{uploadNotice}</span>
            <button
              type="button"
              onClick={onDismissNotice}
              className="text-t-warn hover:text-t-text cursor-pointer"
              aria-label="关闭上传提示"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Pending attachments rendered directly inside the composer box */}
        {pendingAttachments.length > 0 && (
          <div
            data-testid="composer-attachments"
            className="px-3.5 pt-3 pr-11 pb-1 flex flex-wrap items-center gap-2.5 shrink-0"
          >
            {pendingAttachments.map((att) =>
              att.kind === 'image' && att.dataUrl ? (
                <div key={att.id} className="relative group w-16 h-16 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPreviewAttachment(att)}
                    title={`预览图片 ${att.name}`}
                    className="w-full h-full rounded-xl overflow-hidden border border-black/[0.08] dark:border-white/[0.12] bg-t-subtle block cursor-pointer"
                  >
                    <img
                      src={att.dataUrl}
                      alt={att.name}
                      className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveAttachment(att.id)}
                    aria-label={`移除 ${att.name}`}
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-zinc-800/85 hover:bg-zinc-900 text-white flex items-center justify-center shadow-xs transition-colors cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <div key={att.id} className="relative group h-16 min-w-[168px] max-w-[236px] shrink-0">
                  <button
                    type="button"
                    onClick={() => onPreviewAttachment(att)}
                    title={`预览摘要 ${att.name}`}
                    className="w-full h-full px-3 pr-6 rounded-xl border border-black/[0.07] dark:border-white/[0.1] bg-t-subtle/90 hover:bg-t-elevated/80 transition-colors flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <div className="w-8 h-8 rounded-lg bg-t-surface border border-black/[0.05] dark:border-white/[0.08] flex items-center justify-center shrink-0">
                      <AttachmentTypeIcon
                        name={att.name}
                        mimeType={att.mimeType}
                        className="w-4 h-4"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-t-text truncate">{att.name}</div>
                      <div className="mt-0.5 flex items-center gap-1 text-[11px] font-mono text-t-muted tabular-nums">
                        <span>{att.sizeLabel}</span>
                        <AttachmentFormatTag name={att.name} mimeType={att.mimeType} />
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveAttachment(att.id)}
                    aria-label={`移除 ${att.name}`}
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-zinc-600/85 hover:bg-zinc-800 dark:bg-zinc-500 dark:hover:bg-zinc-400 text-white flex items-center justify-center shadow-xs transition-colors cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )
            )}
          </div>
        )}

        <textarea
          ref={textareaRef}
          rows={expanded ? undefined : 2}
          aria-label={ariaLabel}
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          onPaste={onPaste}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && expanded && !attachMenuOpen) {
              e.preventDefault();
              onToggleExpanded();
              return;
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void onSubmit();
            }
          }}
          disabled={disabled}
          placeholder={placeholder}
          className={`w-full resize-none px-4 pr-11 text-[13px] text-t-text placeholder:text-t-muted/80 bg-transparent focus:outline-none disabled:opacity-60 leading-relaxed ${
            expanded
              ? 'flex-1 min-h-0 pt-2.5 pb-2'
              : pendingAttachments.length > 0
              ? 'pt-2 pb-1 min-h-[48px] max-h-[140px]'
              : 'pt-3 pb-1 min-h-[52px] max-h-[140px]'
          }`}
        />

        {/* Bottom toolbar — no divider line */}
        <div className="px-3 pb-2.5 pt-1 flex items-center justify-between gap-2 shrink-0">
          <div ref={attachMenuRef} className="relative flex items-center gap-2">
            <button
              type="button"
              data-testid="composer-attach-trigger"
              disabled={disabled || processingUpload}
              onClick={() => setAttachMenuOpen((prev) => !prev)}
              aria-label="添加图片或文件"
              aria-haspopup="menu"
              aria-expanded={attachMenuOpen}
              title="添加图片或文件"
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 ${
                attachMenuOpen
                  ? 'bg-t-accent-soft text-t-accent'
                  : 'text-t-text-2 hover:text-t-text hover:bg-t-elevated'
              }`}
            >
              <Plus className="w-[18px] h-[18px]" />
            </button>

            {attachMenuOpen && (
              <div
                role="menu"
                aria-label="选择上传类型"
                className="absolute bottom-full left-0 mb-2 w-40 rounded-xl bg-t-surface border border-t-border shadow-[0_10px_28px_rgba(15,23,42,0.12)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.5)] p-1 z-30 animate-panel-enter"
              >
                <button
                  type="button"
                  role="menuitem"
                  data-testid="composer-upload-image"
                  onClick={() => {
                    setAttachMenuOpen(false);
                    onPickImages();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-t-text hover:bg-t-elevated transition-colors cursor-pointer text-left"
                >
                  <ImagePlus className="w-4 h-4 text-t-accent shrink-0" />
                  <span>上传图片</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="composer-upload-file"
                  onClick={() => {
                    setAttachMenuOpen(false);
                    onPickFiles();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-t-text hover:bg-t-elevated transition-colors cursor-pointer text-left"
                >
                  <Paperclip className="w-4 h-4 text-t-accent shrink-0" />
                  <span>上传文件</span>
                </button>
              </div>
            )}

            {processingUpload && (
              <span className="text-xs text-t-accent inline-flex items-center gap-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>解析中...</span>
              </span>
            )}
          </div>

          <button
            type="submit"
            disabled={!canSend}
            aria-label="发送"
            title="发送 (Enter)"
            className="w-8 h-8 rounded-full flex items-center justify-center text-white bg-t-cta hover:bg-t-cta-hover transition-colors shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-default"
          >
            <ArrowUp className="w-4 h-4" />
            <span className="sr-only">发送</span>
          </button>
        </div>
      </form>
      </div>
    </div>
  );
}
