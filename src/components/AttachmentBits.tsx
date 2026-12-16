import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  Eye,
  LayoutGrid,
  X,
  ZoomIn,
} from 'lucide-react';
import type { AttachmentFormat, PreviewableAttachment } from '../utils/chatAttachments';
import {
  buildMentionedPreview,
  extractMentionedAttachments,
  getAttachmentFormat,
  getAttachmentFormatMeta,
} from '../utils/chatAttachments';
import { FileTypeIcon } from './FileTypeIcon';
import { OverlayScrollArea } from './OverlayScrollArea';
import { usePopoverPresence } from '../hooks/usePopoverPresence';

const TAG_TONE: Record<AttachmentFormat, string> = {
  pdf: 'bg-t-danger-soft text-t-danger border-t-danger-border',
  word: 'bg-t-accent-soft text-t-accent border-t-accent-border',
  excel: 'bg-t-ok-soft text-t-ok border-t-ok-border',
  csv: 'bg-t-ok-soft text-t-ok border-t-ok-border',
  image: 'bg-t-accent-soft text-t-accent border-t-accent-border',
  text: 'bg-t-elevated text-t-text-3 border-t-border',
  markdown: 'bg-t-elevated text-t-text-3 border-t-border',
  json: 'bg-t-warn-soft text-t-warn border-t-warn-border',
  archive: 'bg-t-warn-soft text-t-warn border-t-warn-border',
  other: 'bg-t-elevated text-t-muted border-t-border',
};

