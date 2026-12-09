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
  pdf: 'bg-[#FFF1F0] text-[#C0392B] border-[#FFD3CA]',
  word: 'bg-[#EBF5FF] text-[#007BE5] border-[#CBE8FF]',
  excel: 'bg-[#F2FBF6] text-[#0E7A40] border-[#B7EBD0]',
  csv: 'bg-[#F2FBF6] text-[#0E7A40] border-[#B7EBD0]',
  image: 'bg-[#F5EDFF] text-[#7B2CBF] border-[#E2CCFF]',
  text: 'bg-[#F5F5F5] text-[#5C5C5C] border-[#E6E6E6]',
  markdown: 'bg-[#F5F5F5] text-[#5C5C5C] border-[#E6E6E6]',
  json: 'bg-[#FFF9EE] text-[#8A5300] border-[#FFE0A6]',
  archive: 'bg-[#FFF9EE] text-[#8A5300] border-[#FFE0A6]',
  other: 'bg-[#F5F5F5] text-[#6E6E6E] border-[#E6E6E6]',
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
      className={`inline-flex shrink-0 items-center rounded border px-1 py-[1px] text-[9px] font-semibold leading-[13px] tracking-wide ${TAG_TONE[meta.format]} ${className}`}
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
  pdf: 'text-[#C0392B]',
  word: 'text-[#007BE5]',
  excel: 'text-[#0E7A40]',
  csv: 'text-[#0E7A40]',
  image: 'text-[#7B2CBF]',
  text: 'text-[#6E6E6E]',
  markdown: 'text-[#6E6E6E]',
  json: 'text-[#8A5300]',
  archive: 'text-[#8A5300]',
  other: 'text-[#6E6E6E]',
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
        className="group/mention mx-0.5 inline-flex max-w-full items-center gap-1 rounded border border-[#CBE8FF] bg-[#F2F9FF] px-1 py-[1px] align-baseline text-[#007BE5] transition-colors hover:border-[#0D99FF] hover:bg-[#E3F2FF] cursor-pointer"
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
      className="flex shrink-0 items-center gap-3 overflow-hidden border-b border-[#E6E6E6] bg-[#FAFAFA] px-6 py-1.5"
    >
      <div className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-semibold text-[#1E1E1E]">
        <Paperclip className="h-3.5 w-3.5 text-[#0D99FF]" />
        <span>文件</span>
        <span className="font-mono tabular-nums text-[#007BE5]">{files.length}</span>
      </div>
      {counts.length > 0 && (
        <div className="hidden shrink-0 items-center gap-1 sm:flex">
          {counts.map(({ format, label, count }) => (
            <span
              key={format}
              className={`inline-flex items-center gap-0.5 rounded border px-1 py-[1px] text-[9px] font-semibold ${TAG_TONE[format]}`}
            >
              {label}
              <span className="font-mono tabular-nums opacity-75">{count}</span>
            </span>
          ))}
        </div>
      )}
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
        {files.length === 0 ? (
          <span className="truncate text-[10.5px] text-[#8C8C8C]">
            对话中暂无文件，上传附件或在正文提及文件名后自动归集
          </span>
        ) : (
          files.map((file) => (
            <button
              key={`${file.name}-${file.sizeLabel}-${file.origin || ''}`}
              type="button"
              onClick={() => onPreview(file)}
              title={`预览 ${file.name}`}
              className="group/file inline-flex max-w-[240px] shrink-0 items-center gap-1.5 rounded-md border border-[#E6E6E6] bg-white px-1.5 py-1 text-[10.5px] text-[#1E1E1E] transition-colors hover:border-[#0D99FF] hover:bg-[#F5FAFF] cursor-pointer"
            >
              <AttachmentTypeIcon name={file.name} mimeType={file.mimeType} className="h-3 w-3" />
              <span className="truncate font-medium">{file.name}</span>
              <AttachmentFormatTag name={file.name} mimeType={file.mimeType} />
              {file.origin === 'mention' && (
                <span className="shrink-0 text-[9px] text-[#8C8C8C]">提及</span>
              )}
              <Eye className="h-3 w-3 shrink-0 text-[#0D99FF] opacity-0 transition-opacity group-hover/file:opacity-100" />
            </button>
          ))
        )}
      </div>
    </div>
  );
}