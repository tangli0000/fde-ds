import type { ReactNode } from 'react';
import type { PreviewableAttachment } from '../utils/chatAttachments';
import { isSafeHttpOrMailLink } from '../utils/richTextEditor';
import { MentionedText } from './AttachmentBits';

export interface TextAnchorTarget {
  stepId: string;
  label: string;
}

interface FormattedTextProps {
  text: string;
  onPreview?: (att: PreviewableAttachment) => void;
  parseMentions?: boolean;
  seed?: string;
  tone?: 'default' | 'inverse';
  className?: string;
  resolveStationAnchor?: (stationIndex: number) => TextAnchorTarget | undefined;
  resolveMentionAnchor?: (name: string) => TextAnchorTarget | undefined;
  onFocusStep?: (stepId: string) => void;
}

const INLINE_PATTERN =
  /(`[^`\n]+`)|(\[([^\]\n]+)\]\(([^)\n]+)\))|(\*\*\*([^\n]+?)\*\*\*)|(\*\*([^\n]+?)\*\*)|(~~([^\n]+?)~~)|(<u>([^\n]+?)<\/u>)|(\*([^*\n]+?)\*)/;

interface InlineOpts {
  onPreview?: (att: PreviewableAttachment) => void;
  parseMentions: boolean;
  seed: string;
  tone: 'default' | 'inverse';
  resolveStationAnchor?: (stationIndex: number) => TextAnchorTarget | undefined;
  resolveMentionAnchor?: (name: string) => TextAnchorTarget | undefined;
  onFocusStep?: (stepId: string) => void;
}

const ANCHOR_PATTERN =
  /(第\s*(\d{1,2})\s*站)|((?:^|[\s，。、；：（）()[\]「」『』【】·])@([一-龥A-Za-z0-9_-]{1,16}))/g;

function renderTextAnchors(
  text: string,
  opts: InlineOpts,
  keyPrefix: string
): ReactNode {
  if (
    !opts.parseMentions ||
    !text ||
    (!opts.resolveStationAnchor && !opts.resolveMentionAnchor)
  ) {
    return text;
  }

  ANCHOR_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  let cursor = 0;
  const nodes: ReactNode[] = [];
  let idx = 0;

  while ((match = ANCHOR_PATTERN.exec(text)) !== null) {
    if (match.index > cursor) {
      nodes.push(text.slice(cursor, match.index));
    }

    if (match[1]) {
      const stationLabel = match[1];
      const stationIndex = Number(match[2]);
      const target = opts.resolveStationAnchor?.(stationIndex);
      if (target && opts.onFocusStep) {
        nodes.push(
          <button
            key={`${keyPrefix}-st-${idx}`}
            type="button"
            data-anchor-type="station"
            data-anchor-step-id={target.stepId}
            title={target.label}
            onClick={() => opts.onFocusStep?.(target.stepId)}
            className={`inline font-medium underline-offset-2 transition-colors cursor-pointer ${
              opts.tone === 'inverse'
                ? 'text-white underline decoration-white/60 hover:decoration-white'
                : 'text-t-accent hover:underline decoration-t-accent/60'
            }`}
          >
            {stationLabel}
          </button>
        );
      } else {
        nodes.push(stationLabel);
      }
    } else if (match[3]) {
      const fullSegment = match[3];
      const mentionName = match[4];
      const atPos = fullSegment.indexOf('@');
      const lead = atPos > 0 ? fullSegment.slice(0, atPos) : '';
      const mentionText = fullSegment.slice(atPos);
      if (lead) {
        nodes.push(lead);
      }
      const target = opts.resolveMentionAnchor?.(mentionName);
      if (target && opts.onFocusStep) {
        nodes.push(
          <button
            key={`${keyPrefix}-mn-${idx}`}
            type="button"
            data-anchor-type="mention"
            data-anchor-step-id={target.stepId}
            title={target.label}
            onClick={() => opts.onFocusStep?.(target.stepId)}
            className={`inline font-medium underline-offset-2 transition-colors cursor-pointer ${
              opts.tone === 'inverse'
                ? 'text-white underline decoration-white/60 hover:decoration-white'
                : 'text-t-accent hover:underline decoration-t-accent/60'
            }`}
          >
            {mentionText}
          </button>
        );
      } else {
        nodes.push(
          <span
            key={`${keyPrefix}-mn-${idx}`}
            data-anchor-type="mention"
            className={`font-medium ${
              opts.tone === 'inverse' ? 'text-white/95' : 'text-t-accent'
            }`}
          >
            {mentionText}
          </span>
        );
      }
    }

    cursor = match.index + match[0].length;
    idx += 1;
  }

  if (cursor === 0) return text;
  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }
  return nodes;
}

function renderInline(
  text: string,
  opts: InlineOpts,
  keyPrefix: string
): ReactNode {
  if (!text) return null;

  const nodes: ReactNode[] = [];
  let remaining = text;
  let idx = 0;

  while (remaining.length > 0) {
    const match = INLINE_PATTERN.exec(remaining);
    if (!match || match.index === undefined) {
      nodes.push(
        renderLeaf(remaining, opts, `${keyPrefix}-leaf-${idx}`)
      );
      break;
    }

    if (match.index > 0) {
      nodes.push(
        renderLeaf(remaining.slice(0, match.index), opts, `${keyPrefix}-pre-${idx}`)
      );
    }

    const full = match[0];
    if (match[1]) {
      // Inline code: `code`
      const codeText = full.slice(1, -1);
      nodes.push(
        <code
          key={`${keyPrefix}-code-${idx}`}
          className={`px-1.5 py-0.5 mx-0.5 rounded font-mono text-[12px] border ${
            opts.tone === 'inverse'
              ? 'bg-white/15 text-white border-white/20'
              : 'bg-t-elevated text-t-text border-t-border'
          }`}
        >
          {codeText}
        </code>
      );
    } else if (match[2]) {
      // Link: [label](url)
      const label = match[3];
      const rawUrl = match[4].trim();
      if (isSafeHttpOrMailLink(rawUrl)) {
        nodes.push(
          <a
            key={`${keyPrefix}-link-${idx}`}
            href={rawUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`underline underline-offset-2 font-medium transition-opacity hover:opacity-85 ${
              opts.tone === 'inverse' ? 'text-white decoration-white/75' : 'text-t-accent'
            }`}
          >
            {label}
          </a>
        );
      } else {
        nodes.push(full);
      }
    } else if (match[5]) {
      // Bold + Italic: ***text***
      nodes.push(
        <strong key={`${keyPrefix}-bi-${idx}`} className="font-semibold">
          <em className="italic">
            {renderInline(match[6], opts, `${keyPrefix}-bi-${idx}`)}
          </em>
        </strong>
      );
    } else if (match[7]) {
      // Bold: **text**
      nodes.push(
        <strong key={`${keyPrefix}-b-${idx}`} className="font-semibold">
          {renderInline(match[8], opts, `${keyPrefix}-b-${idx}`)}
        </strong>
      );
    } else if (match[9]) {
      // Strikethrough: ~~text~~
      nodes.push(
        <del key={`${keyPrefix}-s-${idx}`} className="line-through opacity-80">
          {renderInline(match[10], opts, `${keyPrefix}-s-${idx}`)}
        </del>
      );
    } else if (match[11]) {
      // Underline: <u>text</u>
      nodes.push(
        <span
          key={`${keyPrefix}-u-${idx}`}
          className="underline underline-offset-2"
        >
          {renderInline(match[12], opts, `${keyPrefix}-u-${idx}`)}
        </span>
      );
    } else if (match[13]) {
      // Italic: *text*
      nodes.push(
        <em key={`${keyPrefix}-i-${idx}`} className="italic">
          {renderInline(match[14], opts, `${keyPrefix}-i-${idx}`)}
        </em>
      );
    }

    remaining = remaining.slice(match.index + full.length);
    idx += 1;
  }

  return nodes.length === 1 ? nodes[0] : <>{nodes}</>;
}

function renderLeaf(
  text: string,
  opts: InlineOpts,
  key: string
): ReactNode {
  const renderPlain = (plain: string, plainKey: string) =>
    renderTextAnchors(plain, opts, `${key}-${plainKey}`);

  if (opts.onPreview) {
    return (
      <MentionedText
        key={key}
        text={text}
        onPreview={opts.onPreview}
        parseMentions={opts.parseMentions}
        seed={opts.seed}
        renderPlainText={renderPlain}
      />
    );
  }
  return <span key={key}>{renderTextAnchors(text, opts, key)}</span>;
}

type Block =
  | { type: 'code'; lang: string; content: string }
  | { type: 'quote'; lines: string[] }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'text'; lines: string[] };

function parseBlocks(text: string): Block[] {
  const lines = text.split('\n');
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    const fenceOpen = line.match(/^```(.*)$/);
    if (fenceOpen) {
      const lang = fenceOpen[1].trim();
      const codeLines: string[] = [];
      let j = i + 1;
      let closed = false;
      while (j < lines.length) {
        if (/^```\s*$/.test(lines[j])) {
          closed = true;
          break;
        }
        codeLines.push(lines[j]);
        j += 1;
      }
      if (closed) {
        blocks.push({ type: 'code', lang, content: codeLines.join('\n') });
        i = j + 1;
        continue;
      }
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'quote', lines: quoteLines });
      continue;
    }

    // Unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // Plain text paragraph/lines
    const textLines: string[] = [];
    while (
      i < lines.length &&
      !/^```/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      textLines.push(lines[i]);
      i += 1;
    }
    blocks.push({ type: 'text', lines: textLines });
  }

  return blocks;
}

