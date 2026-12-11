export interface TextEditResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

export type InlineFormatKind = 'bold' | 'strike' | 'italic' | 'underline' | 'code';
export type BlockListKind = 'ol' | 'ul' | 'quote';

const INLINE_SPEC: Record<
  InlineFormatKind,
  { prefix: string; suffix: string; placeholder: string }
> = {
  bold: { prefix: '**', suffix: '**', placeholder: '加粗文本' },
  strike: { prefix: '~~', suffix: '~~', placeholder: '删除线文本' },
  italic: { prefix: '*', suffix: '*', placeholder: '斜体文本' },
  underline: { prefix: '<u>', suffix: '</u>', placeholder: '下划线文本' },
  code: { prefix: '`', suffix: '`', placeholder: '代码' },
};

function isWrappedOutside(
  value: string,
  selStart: number,
  selEnd: number,
  kind: InlineFormatKind
): boolean {
  const { prefix, suffix } = INLINE_SPEC[kind];
  if (selStart < prefix.length || selEnd + suffix.length > value.length) {
    return false;
  }
  const before = value.slice(selStart - prefix.length, selStart);
  const after = value.slice(selEnd, selEnd + suffix.length);
  if (before !== prefix || after !== suffix) return false;

  if (kind === 'italic') {
    const prevChar = selStart >= 2 ? value[selStart - 2] : '';
    const nextChar = selEnd + 1 < value.length ? value[selEnd + 1] : '';
    const prev2 = selStart >= 3 ? value[selStart - 3] : '';
    const next2 = selEnd + 2 < value.length ? value[selEnd + 2] : '';
    // Distinguish *italic* from **bold** (while still allowing ***bold+italic***).
    if (prevChar === '*' && prev2 !== '*') return false;
    if (nextChar === '*' && next2 !== '*') return false;
  }

  return true;
}

function isWrappedInside(selected: string, kind: InlineFormatKind): boolean {
  const { prefix, suffix } = INLINE_SPEC[kind];
  if (selected.length <= prefix.length + suffix.length) return false;
  if (!selected.startsWith(prefix) || !selected.endsWith(suffix)) return false;
  if (kind === 'italic') {
    if (selected.startsWith('**') && selected.endsWith('**') && !selected.startsWith('***')) {
      return false;
    }
  }
  return true;
}

export function applyInlineFormat(
  value: string,
  selStart: number,
  selEnd: number,
  kind: InlineFormatKind
): TextEditResult {
  const { prefix, suffix, placeholder } = INLINE_SPEC[kind];
  const start = Math.min(selStart, selEnd);
  const end = Math.max(selStart, selEnd);
  const selected = value.slice(start, end);

  if (isWrappedOutside(value, start, end, kind)) {
    const next =
      value.slice(0, start - prefix.length) +
      selected +
      value.slice(end + suffix.length);
    return {
      value: next,
      selectionStart: start - prefix.length,
      selectionEnd: end - prefix.length,
    };
  }

  if (isWrappedInside(selected, kind)) {
    const inner = selected.slice(prefix.length, selected.length - suffix.length);
    const next = value.slice(0, start) + inner + value.slice(end);
    return {
      value: next,
      selectionStart: start,
      selectionEnd: start + inner.length,
    };
  }

  if (start === end) {
    const inserted = `${prefix}${placeholder}${suffix}`;
    const next = value.slice(0, start) + inserted + value.slice(end);
    return {
      value: next,
      selectionStart: start + prefix.length,
      selectionEnd: start + prefix.length + placeholder.length,
    };
  }

  const wrapped = `${prefix}${selected}${suffix}`;
  const next = value.slice(0, start) + wrapped + value.slice(end);
  return {
    value: next,
    selectionStart: start + prefix.length,
    selectionEnd: end + prefix.length,
  };
}

