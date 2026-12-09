import type { ChatAttachment } from '../types/workflow';

export const MAX_CHAT_ATTACHMENTS = 6;
export const MAX_CHAT_FILE_BYTES = 25 * 1024 * 1024;
const TEXT_FILE_EXT_RE = /\.(txt|md|csv|json|log|xml|yaml|yml)$/i;

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('读取文件失败'));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('读取文本失败'));
    reader.readAsText(file, 'utf-8');
  });
}

async function compressImageToDataUrl(
  file: File
): Promise<{ dataUrl: string; mimeType: string }> {
  const rawUrl = await readFileAsDataUrl(file);
  const originalMime = file.type || 'image/png';
  if (originalMime === 'image/gif' || file.size <= 450 * 1024) {
    return { dataUrl: rawUrl, mimeType: originalMime };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1440;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const targetW = Math.max(1, Math.round(img.width * scale));
      const targetH = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ dataUrl: rawUrl, mimeType: originalMime });
        return;
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);
      const outMime = originalMime === 'image/png' ? 'image/png' : 'image/jpeg';
      const compressed = canvas.toDataURL(outMime, 0.85);
      resolve({
        dataUrl: compressed.length < rawUrl.length ? compressed : rawUrl,
        mimeType: compressed.length < rawUrl.length ? outMime : originalMime,
      });
    };
    img.onerror = () => resolve({ dataUrl: rawUrl, mimeType: originalMime });
    img.src = rawUrl;
  });
}

async function inspectPdfHeaderSnippet(file: File): Promise<string | undefined> {
  try {
    const slice = file.slice(0, 65536);
    const buffer = await slice.arrayBuffer();
    const text = new TextDecoder('latin1').decode(buffer);
    if (!text.startsWith('%PDF-')) return undefined;

    const versionMatch = text.match(/^%PDF-(\d\.\d)/);
    const countMatches = Array.from(text.matchAll(/\/Type\s*\/Pages[\s\S]{0,160}?\/Count\s+(\d+)/g));
    const maxPages = countMatches.reduce((max, m) => Math.max(max, Number(m[1]) || 0), 0);
    const titleMatch = text.match(/\/Title\s*\(([\x20-\x7E]{2,120})\)/);

    const parts: string[] = [];
    parts.push(`格式版本：PDF ${versionMatch?.[1] || '1.x'}`);
    if (maxPages > 0) parts.push(`页数估算：约 ${maxPages} 页`);
    if (titleMatch?.[1]) parts.push(`文档标题：${titleMatch[1].trim()}`);

    return `[PDF 本地元数据]\n${parts.join('\n')}`;
  } catch {
    return undefined;
  }
}

