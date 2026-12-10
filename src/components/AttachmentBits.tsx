import type { ReactNode } from 'react';
import {
  Eye,
  FileArchive,
  FileImage,
  FileJson,
  FileSpreadsheet,
  FileText,
  Paperclip,
  type LucideIcon,
} from 'lucide-react';
import type { AttachmentFormat, PreviewableAttachment } from '../utils/chatAttachments';
import {
  buildMentionedPreview,
  extractMentionedAttachments,
  getAttachmentFormat,
  getAttachmentFormatMeta,
} from '../utils/chatAttachments';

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
      className={`inline-flex shrink-0 items-center rounded border px-1 py-[1px] text-[11px] font-medium leading-[14px] tracking-wide ${TAG_TONE[meta.format]} ${className}`}
    >
      {meta.label}
    </span>
  );
}

const ICON_GLYPH: Record<AttachmentFormat, LucideIcon> = {
  pdf: FileText,
  word: FileText,
  excel: FileSpreadsheet,
  csv: FileSpreadsheet,
  image: FileImage,
  text: FileText,
  markdown: FileText,
  json: FileJson,
  archive: FileArchive,
  other: FileText,
};

const ICON_TONE: Record<AttachmentFormat, string> = {
  pdf: 'text-t-danger',
  word: 'text-t-accent',
  excel: 'text-t-ok',
  csv: 'text-t-ok',
  image: 'text-t-accent',
  text: 'text-t-muted',
  markdown: 'text-t-muted',
  json: 'text-t-warn',
  archive: 'text-t-warn',
  other: 'text-t-muted',
};

/** tone="inverse" 用于蓝色用户气泡：格式色在饱和蓝底上对比度不足，统一走白色。 */
export function AttachmentTypeIcon({
  name,
  mimeType,
  className = 'w-3.5 h-3.5',
  tone = 'default',
}: {
  name: string;
  mimeType?: string;
  className?: string;
  tone?: 'default' | 'inverse';
}) {
  const format = getAttachmentFormat(name, mimeType);
  const Icon = ICON_GLYPH[format];
  return (
    <Icon
      className={`${className} ${tone === 'inverse' ? 'text-white' : ICON_TONE[format]} shrink-0`}
      strokeWidth={tone === 'inverse' ? 2.25 : undefined}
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
}: {
  text: string;
  onPreview: (att: PreviewableAttachment) => void;
  className?: string;
  parseMentions?: boolean;
  seed?: string;
}) {
  if (!parseMentions || !text) return <span className={className}>{text}</span>;
  const mentions = extractMentionedAttachments(text);
  if (mentions.length === 0) return <span className={className}>{text}</span>;

  const nodes: Array<string | ReactNode> = [];
  let cursor = 0;
  mentions.forEach((mention, idx) => {
    if (mention.start > cursor) nodes.push(text.slice(cursor, mention.start));
    nodes.push(
      <button
        key={`mention-${idx}-${mention.start}`}
        type="button"
        onClick={() => onPreview(buildMentionedPreview(mention, seed))}
        title={`预览 ${mention.name}`}
        className="group/mention mx-0.5 inline-flex max-w-full items-center gap-1 rounded border border-t-accent-border bg-t-accent-soft px-1 py-[1px] align-baseline text-t-accent transition-colors hover:border-t-accent hover:bg-t-accent-soft cursor-pointer"
      >
        <AttachmentTypeIcon name={mention.name} className="w-3 h-3" />
        <span className="truncate font-medium underline-offset-2 group-hover/mention:underline">
          {mention.name}
        </span>
        <AttachmentFormatTag name={mention.name} />
        <Eye className="w-3 h-3 shrink-0 opacity-0 transition-opacity group-hover/mention:opacity-100" />
      </button>
    );
    cursor = mention.end;
  });
  if (cursor < text.length) nodes.push(text.slice(cursor));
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

/** 对话顶部的文件汇总栏：总览格式分布，横向列出会话内全部附件与提及文档。 */
export function ConversationFileSummary({
  files,
  onPreview,
}: {
  files: PreviewableAttachment[];
  onPreview: (att: PreviewableAttachment) => void;
}) {
  const counts = formatCounts(files);
  return (
    <div
      aria-label="对话文件汇总"
      className="flex shrink-0 items-center gap-3 overflow-hidden border-b border-t-border bg-t-subtle px-6 py-1.5"
    >
      <div className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-semibold text-t-text">
        <Paperclip className="h-3.5 w-3.5 text-t-accent" />
        <span>文件</span>
        <span className="font-mono tabular-nums text-t-accent">{files.length}</span>
      </div>
      {counts.length > 0 && (
        <div className="hidden shrink-0 items-center gap-1 sm:flex">
          {counts.map(({ format, label, count }) => (
            <span
              key={format}
              className={`inline-flex items-center gap-0.5 rounded border px-1 py-[1px] text-[11px] font-medium leading-[14px] ${TAG_TONE[format]}`}
            >
              {label}
              <span className="font-mono tabular-nums opacity-75">{count}</span>
            </span>
          ))}
        </div>
      )}
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
        {files.length === 0 ? (
          <span className="truncate text-[11px] text-t-muted">
            对话中暂无文件，上传附件或在正文提及文件名后自动归集
          </span>
        ) : (
          files.map((file) => (
            <button
              key={`${file.name}-${file.sizeLabel}-${file.origin || ''}`}
              type="button"
              onClick={() => onPreview(file)}
              title={`预览 ${file.name}`}
              className="group/file inline-flex max-w-[240px] shrink-0 items-center gap-1.5 rounded-md border border-t-border bg-t-input px-1.5 py-1 text-[11px] text-t-text transition-colors hover:border-t-accent hover:bg-t-accent-soft cursor-pointer"
            >
              <AttachmentTypeIcon name={file.name} mimeType={file.mimeType} className="h-3 w-3" />
              <span className="truncate font-medium">{file.name}</span>
              <AttachmentFormatTag name={file.name} mimeType={file.mimeType} />
              {file.origin === 'mention' && (
                <span className="shrink-0 text-[11px] text-t-muted">提及</span>
              )}
              <Eye className="h-3 w-3 shrink-0 text-t-accent opacity-0 transition-opacity group-hover/file:opacity-100" />
            </button>
          ))
        )}
      </div>
    </div>
  );
}