export function applyLinePrefix(
  value: string,
  selStart: number,
  selEnd: number,
  kind: BlockListKind
): TextEditResult {
  const start = Math.min(selStart, selEnd);
  const end = Math.max(selStart, selEnd);
  const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const rawLineEnd = value.indexOf('\n', end);
  const lineEnd = rawLineEnd === -1 ? value.length : rawLineEnd;

  const block = value.slice(lineStart, lineEnd);
  const lines = block.split('\n');

  const matcher =
    kind === 'ol'
      ? /^(\s*)\d+\.\s/
      : kind === 'ul'
      ? /^(\s*)[-*]\s/
      : /^(\s*)>\s?/;

  const nonEmptyLines = lines.filter((line) => line.trim().length > 0);
  const targetLines = nonEmptyLines.length > 0 ? nonEmptyLines : lines;
  const allMatched = targetLines.every((line) => matcher.test(line));

  let orderNum = 1;
  const updatedLines = lines.map((line) => {
    if (allMatched) {
      return line.replace(matcher, '$1');
    }
    if (lines.length > 1 && line.trim().length === 0) {
      return line;
    }
    const indentMatch = line.match(/^(\s*)/);
    const indent = indentMatch ? indentMatch[1] : '';
    const rest = line.slice(indent.length);

    if (kind === 'ol') {
      const stripped = rest.replace(/^[-*]\s|^\d+\.\s/, '');
      const formatted = `${indent}${orderNum}. ${stripped}`;
      orderNum += 1;
      return formatted;
    }
    if (kind === 'ul') {
      const stripped = rest.replace(/^[-*]\s|^\d+\.\s/, '');
      return `${indent}- ${stripped}`;
    }
    if (/^>\s?/.test(rest)) {
      return line;
    }
    return `${indent}> ${rest}`;
  });

  const newBlock = updatedLines.join('\n');
  const next = value.slice(0, lineStart) + newBlock + value.slice(lineEnd);

  if (lines.length === 1 && block.trim().length === 0 && !allMatched) {
    const cursorPos = lineStart + newBlock.length;
    return {
      value: next,
      selectionStart: cursorPos,
      selectionEnd: cursorPos,
    };
  }

  return {
    value: next,
    selectionStart: lineStart,
    selectionEnd: lineStart + newBlock.length,
  };
}

export function applyCodeBlock(
  value: string,
  selStart: number,
  selEnd: number
): TextEditResult {
  const start = Math.min(selStart, selEnd);
  const end = Math.max(selStart, selEnd);
  const selected = value.slice(start, end);

  const fencedMatch = selected.match(/^```[^\n]*\n([\s\S]*?)\n```$/);
  if (fencedMatch) {
    const inner = fencedMatch[1];
    const next = value.slice(0, start) + inner + value.slice(end);
    return {
      value: next,
      selectionStart: start,
      selectionEnd: start + inner.length,
    };
  }

  const body = selected || '代码块';
  const needLeadNewline = start > 0 && value[start - 1] !== '\n';
  const needTrailNewline = end < value.length && value[end] !== '\n';
  const lead = needLeadNewline ? '\n' : '';
  const trail = needTrailNewline ? '\n' : '';
  const prefix = `${lead}\`\`\`\n`;
  const suffix = `\n\`\`\`${trail}`;
  const next = value.slice(0, start) + prefix + body + suffix + value.slice(end);

  return {
    value: next,
    selectionStart: start + prefix.length,
    selectionEnd: start + prefix.length + body.length,
  };
}