export function FormattedText({
  text,
  onPreview,
  parseMentions = true,
  seed = 'chat',
  tone = 'default',
  className = '',
  resolveStationAnchor,
  resolveMentionAnchor,
  onFocusStep,
}: FormattedTextProps) {
  if (!text) return null;

  const opts: InlineOpts = {
    onPreview,
    parseMentions,
    seed,
    tone,
    resolveStationAnchor,
    resolveMentionAnchor,
    onFocusStep,
  };
  const blocks = parseBlocks(text);

  // Fast path for simple text without block constructs
  if (blocks.length === 1 && blocks[0].type === 'text') {
    return (
      <div className={`whitespace-pre-wrap break-words ${className}`}>
        {renderInline(text, opts, 'single')}
      </div>
    );
  }

  return (
    <div className={`space-y-1.5 break-words ${className}`}>
      {blocks.map((block, blockIdx) => {
        if (block.type === 'code') {
          return (
            <pre
              key={`blk-${blockIdx}`}
              className={`px-3 py-2 rounded-lg font-mono text-[12px] leading-relaxed overflow-x-auto border ${
                tone === 'inverse'
                  ? 'bg-black/25 text-white/95 border-white/15'
                  : 'bg-t-elevated text-t-text border-t-border'
              }`}
            >
              <code>{block.content}</code>
            </pre>
          );
        }

        if (block.type === 'quote') {
          return (
            <blockquote
              key={`blk-${blockIdx}`}
              className={`pl-2.5 border-l-2 space-y-0.5 ${
                tone === 'inverse'
                  ? 'border-white/50 text-white/90'
                  : 'border-t-accent text-t-text-2'
              }`}
            >
              {block.lines.map((qLine, qIdx) => (
                <div key={`q-${qIdx}`} className="whitespace-pre-wrap">
                  {renderInline(qLine, opts, `blk-${blockIdx}-q-${qIdx}`)}
                </div>
              ))}
            </blockquote>
          );
        }

        if (block.type === 'ul') {
          return (
            <ul key={`blk-${blockIdx}`} className="pl-4 list-disc space-y-0.5">
              {block.items.map((item, itemIdx) => (
                <li key={`ul-${itemIdx}`}>
                  {renderInline(item, opts, `blk-${blockIdx}-ul-${itemIdx}`)}
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'ol') {
          return (
            <ol key={`blk-${blockIdx}`} className="pl-4 list-decimal space-y-0.5">
              {block.items.map((item, itemIdx) => (
                <li key={`ol-${itemIdx}`}>
                  {renderInline(item, opts, `blk-${blockIdx}-ol-${itemIdx}`)}
                </li>
              ))}
            </ol>
          );
        }

        return (
          <div key={`blk-${blockIdx}`} className="whitespace-pre-wrap">
            {renderInline(block.lines.join('\n'), opts, `blk-${blockIdx}-txt`)}
          </div>
        );
      })}
    </div>
  );
}