export async function buildChatAttachment(file: File): Promise<ChatAttachment> {
  const isImage =
    file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(file.name);
  const id = `chat-att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const sizeLabel = formatFileSize(file.size);

  if (isImage) {
    const { dataUrl, mimeType } = await compressImageToDataUrl(file);
    return {
      id,
      name: file.name,
      kind: 'image',
      mimeType,
      sizeLabel,
      dataUrl,
    };
  }

  const mimeType = file.type || 'application/octet-stream';
  let textSnippet: string | undefined;
  if (
    (file.type.startsWith('text/') || TEXT_FILE_EXT_RE.test(file.name)) &&
    file.size <= 512 * 1024
  ) {
    try {
      const rawText = await readFileAsText(file);
      if (rawText.trim()) {
        textSnippet = rawText.slice(0, 3000);
      }
    } catch {
      // Ignore text extraction fallback error
    }
  } else if (/\.pdf$/i.test(file.name) || mimeType === 'application/pdf') {
    textSnippet = await inspectPdfHeaderSnippet(file);
  }

  let dataUrl: string | undefined;
  if (file.size <= 3.5 * 1024 * 1024) {
    try {
      dataUrl = await readFileAsDataUrl(file);
    } catch {
      // Ignore binary dataUrl fallback error
    }
  }

  return {
    id,
    name: file.name,
    kind: 'file',
    mimeType,
    sizeLabel,
    dataUrl,
    textSnippet,
  };
}


export type AttachmentFormat =
  | 'pdf'
  | 'word'
  | 'excel'
  | 'csv'
  | 'image'
  | 'text'
  | 'markdown'
  | 'json'
  | 'archive'
  | 'other';

const FORMAT_LABEL: Record<AttachmentFormat, string> = {
  pdf: 'PDF',
  word: 'Word',
  excel: 'Excel',
  csv: 'CSV',
  image: '图片',
  text: '文本',
  markdown: 'MD',
  json: 'JSON',
  archive: 'ZIP',
  other: '文件',
};

const FORMAT_FULL_LABEL: Record<AttachmentFormat, string> = {
  pdf: 'PDF 文档',
  word: 'Word 文档',
  excel: 'Excel 表格',
  csv: 'CSV 数据表',
  image: '图片文件',
  text: '纯文本文档',
  markdown: 'Markdown 文档',
  json: 'JSON 数据',
  archive: 'ZIP 压缩包',
  other: '业务附件',
};

export function getAttachmentFormat(name: string, mimeType?: string): AttachmentFormat {
  const ext = getFileExtension(name);
  if (ext === 'pdf' || mimeType === 'application/pdf') return 'pdf';
  if (ext === 'doc' || ext === 'docx') return 'word';
  if (ext === 'xls' || ext === 'xlsx') return 'excel';
  if (ext === 'csv' || ext === 'tsv') return 'csv';
  if (ext === 'md') return 'markdown';
  if (ext === 'json') return 'json';
  if (ext === 'txt' || ext === 'log') return 'text';
  if (ext === 'zip' || ext === 'rar' || ext === '7z') return 'archive';
  if (mimeType?.startsWith('image/') || /^(png|jpe?g|webp|gif|bmp|svg)$/.test(ext)) {
    return 'image';
  }
  return 'other';
}

export interface AttachmentFormatMeta {
  format: AttachmentFormat;
  label: string;
  fullLabel: string;
}

export function getAttachmentFormatMeta(
  name: string,
  mimeType?: string
): AttachmentFormatMeta {
  const format = getAttachmentFormat(name, mimeType);
  return { format, label: FORMAT_LABEL[format], fullLabel: FORMAT_FULL_LABEL[format] };
}

/** 正文里被提到的文件名，按出现顺序返回，用于行内 chip 与顶部文件汇总。 */
export interface MentionedAttachment {
  name: string;
  start: number;
  end: number;
  format: AttachmentFormat;
}

const MENTION_CANDIDATE_RE =
  /([\p{Script=Han}A-Za-z0-9_（）()·\-—+&]{1,64}\.(?:pdf|docx?|xlsx?|csv|tsv|txt|md|json|png|jpe?g|webp|gif|bmp|svg|zip|rar|7z))/giu;
const MENTION_PREFIX_RE =
  /^(?:\d+[个份](?:附件|文件)?|个附件|份附件|个文件|份文件|请查收|请审阅|请见|详见|见附件|附件|已上传|已附|附上|查收|上传|打开|参考|关于|这是|一份|相关|随附|附|见)/;

export function extractMentionedAttachments(text: string): MentionedAttachment[] {
  const found: MentionedAttachment[] = [];
  if (!text) return found;
  for (const match of text.matchAll(MENTION_CANDIDATE_RE)) {
    const raw = match[1];
    let name = raw.replace(/[，。；：、,;!?！？]+$/, '');
    let guard = 0;
    while (MENTION_PREFIX_RE.test(name) && guard < 4) {
      const stripped = name.replace(MENTION_PREFIX_RE, '');
      if (!stripped || stripped === name || !/\./.test(stripped)) break;
      name = stripped;
      guard += 1;
    }
    // “已上传 1 个附件（xxx.pdf）”里的“个附件（”不是文件名的一部分。
    name = name.replace(/^[（(]+/, '');
    if (!name || !/[\u4e00-\u9fa5A-Za-z0-9]/.test(name[0])) continue;
    const start = (match.index ?? 0) + raw.length - name.length;
    found.push({
      name,
      start,
      end: start + name.length,
      format: getAttachmentFormat(name),
    });
  }
  return found;
}

export function buildMentionedPreview(
  mention: MentionedAttachment,
  seed = 'chat'
): PreviewableAttachment {
  const meta = getAttachmentFormatMeta(mention.name);
  return {
    id: `mention-${seed}-${mention.start}`,
    name: mention.name,
    kind: meta.format === 'image' ? 'image' : 'file',
    mimeType: MIME_BY_FORMAT[meta.format],
    sizeLabel: '对话提及',
    origin: 'mention',
  };
}

const MIME_BY_FORMAT: Record<AttachmentFormat, string | undefined> = {
  pdf: 'application/pdf',
  word: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  excel: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  image: undefined,
  text: 'text/plain',
  markdown: 'text/markdown',
  json: 'application/json',
  archive: 'application/zip',
  other: undefined,
};

/** 表格/文本文件的真实内容预览。 */
export interface PreviewTable {
  columns: string[];
  rows: string[][];
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (ch === delimiter && !quoted) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseDelimitedText(text: string, maxRows = 60): PreviewTable | null {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) return null;
  const sample = lines[0];
  const delimiter = sample.includes('\t')
    ? '\t'
    : sample.split(',').length >= sample.split(';').length
    ? ','
    : ';';
  const columns = splitDelimitedLine(lines[0], delimiter).filter(Boolean);
  if (columns.length < 2) return null;
  const rows = lines
    .slice(1, Math.max(1, maxRows))
    .map((line) => splitDelimitedLine(line, delimiter))
    .filter((cells) => cells.some(Boolean));
  return rows.length > 0 ? { columns, rows } : null;
}

function decodeTextDataUrl(dataUrl?: string): string | undefined {
  if (!dataUrl?.startsWith('data:')) return undefined;
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return undefined;
  const meta = dataUrl.slice(5, comma);
  const mime = meta.split(';')[0].toLowerCase();
  if (!mime.startsWith('text/') && !/csv|json|xml/.test(mime)) return undefined;
  const payload = dataUrl.slice(comma + 1);
  try {
    if (/;base64/i.test(meta)) {
      const binary = atob(payload);
      const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
      return new TextDecoder('utf-8').decode(bytes).slice(0, 200000);
    }
    return decodeURIComponent(payload).slice(0, 200000);
  } catch {
    return undefined;
  }
}

/** Text body of an attachment: extracted snippet first, then a text/* dataUrl (large files skip the snippet). */
export function readAttachmentText(att: PreviewableAttachment): string | undefined {
  const snippet = att.textSnippet?.trim();
  if (snippet) return snippet;
  return decodeTextDataUrl(att.dataUrl)?.trim() || undefined;
}

export function buildAttachmentTable(att: PreviewableAttachment): PreviewTable | null {
  const format = getAttachmentFormat(att.name, att.mimeType);
  const text = readAttachmentText(att);
  if (!text || (format !== 'csv' && format !== 'text' && format !== 'excel')) return null;
  return parseDelimitedText(text);
}

export function formatAttachmentText(att: PreviewableAttachment): string | null {
  const text = readAttachmentText(att);
  if (!text || text.startsWith('[PDF 本地元数据]')) return null;
  if (getAttachmentFormat(att.name, att.mimeType) === 'json') {
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  }
  return text;
}

export function isPdfPreviewable(att: PreviewableAttachment): boolean {
  return (
    getAttachmentFormat(att.name, att.mimeType) === 'pdf' &&
    Boolean(att.dataUrl?.startsWith('data:application/pdf'))
  );
}

/** 由当前流程上下文生成的结构化预览（Office 文件与仅被提及、未上传的文件）。 */
export interface StructuredPreviewTable {
  columns: string[];
  rows: string[][];
}

export interface StructuredPreviewSection {
  heading: string;
  fields: Array<{ label: string; value: string }>;
}

export interface StructuredPreview {
  kind: 'document' | 'spreadsheet';
  title: string;
  caption: string;
  table?: StructuredPreviewTable;
  sections: StructuredPreviewSection[];
}

const EVIDENCE_ROWS = ['民事起诉状', '证据目录及说明', '委托代理合同', '送达地址确认书'];

function contextMetric(context: PreviewWorkflowContext | undefined, pattern: RegExp): string {
  return context?.metrics?.find((metric) => pattern.test(metric.label))?.value || '待核对';
}

export function buildStructuredPreview(
  att: PreviewableAttachment,
  context?: PreviewWorkflowContext
): StructuredPreview {
  const meta = getAttachmentFormatMeta(att.name, att.mimeType);
  const workflowLabel = context?.workflowCode
    ? `${context.workflowCode} · ${context.workflowTitle || '关联流程'}`
    : context?.workflowTitle || '当前会话';
  const source = att.origin === 'mention' ? '对话正文提及（未上传）' : att.stepTitle || '对话附件';
  const caption =
    att.origin === 'mention'
      ? `「${att.name}」在对话正文中被提及但尚未上传；以下内容由 ${workflowLabel} 的流程上下文生成，仅作预览占位。`
      : `以下内容由 ${workflowLabel} 的流程上下文生成，用于无正文附件的轻量预览；原件上传后以原件为准。`;
  const infoFields = [
    { label: '文件名称', value: att.name },
    { label: '文件格式', value: meta.fullLabel },
    { label: '文件来源', value: source },
    { label: '关联流程', value: workflowLabel },
    { label: '当前节点', value: context?.currentStepTitle || '诉前材料准备' },
  ];
  const contextFields = [
    { label: '事项摘要', value: context?.instanceSummary || context?.workflowTitle || '关联事项' },
    { label: '优先级', value: context?.priority || '常规' },
    { label: '时效', value: context?.slaText || '按流程 SLA 跟踪' },
    { label: '阶段', value: context?.stage || '进行中' },
  ];
  const documentSections: StructuredPreviewSection[] = [
    { heading: '文档信息', fields: infoFields },
    { heading: '流程上下文', fields: contextFields },
    {
      heading: '核验要点',
      fields: [
        { label: '原件 / 签章', value: '待核验原件与骑缝章' },
        { label: '金额一致性', value: '待与合同、发票、对账单三方核对' },
        { label: '授权与送达', value: '待确认授权委托书与送达地址' },
      ],
    },
  ];

  if (meta.format === 'word' || meta.format === 'pdf') {
    if (/合同|协议/.test(att.name)) {
      documentSections.splice(2, 0, {
        heading: '关键条款索引',
        fields: [
          { label: '合同主体', value: context?.workflowTitle || '待从原件核对' },
          { label: '标的与价款', value: contextMetric(context, /金额|标的|合同/) },
          { label: '履行与验收', value: '待核对交付、签收与验收节点' },
          { label: '违约与争议解决', value: '待核对逾期利率、管辖与加速到期条款' },
        ],
      });
    }
    return { kind: 'document', title: att.name, caption, sections: documentSections };
  }

  if (meta.format === 'excel' || meta.format === 'csv') {
    let columns = ['序号', '字段', '内容', '数据来源', '核验状态'];
    let rows = [
      ['01', '关联流程', workflowLabel, '流程实例', '已同步'],
      ['02', '当前节点', context?.currentStepTitle || '诉前材料准备', '流程实例', '已同步'],
      ['03', '事项标的', contextMetric(context, /金额|标的|应收/), '流程指标', '待核对'],
      ['04', '优先级 / 时效', `${context?.priority || '常规'} · ${context?.slaText || '按 SLA 跟踪'}`, '流程实例', '已同步'],
    ];
    if (/对账|应收|账款|回款|发票/.test(att.name)) {
      columns = ['序号', '客户 / 对象', '合同编号', '应收金额', '账龄', '状态'];
      rows = [
        ['01', context?.workflowTitle || '待补充客户', context?.workflowCode || '—', contextMetric(context, /金额|标的|应收/), '待核对', '待核验'],
        ['02', '合计', '—', contextMetric(context, /金额|标的|应收/), '—', '待财务确认'],
      ];
    } else if (/证据|清单|目录/.test(att.name)) {
      columns = ['序号', '材料名称', '证明目的', '页数', '状态'];
      rows = EVIDENCE_ROWS.map((name, idx) => [
        String(idx + 1).padStart(2, '0'),
        name,
        idx === 0 ? '证明基础法律关系与诉请' : '证明履行、催告与主体资格',
        '待核对',
        '待归档',
      ]);
    } else if (/费用|预算|报价/.test(att.name)) {
      columns = ['序号', '费用项目', '预算金额', '已发生', '差异'];
      rows = [
        ['01', '律师代理费', '待补充', '待补充', '—'],
        ['02', '诉讼 / 保全费', '待补充', '待补充', '—'],
        ['03', '差旅与公告费', '待补充', '待补充', '—'],
      ];
    }
    return {
      kind: 'spreadsheet',
      title: att.name,
      caption,
      table: { columns, rows },
      sections: [{ heading: '文档信息', fields: infoFields }],
    };
  }

  return { kind: 'document', title: att.name, caption, sections: documentSections };
}

export interface PreviewableAttachment {
  id?: string;
  name: string;
  kind?: 'image' | 'file';
  mimeType?: string;
  sizeLabel: string;
  dataUrl?: string;
  textSnippet?: string;
  stepTitle?: string;
  uploadedAt?: string;
  /** 来源：消息附件、交付上传、正文提及。 */
  origin?: 'attachment' | 'upload' | 'mention';
}

export interface PreviewWorkflowContext {
  workflowCode?: string;
  workflowTitle?: string;
  workflowCategory?: string;
  instanceSummary?: string;
  priority?: string;
  stage?: string;
  slaText?: string;
  currentStepTitle?: string;
  metrics?: Array<{ label: string; value: string }>;
}

export interface DocumentSummaryInfo {
  formatLabel: string;
  summaryLines: string[];
  metrics: Array<{ label: string; value: string }>;
  excerpt?: string;
}

export function isImageAttachment(att: PreviewableAttachment): boolean {
  if (att.kind === 'image') return true;
  if (att.mimeType?.startsWith('image/')) return true;
  if (att.dataUrl?.startsWith('data:image/')) return true;
  return /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(att.name);
}

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

function getFormatLabel(name: string, mimeType?: string): string {
  const ext = getFileExtension(name);
  if (ext === 'pdf' || mimeType === 'application/pdf') return 'PDF 文档';
  if (ext === 'doc' || ext === 'docx') return 'Word 文档';
  if (ext === 'xls' || ext === 'xlsx') return 'Excel 表格';
  if (ext === 'csv') return 'CSV 数据表';
  if (ext === 'md') return 'Markdown 文档';
  if (ext === 'json') return 'JSON 数据';
  if (ext === 'txt' || ext === 'log') return '纯文本文档';
  if (ext === 'xml' || ext === 'yaml' || ext === 'yml') return '结构化配置';
  if (ext === 'zip') return 'ZIP 压缩包';
  if (isImageAttachment({ name, mimeType, sizeLabel: '' })) {
    return ext ? `${ext.toUpperCase()} 图片` : '图片文件';
  }
  return ext ? `${ext.toUpperCase()} 文件` : '业务附件';
}

export function buildDocumentPreviewSummary(
  att: PreviewableAttachment,
  context?: PreviewWorkflowContext
): DocumentSummaryInfo {
  const ext = getFileExtension(att.name);
  const formatLabel = getFormatLabel(att.name, att.mimeType);
  const metrics: Array<{ label: string; value: string }> = [
    { label: '文件格式', value: formatLabel },
    { label: '文件体积', value: att.sizeLabel || '未知' },
  ];

  if (att.uploadedAt || att.stepTitle) {
    metrics.push({
      label: att.stepTitle ? '所属环节' : '上传时间',
      value: att.stepTitle || att.uploadedAt || '当前会话',
    });
  } else {
    metrics.push({
      label: '解析模式',
      value: '本地轻量摘要',
    });
  }

  const rawSnippet = att.textSnippet?.trim() || '';
  const summaryLines: string[] = [];

  if (rawSnippet) {
    if (rawSnippet.startsWith('[PDF 本地元数据]')) {
      const metaLines = rawSnippet
        .replace('[PDF 本地元数据]', '')
        .trim()
        .split(/\r?\n/)
        .filter(Boolean);
      summaryLines.push(...metaLines);
      if (context?.workflowTitle) {
        summaryLines.push(
          `关联流程：${context.workflowCode ? `${context.workflowCode} · ` : ''}${context.workflowTitle}`
        );
      }
      return {
        formatLabel,
        summaryLines,
        metrics,
      };
    }

    const lines = rawSnippet.split(/\r?\n/);
    const nonEmptyLines = lines.map((l) => l.trim()).filter(Boolean);

    if (ext === 'csv' && nonEmptyLines.length > 0) {
      const headers = nonEmptyLines[0]
        .split(',')
        .map((h) => h.replace(/^["']|["']$/g, '').trim())
        .filter(Boolean);
      const dataRows = Math.max(0, nonEmptyLines.length - 1);
      summaryLines.push(
        `包含 ${headers.length} 个字段列（${headers.slice(0, 6).join('、')}${
          headers.length > 6 ? ' 等' : ''
        }），预览区共 ${dataRows} 行数据。`
      );
    } else if (ext === 'json') {
      try {
        const parsed = JSON.parse(rawSnippet) as unknown;
        if (Array.isArray(parsed)) {
          summaryLines.push(`JSON 数组结构，当前片段包含 ${parsed.length} 条记录。`);
        } else if (parsed && typeof parsed === 'object') {
          const keys = Object.keys(parsed as Record<string, unknown>);
          summaryLines.push(
            `JSON 对象结构，包含字段：${keys.slice(0, 8).join('、')}${
              keys.length > 8 ? ' 等' : ''
            }。`
          );
        }
      } catch {
        summaryLines.push(`JSON 文本片段（共 ${lines.length} 行，${rawSnippet.length} 字符）。`);
      }
    } else {
      const heading = nonEmptyLines.find((l) => l.startsWith('#')) || nonEmptyLines[0];
      const cleanedHeading = heading ? heading.replace(/^#+\s*/, '').slice(0, 80) : '';
      if (cleanedHeading) {
        summaryLines.push(`首段主题：${cleanedHeading}`);
      }
      summaryLines.push(
        `共提取 ${nonEmptyLines.length} 个非空段落（${rawSnippet.length} 字符），支持直接检阅正文片段。`
      );
    }

    if (context?.workflowTitle) {
      summaryLines.push(
        `关联流程：${context.workflowCode ? `${context.workflowCode} · ` : ''}${context.workflowTitle}`
      );
    }

    return {
      formatLabel,
      summaryLines,
      metrics,
      excerpt: rawSnippet,
    };
  }

  // Binary / Office / Sample document without plain-text body
  summaryLines.push(
    `文件「${att.name}」为${formatLabel}（${att.sizeLabel || '常规体积'}），当前已在本地完成基础信息识别。`
  );

  if (/起诉|诉讼|立案|保全|判决|裁定|律师|对账/.test(att.name)) {
    summaryLines.push('文档用途判断：涉诉核心文书或账款凭据，可用于立案核验、举证目录归档或保全审批依据。');
  } else if (/合同|协议|签收|验收|交付|发票|回单/.test(att.name)) {
    summaryLines.push('文档用途判断：履约/交付/结算凭证，可用于节点闭环核验与下游审批流转。');
  } else if (/立项|申请|预算|特批/.test(att.name)) {
    summaryLines.push('文档用途判断：流程立项与审批说明材料，可用于预填表单字段与节点审核参考。');
  }

  if (context?.workflowTitle) {
    summaryLines.push(
      `关联流程：${context.workflowCode ? `${context.workflowCode} · ` : ''}${context.workflowTitle}${
        context.workflowCategory ? `（${context.workflowCategory}）` : ''
      }`
    );
  }

  return {
    formatLabel,
    summaryLines,
    metrics,
  };
}