export function AttachmentFormatTag({
  name,
  mimeType,
  className = '',
}: {
  name: string;
  mimeType?: string;
  className?: string;
}) {
  const meta = getAttachmentFormatMeta(name, mimeType);
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded px-1 py-[1px] text-[11px] font-medium leading-[14px] tracking-wide ${TAG_TONE[meta.format]} ${className}`}
    >
      {meta.label}
    </span>
  );
}

/** tone="inverse" 用于蓝色用户气泡：保留彩色图标并在深色底上补充轻微投影确保轮廓清晰。 */
export function AttachmentTypeIcon({
  name,
  mimeType,
  className = 'w-4 h-4',
  tone = 'default',
}: {
  name: string;
  mimeType?: string;
  className?: string;
  tone?: 'default' | 'inverse';
}) {
  return (
    <FileTypeIcon
      name={name}
      mimeType={mimeType}
      className={`${className} ${tone === 'inverse' ? 'drop-shadow-[0_1px_1px_rgba(0,0,0,0.22)]' : ''}`}
    />
  );
}

/** 把正文中的文件名渲染成可点击的附件 chip；未提到的文字原样保留。 */
export function MentionedText({
  text,
  onPreview,
  className = '',
  parseMentions = true,
  seed = 'chat',
  renderPlainText,
}: {
  text: string;
  onPreview: (att: PreviewableAttachment) => void;
  className?: string;
  parseMentions?: boolean;
  seed?: string;
  renderPlainText?: (plain: string, keyPrefix: string) => ReactNode;
}) {
  if (!parseMentions || !text) {
    return (
      <span className={className}>
        {renderPlainText ? renderPlainText(text, 'plain-all') : text}
      </span>
    );
  }
  const mentions = extractMentionedAttachments(text);
  if (mentions.length === 0) {
    return (
      <span className={className}>
        {renderPlainText ? renderPlainText(text, 'plain-none') : text}
      </span>
    );
  }

  const nodes: Array<string | ReactNode> = [];
  let cursor = 0;
  mentions.forEach((mention, idx) => {
    if (mention.start > cursor) {
      const slice = text.slice(cursor, mention.start);
      nodes.push(renderPlainText ? renderPlainText(slice, `pre-${idx}`) : slice);
    }
    nodes.push(
      <button
        key={`mention-${idx}-${mention.start}`}
        type="button"
        onClick={() => onPreview(buildMentionedPreview(mention, seed))}
        title={`预览 ${mention.name}`}
        className="group/mention mx-0.5 inline-flex max-w-full items-center gap-1 rounded border border-t-accent-border bg-t-accent-soft px-1 py-[1px] align-baseline text-t-accent transition-colors hover:border-t-accent hover:bg-t-accent-soft cursor-pointer"
      >
        <AttachmentTypeIcon name={mention.name} className="w-3.5 h-3.5" />
        <span className="truncate font-medium underline-offset-2 group-hover/mention:underline">
          {mention.name}
        </span>
        <AttachmentFormatTag name={mention.name} />
        <Eye className="w-3 h-3 shrink-0 opacity-0 transition-opacity group-hover/mention:opacity-100" />
      </button>
    );
    cursor = mention.end;
  });
  if (cursor < text.length) {
    const tail = text.slice(cursor);
    nodes.push(renderPlainText ? renderPlainText(tail, 'tail') : tail);
  }
  return <span className={className}>{nodes}</span>;
}

function formatCounts(files: PreviewableAttachment[]) {
  const order: AttachmentFormat[] = ['pdf', 'word', 'excel', 'csv', 'image', 'text', 'markdown', 'json', 'archive', 'other'];
  const counts = new Map<AttachmentFormat, number>();
  for (const file of files) {
    const format = getAttachmentFormat(file.name, file.mimeType);
    counts.set(format, (counts.get(format) || 0) + 1);
  }
  return order
    .filter((format) => (counts.get(format) || 0) > 0)
    .map((format) => ({
      format,
      label: getAttachmentFormatMeta(files.find((f) => getAttachmentFormat(f.name, f.mimeType) === format)?.name || '', '')
        .label,
      count: counts.get(format) || 0,
    }));
}

/** 对话顶部的文件汇总栏：紧凑无滚动条预览 + 点击展开网格面板浏览与筛选全部图片与文件。 */
export function ConversationFileSummary({
  files,
  onPreview,
}: {
  files: PreviewableAttachment[];
  onPreview: (att: PreviewableAttachment) => void;
}) {
  const [vaultOpen, setVaultOpen] = useState(false);
  const vaultPopover = usePopoverPresence(vaultOpen);
  const [filterFormat, setFilterFormat] = useState<'all' | AttachmentFormat>('all');
  const rootRef = useRef<HTMLDivElement>(null);
  const counts = formatCounts(files);

  useEffect(() => {
    if (files.length === 0) {
      setVaultOpen(false);
    }
  }, [files.length]);

  useEffect(() => {
    if (!vaultOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setVaultOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setVaultOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [vaultOpen]);

  const inlinePreviewFiles = files.slice(0, 3);
  const hiddenCount = Math.max(0, files.length - 2);
  const filteredFiles =
    filterFormat === 'all'
      ? files
      : files.filter((f) => getAttachmentFormat(f.name, f.mimeType) === filterFormat);
  const imageItems = filteredFiles.filter(
    (f) => getAttachmentFormat(f.name, f.mimeType) === 'image'
  );
  const docItems = filteredFiles.filter(
    (f) => getAttachmentFormat(f.name, f.mimeType) !== 'image'
  );

  if (files.length === 0) {
    return (
      <div
        ref={rootRef}
        aria-label="对话文件汇总"
        className="relative z-20 shrink-0 border-b border-t-border/50 bg-t-subtle/50 px-4 py-0.5 flex items-center justify-between text-[11px] text-t-muted/80"
      >
        <div className="flex items-center gap-1.5 truncate">
          <FileTypeIcon kind="folder" className="h-3.5 w-3.5 opacity-65 shrink-0" />
          <span className="font-medium">文件</span>
          <span className="font-mono tabular-nums">0</span>
          <span className="truncate opacity-75">· 对话暂无文件，上传附件或正文提及文件名自动归集</span>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      aria-label="对话文件汇总"
      className="relative z-20 shrink-0 border-b border-t-border bg-t-subtle px-4 py-1"
    >
      <div className="mx-auto flex w-full max-w-[1080px] items-center gap-2.5">
        <div className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-semibold text-t-text">
          <FileTypeIcon kind="folder" className="h-4 w-4" />
          <span>文件</span>
          <span className="font-mono tabular-nums text-t-accent">{files.length}</span>
        </div>

        {counts.length > 0 && (
          <div className="hidden shrink-0 items-center gap-1 sm:flex">
            {counts.map(({ format, label, count }) => {
              const isActiveFilter = vaultOpen && filterFormat === format;
              return (
                <button
                  key={format}
                  type="button"
                  onClick={() => {
                    if (vaultOpen && filterFormat === format) {
                      setVaultOpen(false);
                    } else {
                      setFilterFormat(format);
                      setVaultOpen(true);
                    }
                  }}
                  title={`筛选查看${label} (${count})`}
                  className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-[1px] text-[11px] font-medium leading-[14px] cursor-pointer transition-all ${
                    TAG_TONE[format]
                  } ${isActiveFilter ? 'ring-1 ring-t-accent' : 'hover:brightness-95'}`}
                >
                  {label}
                  <span className="font-mono tabular-nums opacity-75">{count}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          {files.length === 0 ? (
            <span className="truncate text-[11px] text-t-muted">
              对话中暂无文件，上传附件或在正文提及文件名后自动归集
            </span>
          ) : (
            inlinePreviewFiles.map((file, idx) => {
              const isImageWithData =
                getAttachmentFormat(file.name, file.mimeType) === 'image' && Boolean(file.dataUrl);
              return (
                <button
                  key={`${file.name}-${file.sizeLabel}-${file.origin || ''}`}
                  type="button"
                  onClick={() => onPreview(file)}
                  title={`预览 ${file.name}`}
                  className={`group/file min-w-0 max-w-[200px] items-center gap-1.5 rounded-md border border-t-border bg-t-input px-1.5 py-0.5 text-[11px] text-t-text transition-colors hover:border-t-accent hover:bg-t-accent-soft cursor-pointer ${
                    idx === 2 ? 'hidden @[720px]/chat:inline-flex' : 'inline-flex'
                  }`}
                >
                  {isImageWithData ? (
                    <img
                      src={file.dataUrl}
                      alt=""
                      className="h-4 w-4 shrink-0 rounded-[3px] object-cover border border-black/10 dark:border-white/10"
                    />
                  ) : (
                    <AttachmentTypeIcon name={file.name} mimeType={file.mimeType} className="h-4 w-4" />
                  )}
                  <span className="truncate font-medium">{file.name}</span>
                </button>
              );
            })
          )}
        </div>

        {files.length > 0 && (
          <button
            type="button"
            data-testid="file-vault-toggle"
            aria-expanded={vaultOpen}
            onClick={() => {
              if (vaultOpen) {
                setVaultOpen(false);
              } else {
                setFilterFormat('all');
                setVaultOpen(true);
              }
            }}
            className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              vaultOpen
                ? 'border-t-accent bg-t-accent-soft text-t-accent'
                : 'border-t-border-strong/80 bg-t-surface text-t-text-2 hover:border-t-accent hover:text-t-accent'
            }`}
          >
            <LayoutGrid className="h-3 w-3 shrink-0" />
            <span>{hiddenCount > 0 ? `全部 (${files.length})` : '视图'}</span>
            <ChevronDown
              className={`h-3 w-3 shrink-0 transition-transform duration-150 ${
                vaultOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
        )}
      </div>

      {/* Anchored Grid File & Image Vault Popover */}
      {vaultPopover.shouldRender && files.length > 0 && (
        <div
          role="dialog"
          aria-label="会话文件列表"
          data-popover-state={vaultPopover.stateAttr}
          className={`absolute inset-x-5 top-full mt-1.5 z-40 ${vaultPopover.animClass}`}
        >
          <div className="mx-auto w-full max-w-[1080px] rounded-2xl border border-t-border-strong/75 dark:border-white/[0.1] bg-t-surface/96 backdrop-blur-xl shadow-[0_18px_44px_-10px_rgba(15,23,42,0.18),0_4px_14px_-2px_rgba(15,23,42,0.06)] dark:shadow-[0_22px_54px_-10px_rgba(0,0,0,0.68),0_0_0_1px_rgba(255,255,255,0.06)] overflow-hidden">
            <div className="px-3.5 py-2 border-b border-t-border bg-t-subtle/85 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFilterFormat('all')}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                    filterFormat === 'all'
                      ? 'bg-t-cta text-white'
                      : 'text-t-text-2 hover:bg-t-elevated'
                  }`}
                >
                  全部 {files.length}
                </button>
                {counts.map(({ format, label, count }) => (
                  <button
                    key={format}
                    type="button"
                    onClick={() => setFilterFormat(format)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                      filterFormat === format
                        ? 'bg-t-cta text-white'
                        : 'text-t-text-2 hover:bg-t-elevated'
                    }`}
                  >
                    {label} {count}
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-label="关闭文件列表"
                onClick={() => setVaultOpen(false)}
                className="p-1 rounded-md text-t-muted hover:text-t-text hover:bg-t-elevated transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <OverlayScrollArea autoHeight viewportClassName="max-h-[320px] p-3 space-y-3">
              {imageItems.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
                  {imageItems.map((file) => (
                    <button
                      key={`grid-${file.name}-${file.sizeLabel}-${file.origin || ''}`}
                      type="button"
                      onClick={() => {
                        setVaultOpen(false);
                        onPreview(file);
                      }}
                      className="group relative rounded-lg border border-t-border bg-t-subtle overflow-hidden text-left hover:border-t-accent transition-all cursor-pointer"
                    >
                      <div className="relative aspect-[4/3] w-full bg-t-elevated overflow-hidden">
                        {file.dataUrl ? (
                          <img
                            src={file.dataUrl}
                            alt={file.name}
                            className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-t-elevated/70 text-t-muted">
                            <FileTypeIcon kind="image" className="w-7 h-7 opacity-85" />
                            <span className="text-[10px] font-mono tabular-nums">{file.sizeLabel}</span>
                          </div>
                        )}
                        <span className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-center justify-center">
                          <ZoomIn className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                        </span>
                      </div>
                      <div className="px-2 py-1.5 flex items-center justify-between gap-1.5 bg-t-surface">
                        <span className="truncate text-[11px] font-medium text-t-text">
                          {file.name}
                        </span>
                        <span className="text-[10px] font-mono text-t-muted shrink-0">
                          {file.sizeLabel}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {docItems.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {docItems.map((file) => (
                    <button
                      key={`doc-${file.name}-${file.sizeLabel}-${file.origin || ''}`}
                      type="button"
                      onClick={() => {
                        setVaultOpen(false);
                        onPreview(file);
                      }}
                      className="group flex items-center justify-between gap-2.5 rounded-lg border border-t-border bg-t-subtle/60 hover:bg-t-accent-soft/50 hover:border-t-accent px-2.5 py-2 text-left transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <AttachmentTypeIcon name={file.name} mimeType={file.mimeType} className="w-6 h-6" />
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-medium text-t-text">
                            {file.name}
                          </span>
                          <span className="flex items-center gap-1.5 text-[10.5px] text-t-muted font-mono tabular-nums">
                            <span>{file.sizeLabel}</span>
                            {file.origin === 'mention' && <span>· 正文提及</span>}
                          </span>
                        </span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        <Eye className="w-3.5 h-3.5 text-t-accent opacity-0 group-hover:opacity-100 transition-opacity" />
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </OverlayScrollArea>
          </div>
        </div>
      )}
    </div>
  );
}