// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  getActiveFormats,
  insertOrUpdateLink,
  populateEditorFromMarkdown,
  serializeEditorToMarkdown,
  toggleBlockFormat,
  toggleInlineFormat,
} from './wysiwygEditor';

function createEditor(initialText = ''): HTMLDivElement {
  const div = document.createElement('div');
  div.contentEditable = 'true';
  document.body.appendChild(div);
  if (initialText) {
    populateEditorFromMarkdown(div, initialText);
  }
  return div;
}

describe('wysiwygEditor DOM formatting engine', () => {
  it('toggles collapsed inline active states and wraps/unwraps selected text', () => {
    const editor = createEditor('请核对重点金额');
    const textNode = editor.querySelector('div')?.firstChild as Text;
    const sel = window.getSelection()!;
    const range = document.createRange();
    range.setStart(textNode, 3);
    range.setEnd(textNode, 5); // "重点"
    sel.removeAllRanges();
    sel.addRange(range);

    toggleInlineFormat(editor, 'bold');
    expect(editor.querySelector('strong')?.textContent).toBe('重点');
    expect(getActiveFormats(editor).bold).toBe(true);
    expect(serializeEditorToMarkdown(editor)).toBe('请核对**重点**金额');

    // Toggle bold off on the same selection
    toggleInlineFormat(editor, 'bold');
    expect(editor.querySelector('strong')).toBeNull();
    expect(getActiveFormats(editor).bold).toBe(false);
    expect(serializeEditorToMarkdown(editor)).toBe('请核对重点金额');

    // Test underline, italic, strikethrough, inline code
    toggleInlineFormat(editor, 'underline');
    expect(editor.querySelector('u')?.textContent).toBe('重点');
    expect(getActiveFormats(editor).underline).toBe(true);
    expect(serializeEditorToMarkdown(editor)).toBe('请核对<u>重点</u>金额');
    toggleInlineFormat(editor, 'underline');

    toggleInlineFormat(editor, 'italic');
    expect(editor.querySelector('em')?.textContent).toBe('重点');
    expect(getActiveFormats(editor).italic).toBe(true);
    expect(serializeEditorToMarkdown(editor)).toBe('请核对*重点*金额');
    toggleInlineFormat(editor, 'italic');

    toggleInlineFormat(editor, 'strike');
    expect(editor.querySelector('s')?.textContent).toBe('重点');
    expect(getActiveFormats(editor).strike).toBe(true);
    expect(serializeEditorToMarkdown(editor)).toBe('请核对~~重点~~金额');
    toggleInlineFormat(editor, 'strike');

    toggleInlineFormat(editor, 'code');
    expect(editor.querySelector('code')?.textContent).toBe('重点');
    expect(getActiveFormats(editor).code).toBe(true);
    expect(serializeEditorToMarkdown(editor)).toBe('请核对`重点`金额');

    editor.remove();
  });

  it('activates collapsed inline formatting so next typed text inherits style', () => {
    const editor = createEditor('');
    const sel = window.getSelection()!;
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);

    toggleInlineFormat(editor, 'bold');
    expect(getActiveFormats(editor).bold).toBe(true);
    expect(editor.querySelector('strong')).not.toBeNull();

    // Toggle off again without typing
    toggleInlineFormat(editor, 'bold');
    expect(getActiveFormats(editor).bold).toBe(false);
    expect(editor.querySelector('strong')).toBeNull();

    editor.remove();
  });

  it('toggles ordered list, unordered list, blockquote, and code block with active state', () => {
    const editor = createEditor('第一条\n第二条');
    const sel = window.getSelection()!;
    const range = document.createRange();
    range.selectNodeContents(editor);
    sel.removeAllRanges();
    sel.addRange(range);

    toggleBlockFormat(editor, 'ol');
    expect(editor.querySelectorAll('ol > li').length).toBe(2);
    expect(getActiveFormats(editor).ol).toBe(true);
    expect(serializeEditorToMarkdown(editor)).toBe('1. 第一条\n2. 第二条');

    toggleBlockFormat(editor, 'ul');
    expect(editor.querySelectorAll('ul > li').length).toBe(2);
    expect(getActiveFormats(editor).ul).toBe(true);
    expect(getActiveFormats(editor).ol).toBe(false);
    expect(serializeEditorToMarkdown(editor)).toBe('- 第一条\n- 第二条');

    toggleBlockFormat(editor, 'ul');
    expect(editor.querySelector('ul')).toBeNull();
    expect(getActiveFormats(editor).ul).toBe(false);

    // Quote
    const r2 = document.createRange();
    r2.selectNodeContents(editor);
    sel.removeAllRanges();
    sel.addRange(r2);
    toggleBlockFormat(editor, 'quote');
    expect(editor.querySelector('blockquote')).not.toBeNull();
    expect(getActiveFormats(editor).quote).toBe(true);
    expect(serializeEditorToMarkdown(editor)).toBe('> 第一条\n> 第二条');
    toggleBlockFormat(editor, 'quote');
    expect(editor.querySelector('blockquote')).toBeNull();

    // Code block
    const r3 = document.createRange();
    r3.selectNodeContents(editor);
    sel.removeAllRanges();
    sel.addRange(r3);
    toggleBlockFormat(editor, 'codeblock');
    expect(editor.querySelector('pre > code')).not.toBeNull();
    expect(getActiveFormats(editor).codeblock).toBe(true);
    expect(serializeEditorToMarkdown(editor)).toBe('```\n第一条\n第二条\n```');

    editor.remove();
  });

  it('inserts anchor link into editor and serializes cleanly', () => {
    const editor = createEditor('查看');
    const sel = window.getSelection()!;
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);

    insertOrUpdateLink(editor, range, null, '裁判文书', 'https://example.com/doc');
    const anchor = editor.querySelector('a');
    expect(anchor?.textContent).toBe('裁判文书');
    expect(anchor?.getAttribute('href')).toBe('https://example.com/doc');
    expect(serializeEditorToMarkdown(editor)).toContain('[裁判文书](https://example.com/doc)');

    editor.remove();
  });
});