export function normalizeLinkUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (/^(https?:\/\/|mailto:|\/)/i.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export function applyLink(
  value: string,
  selStart: number,
  selEnd: number,
  rawText: string,
  rawUrl: string
): TextEditResult {
  const start = Math.min(selStart, selEnd);
  const end = Math.max(selStart, selEnd);
  const url = normalizeLinkUrl(rawUrl);
  if (!url) {
    return { value, selectionStart: start, selectionEnd: end };
  }
  const label = rawText.trim() || url;
  const inserted = `[${label}](${url})`;
  const next = value.slice(0, start) + inserted + value.slice(end);
  const cursor = start + inserted.length;
  return {
    value: next,
    selectionStart: cursor,
    selectionEnd: cursor,
  };
}

export function applyIndent(
  value: string,
  selStart: number,
  selEnd: number,
  outdent: boolean
): TextEditResult {
  const start = Math.min(selStart, selEnd);
  const end = Math.max(selStart, selEnd);

  if (start === end && !outdent) {
    const next = value.slice(0, start) + '  ' + value.slice(end);
    return {
      value: next,
      selectionStart: start + 2,
      selectionEnd: start + 2,
    };
  }

  const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const rawLineEnd = value.indexOf('\n', end);
  const lineEnd = rawLineEnd === -1 ? value.length : rawLineEnd;
  const block = value.slice(lineStart, lineEnd);
  const lines = block.split('\n');

  let deltaFirst = 0;
  let deltaTotal = 0;
  const updated = lines.map((line, idx) => {
    if (outdent) {
      const m = line.match(/^ {1,2}/);
      const removed = m ? m[0].length : 0;
      if (idx === 0) deltaFirst = -removed;
      deltaTotal -= removed;
      return line.slice(removed);
    }
    if (idx === 0) deltaFirst = 2;
    deltaTotal += 2;
    return `  ${line}`;
  });

  const newBlock = updated.join('\n');
  const next = value.slice(0, lineStart) + newBlock + value.slice(lineEnd);
  return {
    value: next,
    selectionStart: Math.max(lineStart, start + deltaFirst),
    selectionEnd: Math.max(lineStart, end + deltaTotal),
  };
}

export function handleSmartEnter(
  value: string,
  selStart: number,
  selEnd: number
): TextEditResult | null {
  if (selStart !== selEnd) return null;
  const lineStart = value.lastIndexOf('\n', Math.max(0, selStart - 1)) + 1;
  const beforeOnLine = value.slice(lineStart, selStart);

  // Do not auto-continue lists/quotes inside fenced code blocks.
  const fenceMatches = value.slice(0, lineStart).match(/^```/gm);
  if (fenceMatches && fenceMatches.length % 2 === 1) {
    return null;
  }

  const rawLineEnd = value.indexOf('\n', selStart);
  const lineEnd = rawLineEnd === -1 ? value.length : rawLineEnd;
  const afterOnLine = value.slice(selStart, lineEnd);

  const olMatch = beforeOnLine.match(/^(\s*)(\d+)\.\s(.*)$/);
  if (olMatch) {
    const [, indent, numStr, rest] = olMatch;
    if (!rest.trim() && !afterOnLine.trim()) {
      const next = value.slice(0, lineStart) + indent + value.slice(lineEnd);
      const cursor = lineStart + indent.length;
      return { value: next, selectionStart: cursor, selectionEnd: cursor };
    }
    const insert = `\n${indent}${Number(numStr) + 1}. `;
    const next = value.slice(0, selStart) + insert + value.slice(selStart);
    const cursor = selStart + insert.length;
    return { value: next, selectionStart: cursor, selectionEnd: cursor };
  }

  const ulMatch = beforeOnLine.match(/^(\s*)([-*])\s(.*)$/);
  if (ulMatch) {
    const [, indent, bullet, rest] = ulMatch;
    if (!rest.trim() && !afterOnLine.trim()) {
      const next = value.slice(0, lineStart) + indent + value.slice(lineEnd);
      const cursor = lineStart + indent.length;
      return { value: next, selectionStart: cursor, selectionEnd: cursor };
    }
    const insert = `\n${indent}${bullet} `;
    const next = value.slice(0, selStart) + insert + value.slice(selStart);
    const cursor = selStart + insert.length;
    return { value: next, selectionStart: cursor, selectionEnd: cursor };
  }

  const quoteMatch = beforeOnLine.match(/^(\s*)>\s?(.*)$/);
  if (quoteMatch) {
    const [, indent, rest] = quoteMatch;
    if (!rest.trim() && !afterOnLine.trim()) {
      const next = value.slice(0, lineStart) + indent + value.slice(lineEnd);
      const cursor = lineStart + indent.length;
      return { value: next, selectionStart: cursor, selectionEnd: cursor };
    }
    const insert = `\n${indent}> `;
    const next = value.slice(0, selStart) + insert + value.slice(selStart);
    const cursor = selStart + insert.length;
    return { value: next, selectionStart: cursor, selectionEnd: cursor };
  }

  return null;
}

export function isSafeHttpOrMailLink(url: string): boolean {
  const trimmed = url.trim();
  return /^(https?:\/\/|mailto:|\/)/i.test(trimmed);
}
